import * as vscode from 'vscode';
import { mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { CodexAdapter } from './providers/codex/codexAdapter.ts';
import { FileStorage } from './storage/storage.ts';
import { AccountStore } from './accounts/accounts.ts';
import { CodexCredentialStore } from './accounts/codexCredentialStore.ts';
import type { SecretStore } from './accounts/secretStore.types.ts';
import { AgentStore } from './agents/agents.ts';
import { SessionStore } from './sessions/sessions.ts';
import { Orchestration } from './orchestration/orchestration.ts';
import { CodexAdapterRegistry } from './providers/codex/codexAdapterRegistry.ts';
import { performSignIn } from './providers/codex/signInFlow.ts';
import { ChatViewProvider } from './ui/chatViewProvider.ts';
import { ManagementPanelProvider } from './ui/management/managementPanelProvider.ts';

/**
 * Composition root. Wires storage -> accounts/agents/sessions -> the Codex
 * adapter registry -> orchestration, then registers the chat webview view,
 * the management editor-tab panel, and the account/agent commands. `vscode`
 * is a value import here (unlike most src/ modules) because this file makes
 * real VS Code API calls; see DEVELOPMENT.md for why this file is no
 * longer covered by a direct unit test.
 */
export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel('Orpheus');
  const storage = new FileStorage(context.globalStorageUri.fsPath);
  // context.secrets is a vscode.SecretStorage, which returns Thenable (not
  // Promise) and carries extra members SecretStore doesn't need: this thin
  // pass-through satisfies SecretStore's exact (testable) shape.
  const secrets: SecretStore = {
    get: (key) => Promise.resolve(context.secrets.get(key)),
    store: (key, value) => Promise.resolve(context.secrets.store(key, value)),
    delete: (key) => Promise.resolve(context.secrets.delete(key)),
  };
  const credentials = new CodexCredentialStore(secrets);
  const accounts = new AccountStore(storage);
  const agents = new AgentStore(storage, accounts);
  const sessions = new SessionStore(storage);
  const ready = sessions.recoverInterruptedTasks();
  void ready.catch((error: Error) =>
    vscode.window.showErrorMessage(`Orpheus task recovery failed: ${error.message}`),
  );

  // Forward reference: the adapter factory's `approve` callback needs
  // chatViewProvider.requestApproval, but chatViewProvider needs
  // `orchestration`/`codexAdapters` to exist first. The factory is only
  // ever invoked lazily (on first `ensureConnected`), never during
  // construction, so a simple forward-declared binding resolves the cycle
  // without any unsafe cast.
  let chatViewProvider: ChatViewProvider;

  const codexAdapters = new CodexAdapterRegistry(
    credentials,
    (accountId) => {
      const adapter = new CodexAdapter(
        undefined,
        (request) => chatViewProvider.requestApproval(accountId, request),
        (call) => chatViewProvider.handleAgentToolCall(accountId, call),
        (message) => output.appendLine(message),
      );
      const config = vscode.workspace.getConfiguration('orpheus');
      adapter.connectionTimeoutMs = config.get<number>('connectionTimeoutSeconds', 0) * 1000;
      adapter.requestTimeoutMs = config.get<number>('protocolRequestTimeoutSeconds', 0) * 1000;
      adapter.inactivityTimeoutMs = config.get<number>('inactivityTimeoutSeconds', 0) * 1000;
      return adapter;
    },
    vscode.Uri.joinPath(context.globalStorageUri, 'codex').fsPath,
  );
  const orchestration = new Orchestration(
    agents,
    sessions,
    (accountId) => codexAdapters.resolve(accountId),
    async (excludingAgentId) => {
      const [all, accountList] = await Promise.all([agents.list(), accounts.list()]);
      // Discoverability lists every non-denied configured agent, not just
      // ones already connected: an authenticated-but-not-yet-connected
      // teammate is still a real, reachable teammate (it lazily connects on
      // first use, same as any direct turn) — a live-connection snapshot is
      // not the right gate for "does this teammate exist." An agent whose
      // account was permanently removed (disconnect) is not reachable at
      // all, though, so that one case is excluded.
      return all
        .filter(
          (a) =>
            a.id !== excludingAgentId &&
            a.delegationAuthorization !== 'deny' &&
            accountList.some((account) => account.id === a.accountId),
        )
        .map((a) => ({ alias: a.alias, displayName: a.displayName, role: a.role }));
    },
    (fromAgent, toAgent, taskDescription, sessionId, signal) =>
      chatViewProvider.requestDelegationApproval(
        fromAgent,
        toAgent,
        taskDescription,
        sessionId,
        signal,
      ),
    {
      prepare: async (sessionId, agent, signal) => {
        await chatViewProvider.refresh();
        signal.throwIfAborted();
        chatViewProvider.assertExecutionAllowed();
        const cwd = await chatViewProvider.prepareWorkspace(sessionId);
        signal.throwIfAborted();
        const adapter = await codexAdapters.ensureConnected(agent.accountId);
        adapter.requestTimeoutMs =
          vscode.workspace
            .getConfiguration('orpheus')
            .get<number>('protocolRequestTimeoutSeconds', 0) * 1000;
        adapter.inactivityTimeoutMs =
          vscode.workspace.getConfiguration('orpheus').get<number>('inactivityTimeoutSeconds', 0) *
          1000;
        chatViewProvider.assertExecutionAllowed();
        await chatViewProvider.refresh();
        return { cwd };
      },
      finish: (sessionId, agent) => chatViewProvider.rejectApprovalsForTask(sessionId, agent.id),
      timeoutSeconds: (agent) =>
        agent.executionTimeoutSeconds ??
        vscode.workspace.getConfiguration('orpheus').get<number>('executionTimeoutSeconds', 0),
      conversationDirectory: async (sessionId) => {
        const key = createHash('sha256').update(sessionId).digest('hex');
        const dir = vscode.Uri.joinPath(context.globalStorageUri, 'conversations', key).fsPath;
        await mkdir(dir, { recursive: true, mode: 0o700 });
        return dir;
      },
      delegationEnabled: () =>
        vscode.workspace.getConfiguration('orpheus').get<boolean>('delegationEnabled', true),
    },
    // T042 Provider layer: an actual lazy-connect attempt (reusing the exact
    // mechanism a direct turn's `prepare` hook already uses above), never a
    // snapshot of "already connected" — see orchestration.ts's
    // ProviderAvailabilityCheck doc comment for why that distinction matters.
    async (agent) => {
      try {
        await codexAdapters.ensureConnected(agent.accountId);
        return { available: true };
      } catch (error) {
        return { available: false, reason: error instanceof Error ? error.message : String(error) };
      }
    },
    // Non-authoritative display hint only (e.g. the Delegation tab's preview), never a gate.
    (agent) => codexAdapters.isConnected(agent.accountId),
  );

  chatViewProvider = new ChatViewProvider(
    context.extensionUri,
    accounts,
    agents,
    sessions,
    orchestration,
    codexAdapters,
    context.workspaceState,
    ready,
    () => managementProvider.refresh(),
  );

  /** Shared by the sign-in/reauthenticate commands and the management panel, never reimplemented twice. */
  const buildSignInDeps = () => ({
    openExternal: async (url: string): Promise<void> => {
      if (!(await vscode.env.openExternal(vscode.Uri.parse(url))))
        throw new Error('Could not open the sign-in browser');
    },
  });

  /** Shared by the disconnect command and the management panel's disconnect button. */
  const disconnectAccountFlow = async (accountId: string): Promise<void> => {
    codexAdapters.disconnect(accountId);
    await credentials.delete(accountId);
    await accounts.remove(accountId);
    chatViewProvider.rejectApprovalsForAccount(accountId);
  };

  const managementProvider = new ManagementPanelProvider({
    extensionUri: context.extensionUri,
    accounts,
    agents,
    codexAdapters,
    credentials,
    buildSignInDeps,
    disconnectAccount: disconnectAccountFlow,
    onChange: () => chatViewProvider.refresh(),
    clearAgentThreadRefs: (agentId) => sessions.clearThreadRefsForAgent(agentId),
    log: (message) => output.appendLine(message),
    getDelegationContext: () => chatViewProvider.getDelegationContext(),
    previewDelegation: (fromAlias, toAlias) =>
      chatViewProvider.previewDelegation(fromAlias, toAlias),
    requestDelegation: (fromAlias, toAlias, task) =>
      chatViewProvider.requestDelegation(fromAlias, toAlias, task),
  });

  let signInPending = false;
  context.subscriptions.push(
    {
      dispose: () => {
        orchestration.cancelAll();
        codexAdapters.disposeAll();
        chatViewProvider.rejectAllApprovals();
        output.dispose();
      },
    },
    vscode.commands.registerCommand('orpheus.openChat', () =>
      vscode.commands.executeCommand('orpheus.chatView.focus'),
    ),
    vscode.commands.registerCommand('orpheus.manageAgents', () => managementProvider.show()),
    vscode.commands.registerCommand('orpheus.newChat', () => chatViewProvider.newChat()),
    vscode.commands.registerCommand('orpheus.history', () => chatViewProvider.showHistory()),
    vscode.commands.registerCommand('orpheus.settings', () => chatViewProvider.showSettings()),
    vscode.window.registerWebviewViewProvider('orpheus.chatView', chatViewProvider),

    vscode.commands.registerCommand('orpheus.signIn', async () => {
      if (signInPending) return;
      signInPending = true;
      try {
        const account = await performSignIn(
          { ...buildSignInDeps(), accounts, credentials, codexAdapters },
          'ChatGPT Account',
        );
        void vscode.window.showInformationMessage(`Orpheus: signed in as ${account.label}`);
        await chatViewProvider.refresh();
        await managementProvider.refresh();
      } catch (err) {
        void vscode.window.showErrorMessage(`Orpheus sign-in failed: ${(err as Error).message}`);
      } finally {
        signInPending = false;
      }
    }),

    vscode.commands.registerCommand('orpheus.disconnectAccount', async () => {
      const all = await accounts.list();
      if (all.length === 0) {
        void vscode.window.showInformationMessage('Orpheus: no connected accounts to disconnect');
        return;
      }
      const picked = await vscode.window.showQuickPick(
        all.map((a) => ({ label: a.label, accountId: a.id })),
        { placeHolder: 'Select an account to disconnect' },
      );
      if (!picked) return;
      await disconnectAccountFlow(picked.accountId);
      await chatViewProvider.refresh();
      await managementProvider.refresh();
    }),

    vscode.commands.registerCommand('orpheus.configureAgent', () =>
      managementProvider.show('agents'),
    ),

    vscode.commands.registerCommand('orpheus.delegateTask', () =>
      managementProvider.show('delegation'),
    ),
  );
}

export function deactivate(): void {}
