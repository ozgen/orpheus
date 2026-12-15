import { openNativeGitDiff } from './nativeGitDiff.ts';
import { effectiveAgentPermissions } from '../permissions/agentPermissions.ts';
import {
  codexPermissionModes,
  codexApprovalPolicies,
} from '../providers/codex/codexPermissions.ts';
import { resolveWorkspaceFile } from './workspaceFile.ts';
import { externalLink } from './fileReferences.ts';
import { applyResponseEvent, responseText } from '../sessions/responseParts.ts';
import { resolveThreadIdentity } from '../providers/mcp/threadIdentity.ts';
import * as vscode from 'vscode';
import { existsSync, statSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { parse } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { AccountStore } from '../accounts/accounts.ts';
import type { AgentStore } from '../agents/agents.ts';
import type { SessionStore } from '../sessions/sessions.ts';
import type { Orchestration } from '../orchestration/orchestration.ts';
import type { CodexAdapterRegistry } from '../providers/codex/codexAdapterRegistry.ts';
import type {
  CodexApproval,
  DynamicToolCall,
  DynamicToolCallOutcome,
} from '../providers/codex/codexAdapter.ts';
import type { Agent } from '../agents/agents.types.ts';
import { findGitRoot, describeWorkspace } from '../workspace/workspaceContext.ts';
import { renderChatHtml } from './chatWebviewHtml.ts';
import { applyStreamEvent } from './chatState.ts';
import { ApprovalRegistry, type PendingApproval } from './approvalRegistry.ts';
import { summarizeSession, sortByRecentActivity } from './historyState.ts';
import { liveContextUsage } from '../sessions/contextUsage.ts';
import { formatRelativeTime } from './relativeTime.ts';
import type { ChatRenderState, HostMessage, WebviewMessage } from './chatProtocol.ts';

function summarizeApproval(request: CodexApproval): string {
  const params = request.params as
    { command?: string; reason?: string | null; message?: string } | undefined;
  if (request.method === 'mcpServer/elicitation/request' && params?.message) return params.message;
  if (request.method === 'item/commandExecution/requestApproval' && params?.command) {
    return `Run: ${params.command}`;
  }
  if (params?.reason) return params.reason;
  return request.method;
}

/** Preserve the original session when opening an existing installation. */
const DEFAULT_SESSION_ID = 'default';

interface ResolvedWorkspace {
  cwd: string | undefined;
  label: string;
}

export class ChatViewProvider implements vscode.WebviewViewProvider {
  private readonly extensionUri: vscode.Uri;
  private readonly accounts: AccountStore;
  private readonly agents: AgentStore;
  private readonly sessions: SessionStore;
  private readonly orchestration: Orchestration;
  private readonly codexAdapters: CodexAdapterRegistry;
  private readonly ready: Promise<void>;
  private readonly onAgentChange: () => Promise<void>;

  private sessionId: string;
  private busy = false;
  private cancellationRequested = false;
  private streamState: ChatRenderState | undefined;
  private activeAlias: string | undefined;
  private readonly workspaceState: vscode.Memento;
  private view: vscode.WebviewView | undefined;
  private readonly approvalRegistry = new ApprovalRegistry();
  private renderView: 'chat' | 'history' = 'chat';
  private readonly composerSelections = new Map<string, string>();

  constructor(
    extensionUri: vscode.Uri,
    accounts: AccountStore,
    agents: AgentStore,
    sessions: SessionStore,
    orchestration: Orchestration,
    codexAdapters: CodexAdapterRegistry,
    workspaceState: vscode.Memento,
    ready: Promise<void> = Promise.resolve(),
    onAgentChange: () => Promise<void> = async () => {},
  ) {
    this.onAgentChange = onAgentChange;
    this.ready = ready;
    this.workspaceState = workspaceState;
    this.sessionId = workspaceState.get<string>('orpheus.activeSession', DEFAULT_SESSION_ID);
    this.extensionUri = extensionUri;
    this.accounts = accounts;
    this.agents = agents;
    this.sessions = sessions;
    this.orchestration = orchestration;
    this.codexAdapters = codexAdapters;
  }

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'media')],
    };

    const cssUri = webviewView.webview
      .asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'chat.css'))
      .toString();
    const jsUri = webviewView.webview
      .asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'chat.js'))
      .toString();
    webviewView.webview.html = renderChatHtml({
      cssUri,
      jsUri,
      markdownUri: webviewView.webview
        .asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'markdown.js'))
        .toString(),
      logoUri: webviewView.webview
        .asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'orpheus-icon.png'))
        .toString(),
      cspSource: webviewView.webview.cspSource,
    });

    webviewView.onDidDispose(() => {
      this.view = undefined;
      this.approvalRegistry.rejectAll();
    });
    webviewView.webview.onDidReceiveMessage((message: WebviewMessage) => {
      void this.handleMessage(message).catch((error: Error) => this.postError(error.message));
    });
  }

  // Refresh after changes made outside the webview.
  async refresh(): Promise<void> {
    await this.postState();
  }

  private async handleMessage(message: WebviewMessage): Promise<void> {
    if (!message || typeof message !== 'object') return;
    switch (message.type) {
      case 'copyCode':
      case 'copyResponse': {
        if (
          typeof message.text !== 'string' ||
          (message.requestId !== undefined && typeof message.requestId !== 'string')
        )
          return;
        try {
          await vscode.env.clipboard.writeText(message.text);
          if (message.requestId)
            this.post({ type: 'clipboardResult', requestId: message.requestId, ok: true });
        } catch (error) {
          if (message.requestId)
            this.post({ type: 'clipboardResult', requestId: message.requestId, ok: false });
          else throw error;
        }
        return;
      }
      case 'configurePermissions':
        if (message.sessionId === this.sessionId && typeof message.agentAlias === 'string')
          await this.configurePermissions(message.agentAlias);
        return;
      case 'openChangeDiff': {
        if (
          message.sessionId !== this.sessionId ||
          typeof message.taskId !== 'string' ||
          typeof message.activityId !== 'string' ||
          !Number.isInteger(message.fileIndex) ||
          message.fileIndex < 0
        )
          return;
        const session = await this.sessions.get(this.sessionId);
        if (!session?.workspacePath)
          throw new Error('Select a conversation workspace before opening repository diffs');
        const parts =
          session.tasks?.find((task) => task.id === message.taskId)?.responseParts ??
          session.history.find(
            (entry) => entry.taskId === message.taskId && entry.role === 'assistant',
          )?.responseParts;
        const activity = parts?.find(
          (part) =>
            part.type === 'activity' &&
            part.kind === 'fileChange' &&
            part.id === message.activityId,
        );
        if (activity?.type !== 'activity')
          throw new Error('The file-change activity is no longer available');
        const change = activity.changes?.[message.fileIndex];
        if (!change) throw new Error('The file change is no longer available');
        const path =
          activity.status === 'completed' ? (change.movePath ?? change.path) : change.path;
        await openNativeGitDiff(path, session.workspacePath);
        return;
      }
      case 'openExternal': {
        const url = typeof message.url === 'string' ? externalLink(message.url) : undefined;
        if (url) await vscode.env.openExternal(vscode.Uri.parse(url));
        return;
      }
      case 'openFile': {
        if (message.sessionId !== this.sessionId || typeof message.reference !== 'string') return;
        const session = await this.sessions.get(this.sessionId);
        if (!session?.workspacePath)
          throw new Error('Select a conversation workspace before opening repository files');
        const reference = await resolveWorkspaceFile(message.reference, session.workspacePath);
        const document = await vscode.workspace.openTextDocument(vscode.Uri.file(reference.path));
        const line = Math.min(reference.line - 1, Math.max(0, document.lineCount - 1));
        const column = Math.min(reference.column - 1, document.lineAt(line).text.length);
        await vscode.window.showTextDocument(document, {
          preview: true,
          selection: new vscode.Range(line, column, line, column),
        });
        return;
      }
      case 'configureModel':
        if (typeof message.agentAlias === 'string')
          await this.configureModel(message.agentAlias, message.control);
        return;
      case 'newChat':
        await this.newChat();
        return;
      case 'history':
        await this.showHistory();
        return;
      case 'settings':
        await this.showSettings();
        return;
      case 'ready':
        await this.postState();
        return;
      case 'submitPrompt':
        if (
          typeof message.agentAlias !== 'string' ||
          typeof message.text !== 'string' ||
          !message.text.trim()
        )
          return;
        await this.submitPrompt(message.agentAlias, message.text);
        return;
      case 'cancel':
        await this.cancel(message.agentAlias);
        return;
      case 'retryTask':
        if (typeof message.sessionId === 'string' && typeof message.taskId === 'string')
          await this.retryTask(message.sessionId, message.taskId);
        return;
      case 'composerAgentSelected':
        if (typeof message.agentAlias === 'string')
          this.composerSelections.set(this.sessionId, message.agentAlias);
        return;
      case 'requestSignIn':
        await vscode.commands.executeCommand('orpheus.signIn');
        return;
      case 'configureAgent':
        await vscode.commands.executeCommand('orpheus.configureAgent');
        return;
      case 'resolveApproval':
        this.approvalRegistry.resolve(message.requestId, message.decision);
        await this.postState();
        return;
      case 'openSession':
        await this.openSession(message.sessionId);
        return;
      case 'backToChat':
        this.renderView = 'chat';
        await this.postState();
        return;
      case 'renameSession':
        await this.renameSession(message.sessionId);
        return;
      case 'deleteSession':
        await this.deleteSession(message.sessionId);
        return;
      case 'selectWorkspace':
        await this.selectWorkspace();
        return;
      case 'showContextUsageDetail':
        await this.showContextUsageDetail(message.agentAlias);
        return;
    }
  }

  private async showContextUsageDetail(agentAlias: string): Promise<void> {
    const [agent, session] = await Promise.all([
      this.agents.resolve(agentAlias).catch(() => undefined),
      this.sessions.get(this.sessionId),
    ]);
    const usage = agent && session ? liveContextUsage(session, agent.id, agent.model) : undefined;
    if (!usage) {
      void vscode.window.showInformationMessage(
        `No context usage reported yet for @${agentAlias}.`,
      );
      return;
    }
    const pct =
      usage.modelContextWindow != null
        ? ` (${Math.round((usage.totalTokens / usage.modelContextWindow) * 100)}%)`
        : '';
    const window =
      usage.modelContextWindow != null ? ` of ${usage.modelContextWindow.toLocaleString()}` : '';
    void vscode.window.showInformationMessage(
      `@${agentAlias}: ${usage.totalTokens.toLocaleString()} tokens${window}${pct} — as of ${formatRelativeTime(new Date(usage.observedAt).toISOString())}.`,
    );
  }

  private async buildBaseState(): Promise<ChatRenderState> {
    await this.ready;
    const [accounts, agents, session] = await Promise.all([
      this.accounts.list(),
      this.agents.list(),
      this.sessions.get(this.sessionId),
    ]);
    const warnings = agents.flatMap((agent) => {
      if (!this.codexAdapters.isConnected(agent.accountId)) return [];
      const warning = this.codexAdapters.resolve(agent.accountId) as {
        collaborationWarning?: string;
      };
      const messages = warning.collaborationWarning ? [warning.collaborationWarning] : [];
      if (this.codexAdapters.quotaFor(agent.accountId).status === 'exhausted') {
        const account = accounts.find((a) => a.id === agent.accountId);
        messages.push(
          `Quota limit exhausted for ${account?.label ?? 'this account'}. Requests may fail or return no response until it resets.`,
        );
      }
      return messages;
    });
    const folders = (vscode.workspace.workspaceFolders ?? []).map((f) => ({
      fsPath: f.uri.fsPath,
      name: f.name,
    }));
    const workspaceFree =
      session?.workspacePath === null || (!session?.workspacePath && folders.length === 0);
    const contextUsage = session
      ? Object.fromEntries(
          agents.flatMap((a) => {
            const usage = liveContextUsage(session, a.id, a.model);
            return usage ? [[a.id, usage]] : [];
          }),
        )
      : undefined;
    return {
      accounts: accounts.map((a) => ({
        id: a.id,
        label: a.label,
        connected: this.codexAdapters.isConnected(a.id),
      })),
      agents: agents
        .filter((a) => accounts.some((account) => account.id === a.accountId))
        .map((a) => ({
          id: a.id,
          alias: a.alias,
          accountId: a.accountId,
          provider: 'codex' as const,
          model: a.model,
          reasoningEffort: a.reasoningEffort,
          ...effectiveAgentPermissions(a, session?.agentPermissions?.[a.id], workspaceFree),
          permissionsOverridden: !!session?.agentPermissions?.[a.id],
        })),
      warning: [...new Set(warnings)].join(' '),
      busy: this.busy,
      activeAlias: this.activeAlias,
      history: session?.history ?? [],
      tasks: session?.tasks,
      contextUsage,
      sessionId: this.sessionId,
      workspacePath: session?.workspacePath ?? undefined,
      pendingApprovals: this.approvalRegistry.list(),
      view: this.renderView,
      sessions: this.renderView === 'history' ? await this.buildSessionSummaries() : undefined,
      workspaceLabel: describeWorkspace(session?.workspacePath, folders),
      workspaceFree:
        session?.workspacePath === null || (!session?.workspacePath && folders.length === 0),
    };
  }

  private async buildSessionSummaries() {
    const [sessions, agents] = await Promise.all([this.sessions.list(), this.agents.list()]);
    return sortByRecentActivity(sessions.map((session) => summarizeSession(session, agents)));
  }

  private async postState(partial?: Partial<ChatRenderState>): Promise<void> {
    const base = await this.buildBaseState();
    this.post({
      type: 'state',
      state: { ...base, streaming: this.streamState?.streaming, ...partial },
    });
  }

  private async postError(message: string): Promise<void> {
    const base = await this.buildBaseState();
    this.post({ type: 'state', state: { ...base, error: message } });
  }

  private post(message: HostMessage): void {
    void this.view?.webview.postMessage(message);
  }

  private async ensureSession(): Promise<void> {
    await this.ready;
    const existing = await this.sessions.get(this.sessionId);
    if (!existing) await this.sessions.create(this.sessionId);
  }

  // No workspace means general conversation; never substitute an unrelated process cwd.
  private async resolveWorkspace(): Promise<ResolvedWorkspace | { error: string }> {
    const folders = vscode.workspace.workspaceFolders ?? [];
    const folderInfos = folders.map((f) => ({ fsPath: f.uri.fsPath, name: f.name }));
    const session = await this.sessions.get(this.sessionId);

    if (session?.workspacePath === null)
      return { cwd: undefined, label: describeWorkspace(undefined, folderInfos) };
    if (session?.workspacePath) {
      if (!existsSync(session.workspacePath)) {
        return { error: 'The selected workspace no longer exists — choose another.' };
      }
      const error = this.workspaceError(session.workspacePath);
      if (error) return { error };
      return {
        cwd: session.workspacePath,
        label: describeWorkspace(session.workspacePath, folderInfos),
      };
    }

    if (folders.length === 0) {
      return { cwd: undefined, label: describeWorkspace(undefined, folderInfos) };
    }
    if (folders.length === 1) {
      const root = findGitRoot(folders[0].uri.fsPath, existsSync) ?? folders[0].uri.fsPath;
      const error = this.workspaceError(root);
      if (error) return { error };
      await this.sessions.setWorkspacePath(this.sessionId, root);
      return { cwd: root, label: describeWorkspace(root, folderInfos) };
    }

    const picked = await vscode.window.showWorkspaceFolderPick({
      placeHolder: 'Choose the workspace for this conversation',
    });
    if (!picked) return { error: 'A workspace must be selected to continue.' };
    const root = findGitRoot(picked.uri.fsPath, existsSync) ?? picked.uri.fsPath;
    await this.ensureSession();
    const error = this.workspaceError(root);
    if (error) return { error };
    await this.sessions.setWorkspacePath(this.sessionId, root);
    return { cwd: root, label: describeWorkspace(root, folderInfos) };
  }

  private workspaceError(path: string): string | undefined {
    try {
      const canonical = realpathSync(path);
      if (!statSync(canonical).isDirectory()) return 'Select a workspace directory.';
      if (canonical === parse(canonical).root || canonical === realpathSync(homedir()))
        return 'Select a repository directory below the filesystem root or home directory.';
    } catch {
      return 'The selected workspace is unavailable — choose another.';
    }
    return undefined;
  }

  private async selectWorkspace(): Promise<void> {
    if (this.busy) return;
    const mode = await vscode.window.showQuickPick(
      [
        { label: 'Use a workspace', mode: 'workspace' },
        { label: 'General conversation', mode: 'conversation' },
      ],
      { placeHolder: 'Choose conversation context' },
    );
    if (!mode || this.busy) return;
    if (mode.mode === 'conversation') {
      await this.ensureSession();
      await this.sessions.setWorkspacePath(this.sessionId, null);
      await this.postState();
      return;
    }
    const folders = vscode.workspace.workspaceFolders ?? [];
    let root: string | undefined;
    if (folders.length === 0) {
      const picked = await vscode.window.showOpenDialog({
        canSelectFolders: true,
        canSelectFiles: false,
        canSelectMany: false,
        openLabel: 'Use as workspace',
      });
      if (picked?.[0]) root = findGitRoot(picked[0].fsPath, existsSync) ?? picked[0].fsPath;
    } else {
      const picked = await vscode.window.showWorkspaceFolderPick({
        placeHolder: 'Choose the workspace for this conversation',
      });
      if (picked) root = findGitRoot(picked.uri.fsPath, existsSync) ?? picked.uri.fsPath;
    }
    if (!root || this.busy) return;
    const error = this.workspaceError(root);
    if (error) {
      await this.postError(error);
      return;
    }
    await this.ensureSession();
    await this.sessions.setWorkspacePath(this.sessionId, root);
    await this.postState();
  }

  private async submitPrompt(agentAlias: string, text: string): Promise<void> {
    if (this.busy) return;
    if (text.trim() === '/compact') {
      await this.compactAgent(agentAlias);
      return;
    }
    if (!vscode.workspace.isTrusted) {
      await this.postError('Trust this workspace before running Codex');
      return;
    }
    this.busy = true;
    this.cancellationRequested = false;
    const mentioned = text.match(/^@([^\s]+)\s+([\s\S]+)$/);
    if (mentioned) {
      agentAlias = mentioned[1];
      text = mentioned[2];
    }
    this.activeAlias = agentAlias;
    try {
      await this.ensureSession();
      let state = await this.buildBaseState();
      this.streamState = state;
      for await (const event of this.orchestration.handlePrompt(this.sessionId, agentAlias, text)) {
        state = { ...(await this.buildBaseState()), streaming: state.streaming };
        state = applyStreamEvent(state, agentAlias, event);
        this.streamState = state;
        this.post({ type: 'state', state });
      }
    } catch (err) {
      this.busy = false;
      this.streamState = { ...(await this.buildBaseState()), error: (err as Error).message };
      return;
    } finally {
      this.busy = false;
      this.activeAlias = undefined;
      await this.postState({ error: this.streamState?.error });
      this.streamState = undefined;
    }
  }

  // Compacts only this agent's provider thread; Orpheus's own history/task list are untouched.
  private async compactAgent(agentAlias: string): Promise<void> {
    this.busy = true;
    this.activeAlias = agentAlias;
    let warning: string | undefined;
    let error: string | undefined;
    try {
      await this.ensureSession();
      await this.postState();
      await this.orchestration.compact(this.sessionId, agentAlias);
      warning = `Context compacted for @${agentAlias}.`;
    } catch (err) {
      error = (err as Error).message;
    } finally {
      this.busy = false;
      this.activeAlias = undefined;
      await this.postState({ warning, error });
    }
  }

  private async cancel(agentAlias: string): Promise<void> {
    if (!this.busy || agentAlias !== this.activeAlias) return;
    try {
      this.cancellationRequested = true;
      if (this.orchestration.isAliasActive(this.sessionId, agentAlias))
        await this.orchestration.cancel(this.sessionId, agentAlias);
      this.approvalRegistry.rejectAll((approval) => approval.sessionId === this.sessionId);
      await this.postState();
    } catch (err) {
      await this.postError((err as Error).message);
    }
  }

  private async retryTask(sessionId: string, taskId: string): Promise<void> {
    if (this.busy || sessionId !== this.sessionId) return;
    if (!vscode.workspace.isTrusted) {
      await this.postError('Trust this workspace before running Codex');
      return;
    }
    const session = await this.sessions.get(sessionId);
    const task = session?.tasks?.find((entry) => entry.id === taskId);
    const agentAlias = task?.agentAlias ?? (await this.agents.get(task?.agentId ?? ''))?.alias;
    if (!task || !agentAlias) {
      await this.postError('That task is no longer available to retry');
      return;
    }
    this.busy = true;
    this.cancellationRequested = false;
    this.activeAlias = agentAlias;
    try {
      let state = await this.buildBaseState();
      this.streamState = state;
      for await (const event of this.orchestration.retry(sessionId, taskId)) {
        state = { ...(await this.buildBaseState()), streaming: state.streaming };
        state = applyStreamEvent(state, agentAlias, event);
        this.streamState = state;
        this.post({ type: 'state', state });
      }
    } catch (err) {
      this.busy = false;
      this.streamState = { ...(await this.buildBaseState()), error: (err as Error).message };
      return;
    } finally {
      this.busy = false;
      this.activeAlias = undefined;
      await this.postState({ error: this.streamState?.error });
      this.streamState = undefined;
    }
  }

  // Resolve against all sessions, since approvals can arrive for a background conversation.
  // Unmatched requests remain account-scoped.
  private async resolveApprovalContext(
    accountId: string,
    params: unknown,
  ): Promise<Pick<PendingApproval, 'agentId' | 'agentAlias' | 'sessionId' | 'threadId'>> {
    const maybeThreadId =
      typeof params === 'object' && params !== null
        ? (params as { threadId?: unknown }).threadId
        : undefined;
    const threadId = typeof maybeThreadId === 'string' ? maybeThreadId : undefined;
    if (!threadId) return {};

    const [match] = await resolveThreadIdentity(this.agents, this.sessions, accountId, threadId);
    return match ?? { threadId };
  }

  // Deny if neither inline approval nor the native picker is available.
  async requestApproval(accountId: string, request: CodexApproval): Promise<boolean | string> {
    if (!vscode.workspace.isTrusted) return false;
    const requestId = randomUUID();
    const context = await this.resolveApprovalContext(accountId, request.params);
    if (!context.sessionId) return false;
    const session = await this.sessions.get(context.sessionId);
    if (!session?.workspacePath) return false;
    const params = (request.params ?? {}) as Record<string, unknown>;
    const approval: PendingApproval = {
      taskId: context.agentId
        ? this.orchestration.activeTaskId(context.sessionId, context.agentId)
        : undefined,
      options: request.options,
      itemId: typeof params.itemId === 'string' ? params.itemId : undefined,
      turnId: typeof params.turnId === 'string' ? params.turnId : undefined,
      command: typeof params.command === 'string' ? params.command : undefined,
      cwd: typeof params.cwd === 'string' ? params.cwd : session.workspacePath,
      reason: typeof params.reason === 'string' ? params.reason : undefined,
      requestedAt: typeof params.startedAtMs === 'number' ? params.startedAtMs : Date.now(),
      context: Object.fromEntries(
        [
          'kind',
          'commandActions',
          'approvalId',
          'environmentId',
          'additionalPermissions',
          'permissions',
          'networkApprovalContext',
          'grantRoot',
          'proposedExecpolicyAmendment',
          'proposedNetworkPolicyAmendments',
        ]
          .filter((key) => params[key] != null)
          .map((key) => [key, params[key]]),
      ),
      requestId,
      accountId,
      ...context,
      method: request.method,
      summary: summarizeApproval(request),
    };

    if (this.view) {
      try {
        await vscode.commands.executeCommand('orpheus.openChat');
        const promise = this.approvalRegistry.register(approval);
        await this.postState();
        const selection = await promise;
        return vscode.workspace.isTrusted ? selection : false;
      } catch {
        this.approvalRegistry.rejectAll((entry) => entry.requestId === requestId);
      }
    }

    try {
      const label = approval.agentAlias ?? (await this.accounts.get(accountId))?.label ?? 'Codex';
      const options = request.options ?? [
        { id: 'approve', label: 'Approve once' },
        { id: 'deny', label: 'Deny' },
      ];
      const choice = await vscode.window.showQuickPick(
        options.map((option) => ({ ...option, description: approval.cwd })),
        {
          title: `Orpheus: ${label} requests approval`,
          placeHolder: approval.summary,
        },
      );
      return vscode.workspace.isTrusted ? (choice?.id ?? false) : false;
    } catch {
      return false;
    }
  }

  // Resolve the caller from its provider thread, then return the delegated turn's result.
  async handleAgentToolCall(
    accountId: string,
    call: DynamicToolCall,
  ): Promise<DynamicToolCallOutcome> {
    if (!vscode.workspace.isTrusted)
      return { success: false, error: 'Workspace trust is required' };
    if (call.namespace !== null || call.tool !== 'delegate_to_agent') {
      return { success: false, error: `Unsupported tool: ${call.tool}` };
    }
    const args = (call.arguments ?? {}) as { alias?: unknown; task?: unknown };
    const toAlias = typeof args.alias === 'string' ? args.alias : undefined;
    const task = typeof args.task === 'string' ? args.task : undefined;
    if (!toAlias || !task) {
      return { success: false, error: 'delegate_to_agent requires an "alias" and a "task"' };
    }

    const context = await this.resolveApprovalContext(accountId, { threadId: call.threadId });
    if (!context.agentAlias || !context.sessionId) {
      return {
        success: false,
        error: 'Could not resolve the calling agent/session for this delegation',
      };
    }

    try {
      call.signal?.throwIfAborted();
      if (!context.agentId || !this.orchestration.isActive(context.sessionId, context.agentId))
        throw new Error('The calling task is no longer active');
      // Orchestration.delegate enforces provider availability and delegation authorization.
      let parts: import('../providers/provider.contract.ts').ResponsePart[] = [];
      for await (const event of this.orchestration.delegate(
        context.sessionId,
        context.agentAlias,
        toAlias,
        task,
      )) {
        parts = applyResponseEvent(parts, event);
        await this.postState();
        if (event.type === 'error') throw new Error(event.message);
      }
      await this.postState();
      return { success: true, text: responseText(parts) || '(no response)' };
    } catch (error) {
      await this.postState();
      return { success: false, error: (error as Error).message };
    }
  }

  // Disconnect must deny outstanding approvals so requests cannot remain stuck.
  rejectApprovalsForAccount(accountId: string): void {
    this.approvalRegistry.rejectAll((approval) => approval.accountId === accountId);
    void this.postState();
  }

  async prepareWorkspace(sessionId: string): Promise<string | undefined> {
    if (sessionId !== this.sessionId) throw new Error('Execution session is no longer active');
    const workspace = await this.resolveWorkspace();
    if ('error' in workspace) throw new Error(workspace.error);
    return workspace.cwd;
  }

  assertExecutionAllowed(): void {
    if (!vscode.workspace.isTrusted) throw new Error('Workspace trust is required');
    if (this.cancellationRequested) {
      const error = new Error('Task cancelled by user');
      error.name = 'AbortError';
      throw error;
    }
  }

  rejectApprovalsForTask(sessionId: string, agentId: string): void {
    this.approvalRegistry.rejectAll(
      (approval) => approval.sessionId === sessionId && approval.agentId === agentId,
    );
  }

  rejectAllApprovals(): void {
    this.approvalRegistry.rejectAll();
  }

  private async configurePermissions(alias: string): Promise<void> {
    if (this.busy) return;
    if (!vscode.workspace.isTrusted) throw new Error('Workspace trust is required');
    const sessionId = this.sessionId;
    const agent = await this.agents.resolve(alias);
    await this.agents.validateBinding(agent);
    if (agent.provider !== 'codex')
      throw new Error('Permission selection is not supported by this provider');
    await this.ensureSession();
    const session = await this.sessions.get(sessionId);
    if (
      session?.workspacePath === null ||
      (!session?.workspacePath && !vscode.workspace.workspaceFolders?.length)
    ) {
      await vscode.window.showInformationMessage(
        'Conversation-only mode does not permit repository operations. Select a workspace to change execution permissions.',
      );
      return;
    }
    const current = session?.agentPermissions?.[agent.id];
    const effective = effectiveAgentPermissions(agent, current);
    const picked = await vscode.window.showQuickPick(
      [
        {
          label: 'Use agent defaults',
          action: 'reset',
          description: current
            ? 'Remove this conversation override'
            : 'Already using agent defaults',
        },
        {
          label: 'Permission mode',
          action: 'mode',
          description: codexPermissionModes.find((mode) => mode.value === effective.permissionMode)
            ?.label,
        },
        {
          label: 'Approval policy',
          action: 'policy',
          description: codexApprovalPolicies.find(
            (policy) => policy.value === effective.approvalPolicy,
          )?.label,
        },
      ],
      {
        title: `Permissions for @${alias}`,
        placeHolder: 'This conversation only; agent defaults stay unchanged',
      },
    );
    if (!picked || this.busy || sessionId !== this.sessionId) return;
    let settings = current;
    if (picked.action === 'reset') settings = undefined;
    else if (picked.action === 'mode') {
      const mode = await vscode.window.showQuickPick(codexPermissionModes, {
        title: `Permission mode for @${alias}`,
        placeHolder: 'This conversation only',
      });
      if (!mode) return;
      if (mode.value === 'dangerFullAccess') {
        const choice = await vscode.window.showWarningMessage(
          `Allow full access for @${alias} in this conversation?`,
          {
            modal: true,
            detail: `Commands can read and modify files outside the workspace and access the network without a filesystem sandbox. Approval policy stays ${codexApprovalPolicies.find((policy) => policy.value === effective.approvalPolicy)?.label}. This does not change agent defaults or approve pending requests. Managed provider restrictions still apply.`,
          },
          'Allow full access',
        );
        if (choice !== 'Allow full access') return;
      }
      settings = { ...current, permissionMode: mode.value };
    } else if (picked.action === 'policy') {
      const policy = await vscode.window.showQuickPick(codexApprovalPolicies, {
        title: `Approval policy for @${alias}`,
        placeHolder: 'This conversation only',
      });
      if (!policy) return;
      settings = { ...current, approvalPolicy: policy.value };
    }
    if (this.busy || sessionId !== this.sessionId || !vscode.workspace.isTrusted) return;
    const latestSession = await this.sessions.get(sessionId);
    if (latestSession?.workspacePath !== session?.workspacePath) return;
    const latestAgent = await this.agents.get(agent.id);
    if (
      !latestAgent ||
      latestAgent.accountId !== agent.accountId ||
      latestAgent.provider !== agent.provider
    )
      return;
    await this.agents.validateBinding(latestAgent);
    await this.sessions.setAgentPermissions(sessionId, agent.id, settings);
    await this.postState();
  }

  private async configureModel(alias: string, control: 'model' | 'reasoning'): Promise<void> {
    if (this.busy) return;
    try {
      const agent = await this.agents.resolve(alias);
      const adapter = await this.codexAdapters.ensureConnected(agent.accountId);
      const models = await adapter.listModels();
      if (control === 'model') {
        const picked = await vscode.window.showQuickPick(
          [
            { label: 'Provider default', model: undefined as string | undefined },
            ...models.map((model) => ({
              label: model.displayName,
              description: model.model,
              model: model.model,
            })),
          ],
          {
            placeHolder: 'Select a model (catalog availability does not guarantee account access)',
          },
        );
        if (!picked || this.busy) return;
        await this.agents.updateModel(agent.id, picked.model, undefined);
      } else {
        const model = models.find((model) => model.model === agent.model);
        if (!model) {
          await this.postError('Select a model before selecting reasoning effort');
          return;
        }
        const picked = await vscode.window.showQuickPick(
          [
            { label: 'Provider default', effort: undefined as string | undefined },
            ...model.supportedReasoningEfforts.map((option) => ({
              label: option.reasoningEffort,
              description: option.description,
              effort: option.reasoningEffort,
            })),
          ],
          { placeHolder: 'Select reasoning effort' },
        );
        if (!picked || this.busy) return;
        await this.agents.updateModel(agent.id, agent.model, picked.effort);
      }
      await this.postState();
      await this.onAgentChange();
    } catch (error) {
      await this.postError((error as Error).message);
    }
  }

  async newChat(): Promise<void> {
    if (this.busy) return;
    this.sessionId = randomUUID();
    this.renderView = 'chat';
    await this.sessions.create(this.sessionId);
    await this.workspaceState.update('orpheus.activeSession', this.sessionId);
    await this.postState();
  }

  async showHistory(): Promise<void> {
    if (this.busy) return;
    this.renderView = 'history';
    await this.postState();
  }

  private async openSession(sessionId: string): Promise<void> {
    if (this.busy) return;
    this.sessionId = sessionId;
    this.renderView = 'chat';
    await this.workspaceState.update('orpheus.activeSession', this.sessionId);
    await this.postState();
  }

  private async renameSession(sessionId: string): Promise<void> {
    const session = await this.sessions.get(sessionId);
    if (!session) return;
    const currentTitle = summarizeSession(session, await this.agents.list()).title;
    // Use native dialogs because VS Code webviews disable window.prompt().
    const title = await vscode.window.showInputBox({
      prompt: 'Rename conversation',
      value: currentTitle,
      validateInput: (value) => (value.trim() ? undefined : 'Title cannot be empty'),
    });
    if (title && title.trim()) await this.sessions.rename(sessionId, title.trim());
    await this.postState();
  }

  private async deleteSession(sessionId: string): Promise<void> {
    if (this.busy) return;
    const session = await this.sessions.get(sessionId);
    if (!session) return;
    const title = summarizeSession(session, await this.agents.list()).title;
    const choice = await vscode.window.showWarningMessage(
      `Delete "${title}"? This cannot be undone.`,
      { modal: true },
      'Delete',
    );
    if (choice !== 'Delete') return;
    await this.sessions.remove(sessionId);
    if (sessionId === this.sessionId) {
      this.sessionId = DEFAULT_SESSION_ID;
      await this.workspaceState.update('orpheus.activeSession', this.sessionId);
    }
    await this.postState();
  }

  async getDelegationContext(): Promise<{
    sessionId: string;
    workspaceLabel?: string;
    defaultFromAlias?: string;
    busy: boolean;
  }> {
    const state = await this.buildBaseState();
    const session = await this.sessions.get(this.sessionId);
    const lastAgentId = [...(session?.history ?? [])]
      .reverse()
      .find((h) => h.role === 'user')?.agentId;
    const historyDerivedAlias = state.agents.find((a) => a.id === lastAgentId)?.alias;
    const composerAlias = this.composerSelections.get(this.sessionId);
    const defaultFromAlias =
      (composerAlias && state.agents.some((a) => a.alias === composerAlias)
        ? composerAlias
        : undefined) ??
      historyDerivedAlias ??
      state.agents[0]?.alias;
    return {
      sessionId: this.sessionId,
      workspaceLabel: state.workspaceLabel,
      defaultFromAlias,
      busy: this.busy,
    };
  }

  async previewDelegation(fromAlias: string, toAlias: string) {
    return this.orchestration.previewDelegation(this.sessionId, fromAlias, toAlias);
  }

  async requestDelegation(
    fromAlias: string,
    toAlias: string,
    taskDescription: string,
  ): Promise<{ error?: string }> {
    return this.runDelegation(fromAlias, toAlias, taskDescription);
  }

  private async runDelegation(
    fromAlias: string,
    toAlias: string,
    taskDescription: string,
  ): Promise<{ error?: string }> {
    if (this.busy) return { error: 'This conversation is currently busy' };
    if (!vscode.workspace.isTrusted) {
      await this.postError('Trust this workspace before running Codex');
      return { error: 'Trust this workspace before running Codex' };
    }
    this.busy = true;
    this.cancellationRequested = false;
    this.activeAlias = toAlias;
    try {
      await this.ensureSession();
      const workspace = await this.resolveWorkspace();
      if ('error' in workspace) throw new Error(workspace.error);
      const cwd = workspace.cwd;

      const toAgent = await this.agents.resolve(toAlias);
      await this.agents.validateBinding(toAgent);

      let state = await this.buildBaseState();
      this.streamState = state;
      for await (const event of this.orchestration.delegate(
        this.sessionId,
        fromAlias,
        toAlias,
        taskDescription,
        cwd,
      )) {
        state = { ...(await this.buildBaseState()), streaming: state.streaming };
        state = applyStreamEvent(state, toAlias, event);
        this.streamState = state;
        this.post({ type: 'state', state });
      }
      return {};
    } catch (err) {
      this.busy = false;
      const message = (err as Error).message;
      this.streamState = { ...(await this.buildBaseState()), error: message };
      return { error: message };
    } finally {
      this.busy = false;
      this.activeAlias = undefined;
      await this.postState({ error: this.streamState?.error });
      this.streamState = undefined;
    }
  }

  async requestDelegationApproval(
    fromAgent: Agent,
    toAgent: Agent,
    taskDescription: string,
    sessionId?: string,
    signal?: AbortSignal,
  ): Promise<boolean> {
    const requestId = randomUUID();
    // Cross-account consent must identify both accounts and the content being shared.
    let summary = `@${fromAgent.alias} wants to delegate to @${toAgent.alias}: ${taskDescription}`;
    if (fromAgent.accountId !== toAgent.accountId) {
      const [fromAccount, toAccount] = await Promise.all([
        this.accounts.get(fromAgent.accountId),
        this.accounts.get(toAgent.accountId),
      ]);
      summary =
        `Cross-account delegation: @${fromAgent.alias} (${fromAccount?.label ?? fromAgent.accountId}) ` +
        `wants to share this task with @${toAgent.alias} (${toAccount?.label ?? toAgent.accountId}): ${taskDescription}`;
    }
    const approval: PendingApproval = {
      requestId,
      accountId: toAgent.accountId,
      agentId: toAgent.id,
      agentAlias: toAgent.alias,
      sessionId,
      method: 'orpheus/delegate',
      summary,
    };
    try {
      await vscode.commands.executeCommand('orpheus.openChat');
    } catch {
      // Approval can still be shown if revealing the chat fails.
    }
    if (!vscode.workspace.isTrusted || this.cancellationRequested || signal?.aborted) return false;
    const promise = this.approvalRegistry.register(approval);
    const abort = () => {
      this.approvalRegistry.resolve(requestId, 'deny');
      void this.postState();
    };
    signal?.addEventListener('abort', abort, { once: true });
    try {
      await this.postState();
      return (await promise) === true;
    } finally {
      signal?.removeEventListener('abort', abort);
    }
  }

  async showSettings(): Promise<void> {
    const picked = await vscode.window.showQuickPick(
      [
        { label: 'Settings', command: 'orpheus.manageAgents', args: ['settings'] },
        { label: 'Configure Agent', command: 'orpheus.configureAgent' },
        { label: 'Delegate Task', command: 'orpheus.delegateTask' },
        { label: 'Sign in with ChatGPT', command: 'orpheus.signIn' },
        { label: 'Disconnect Account', command: 'orpheus.disconnectAccount' },
      ],
      { placeHolder: 'Orpheus settings' },
    );
    if (picked) await vscode.commands.executeCommand(picked.command, ...(picked.args ?? []));
  }
}
