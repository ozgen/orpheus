import { WorkspaceLease } from './storage/workspaceLease.ts';
import { rememberWorkspace, observeHistorySelection } from './storage/historyWorkspace.ts';
import { repositoryWriters } from './storage/repositoryWriters.ts';
import { observeProfile, reconcileBindings } from './storage/profileSync.ts';
import { profileEdits } from './storage/profileEdits.ts';
import { runtimeResolver } from './runtime/runtime.ts';
import { RepositoryGrants } from './permissions/repositoryGrants.ts';
import { ClaudeFileGrants } from './providers/claude/claudeFileGrants.ts';
import { DelegationAuthorization } from './permissions/delegationAuthorization.ts';
import * as vscode from 'vscode';
import { join } from 'node:path';
import {
  workspaceScope,
  workspaceSecrets,
  importLegacyChats,
  type WorkspaceScope,
} from './storage/workspaceStorage.ts';
import { mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { CodexAdapter } from './providers/codex/codexAdapter.ts';
import { FileStorage } from './storage/storage.ts';
import { AttachmentStorage } from './storage/attachmentStorage.ts';
import { AccountStore } from './accounts/accounts.ts';
import { CodexCredentialStore } from './accounts/codexCredentialStore.ts';
import type { SecretStore } from './accounts/secretStore.types.ts';
import { AgentStore } from './agents/agents.ts';
import { SessionStore } from './sessions/sessions.ts';
import { Orchestration } from './orchestration/orchestration.ts';
import { CodexAdapterRegistry } from './providers/codex/codexAdapterRegistry.ts';
import type { CodexAuthenticationMethod, ProviderId } from './accounts/accounts.types.ts';
import { performSignIn } from './providers/codex/signInFlow.ts';
import {
  SIWC_AUTHENTICATION_ENABLED,
  chooseCodexAuthenticationMethod,
} from './providers/codex/codexAccess.ts';
import { CopilotAdapter } from './providers/copilot/copilotAdapter.ts';
import { ClaudeAdapterRegistry } from './providers/claude/claudeAdapterRegistry.ts';
import { CopilotAdapterRegistry } from './providers/copilot/copilotAdapterRegistry.ts';
import { createClaudeAccount } from './providers/claude/signInFlow.ts';
import {
  NativeExecutionAuthorization,
  nativeExecutionConfiguration,
} from './providers/claude/nativeExecutionAuthorization.ts';
import {
  assertClaudeExecutionAccess,
  assertClaudeAccountAccess,
  claudeExecutionAvailable,
} from './providers/claude/claudeAccess.ts';
import {
  ClaudeNotInstalled,
  resolveClaudeExecutable,
  readClaudeVersion,
  claudeEnvironment,
} from './providers/claude/claudeRuntime.ts';
import { ClaudeAdapter } from './providers/claude/claudeAdapter.ts';
import { AntigravityAdapterRegistry } from './providers/antigravity/antigravityAdapterRegistry.ts';
import {
  ANTIGRAVITY_SETTINGS,
  antigravityEnvironment,
  resolveAntigravityExecutable,
} from './providers/antigravity/antigravityRuntime.ts';
import { performCopilotSignIn } from './providers/copilot/signInFlow.ts';
import type { AdapterRegistry, ProviderAdapter } from './providers/provider.contract.ts';
import { ChatViewProvider } from './ui/chatViewProvider.ts';
import { ManagementPanelProvider } from './ui/management/managementPanelProvider.ts';
import type { ManagementSection } from './ui/management/managementProtocol.ts';
import { createMcpServerHost } from './providers/mcp/mcpServerHost.ts';
import { resolveThreadIdentity } from './providers/mcp/threadIdentity.ts';
import { acquireWindowOwnership, WINDOW_OWNERSHIP_WARNING } from './storage/windowOwnership.ts';

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const file = vscode.workspace?.workspaceFile;
  const scope = await workspaceScope(
    context.globalStorageUri.fsPath,
    vscode.workspace?.workspaceFolders?.[0]?.uri.fsPath,
    file?.toString(),
  );
  let owned;
  try {
    owned = await acquireWindowOwnership(scope.root);
  } catch (error) {
    void vscode.window.showErrorMessage(
      `Orpheus could not acquire shared storage ownership: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (owned) {
    const folder = vscode.workspace?.workspaceFolders?.[0]?.uri;
    if (file?.scheme === 'file' || (!file && folder?.scheme === 'file')) {
      await rememberWorkspace(
        scope,
        file ? { file: file.toString() } : { folder: folder?.fsPath },
      ).catch((error) => console.warn('Orpheus workspace location unavailable', error));
    }
    await importLegacyChats(scope);
    activateOwned(context, scope, new WorkspaceLease(scope.root, owned));
    return;
  }
  const retry = async () => {
    if ((await vscode.window.showWarningMessage(WINDOW_OWNERSHIP_WARNING, 'Retry')) === 'Retry')
      await vscode.commands.executeCommand('workbench.action.reloadWindow');
  };
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('orpheus.chatView', {
      resolveWebviewView(view) {
        view.webview.html = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'"></head><body><h2>Orpheus is unavailable in this window</h2><p>${WINDOW_OWNERSHIP_WARNING}</p><p>Use an Orpheus command to retry after closing that window.</p></body></html>`;
      },
    }),
    ...[
      'openChat',
      'manageAgents',
      'newChat',
      'history',
      'settings',
      'checkClaudeRuntime',
      'signIn',
      'disconnectAccount',
      'configureAgent',
      'delegateTask',
    ].map((command) => vscode.commands.registerCommand(`orpheus.${command}`, retry)),
  );
  void retry();
}

function activateOwned(
  context: vscode.ExtensionContext,
  scope: WorkspaceScope,
  lease: WorkspaceLease,
  parent?: ChatViewProvider,
  panels = new WeakMap<ChatViewProvider, ManagementPanelProvider>(),
): ChatViewProvider {
  const output = vscode.window.createOutputChannel('Orpheus');
  const storage = new FileStorage(context.globalStorageUri.fsPath);
  // Adapt VS Code Thenables to SecretStore's native Promise contract.
  const profileSecrets: SecretStore = {
    get: (key) => Promise.resolve(context.secrets.get(key)),
    store: (key, value) => Promise.resolve(context.secrets.store(key, value)),
    delete: (key) => Promise.resolve(context.secrets.delete(key)),
  };
  const credentials = new CodexCredentialStore(profileSecrets);
  const secrets = workspaceSecrets(
    {
      get: profileSecrets.get,
      store: (key, value) => lease.whileOwned(() => profileSecrets.store(key, value)),
      delete: (key) => lease.whileOwned(() => profileSecrets.delete(key)),
    },
    scope.id,
  );
  const edit = profileEdits(scope.profile);
  const accounts = new AccountStore(storage, edit);
  const agents = new AgentStore(storage, accounts, edit);
  const repositoryGrants = new RepositoryGrants(secrets);
  const local = lease.storage;
  const sessions = new SessionStore(local, repositoryGrants);
  const attachmentStorage = new AttachmentStorage(join(scope.root, 'attachments'));
  const authorization = new DelegationAuthorization(secrets, agents, sessions, accounts);
  const fileGrants = new ClaudeFileGrants(secrets);
  const nativeExecutionAuthorization = new NativeExecutionAuthorization(secrets);
  agents.beforeSecurityChange = async (agentId, reason) => {
    const release = await authorization.beginChange({ agentId }, reason);
    try {
      await repositoryGrants.remove((g) => g.agentId === agentId);
      if ((await agents.get(agentId))?.provider === 'claude')
        await fileGrants.invalidateAgent(agentId);
      return release;
    } catch (error) {
      release();
      throw error;
    }
  };
  accounts.beforeSecurityChange = async (accountId, reason) => {
    const release = await authorization.beginChange({ accountId }, reason);
    try {
      await repositoryGrants.remove((g) => g.accountId === accountId);
      if ((await accounts.get(accountId))?.provider === 'claude')
        await fileGrants.invalidate(accountId);
      await nativeExecutionAuthorization.invalidateAccount(accountId, reason);
      if ((await accounts.get(accountId))?.provider === 'antigravity')
        for (const agent of await agents.list())
          if (agent.accountId === accountId) await sessions.clearThreadRefsForAgent(agent.id);
      return release;
    } catch (error) {
      release();
      throw error;
    }
  };
  sessions.beforeSecurityChange = async (sessionId, agentId, reason) => {
    const release = await authorization.beginChange({ sessionId, agentId }, reason);
    if (!agentId) await fileGrants.forgetSession(sessionId);
    return release;
  };
  const syncBindings = async () => {
    const all = await agents.list();
    const reason = 'Shared profile binding changed';
    await reconcileBindings(
      local,
      await accounts.list(),
      all,
      async (id) => {
        const release = await accounts.beforeSecurityChange!(id, reason);
        try {
          chatViewProvider.rejectApprovalsForAccount(id);
          for (const agent of all)
            if (agent.accountId === id) await sessions.clearThreadRefsForAgent(agent.id);
          for (const registry of [
            codexAdapters,
            copilotAdapters,
            claudeAdapters,
            antigravityAdapters,
          ])
            if (registry.isConnected(id)) await registry.shutdown(id);
        } finally {
          release();
        }
      },
      async (id) => {
        const release = await agents.beforeSecurityChange!(id, reason);
        try {
          await sessions.clearThreadRefsForAgent(id);
        } finally {
          release();
        }
      },
    );
  };
  const recover = () =>
    syncBindings()
      .then(() => sessions.recoverInterruptedTasks())
      .then(async () => {
        const liveHashes = new Set(
          (await sessions.list()).map((s) => createHash('sha256').update(s.id).digest('hex')),
        );
        await attachmentStorage.sweepOrphans(liveHashes);
      });
  const ready = recover();
  void ready.catch((error: Error) =>
    vscode.window.showErrorMessage(`Orpheus task recovery failed: ${error.message}`),
  );

  // Factories run lazily after initialization, allowing callbacks to reference these bindings.
  let chatViewProvider: ChatViewProvider;
  let orchestration: Orchestration;
  let managementProvider: ManagementPanelProvider;

  const listAvailableTeammates = async (excludingAgentId: string) => {
    const [all, accountList] = await Promise.all([agents.list(), accounts.list()]);
    // Unused accounts connect lazily; account/provider checks still apply at execution.
    return all
      .filter((a) => {
        const account = accountList.find((acc) => acc.id === a.accountId);
        return (
          a.id !== excludingAgentId &&
          a.delegationAuthorization !== 'deny' &&
          account &&
          (account.provider === 'codex' ||
            account.provider === 'copilot' ||
            (account.provider === 'claude' && claudeExecutionAvailable(claudeHostEnabled))) &&
          account.provider === a.provider
        );
      })
      .map((a) => ({ alias: a.alias, displayName: a.displayName, role: a.role }));
  };

  const runtime = runtimeResolver(context);
  const codexRuntime = () => runtime('codex');
  const copilotRuntime = async () => process.env.COPILOT_CLI_PATH || runtime('copilot');
  const bridgeScriptPath = vscode.Uri.joinPath(context.extensionUri, 'dist', 'mcpBridge.js').fsPath;

  const codexAdapters: CodexAdapterRegistry = new CodexAdapterRegistry(
    credentials,
    (accountId) => {
      const adapter = new CodexAdapter(
        undefined,
        (request) => chatViewProvider.requestApproval(accountId, request),
        (call) => chatViewProvider.handleAgentToolCall(accountId, call),
        (message) => output.appendLine(message),
        () => codexAdapters.mcpReadyFor(accountId),
        async () => {
          if (
            !codexAdapters.nativeAuthenticationPending &&
            !(await accounts.list()).some((account) => account.authenticationMethod === 'native')
          )
            return true;
          return (
            (await vscode.window.showWarningMessage(
              'Full access runs agent commands without a sandbox. Commands can read or change stored native Codex credentials, including credentials for other accounts.',
              { modal: true },
              'Continue with full access',
            )) === 'Continue with full access'
          );
        },
        codexRuntime,
      );
      const config = vscode.workspace.getConfiguration('orpheus');
      adapter.connectionTimeoutMs = config.get<number>('connectionTimeoutSeconds', 0) * 1000;
      adapter.requestTimeoutMs = config.get<number>('protocolRequestTimeoutSeconds', 0) * 1000;
      adapter.inactivityTimeoutMs = config.get<number>('inactivityTimeoutSeconds', 0) * 1000;
      return adapter;
    },
    vscode.Uri.joinPath(context.globalStorageUri, 'codex').fsPath,
    (accountId, codexHome) =>
      createMcpServerHost(
        accountId,
        codexHome,
        {
          agents,
          sessions,
          orchestration,
          listAvailableTeammates,
          refresh: () => chatViewProvider.refresh(),
        },
        (message) => output.appendLine(message),
      ),
    () => vscode.workspace.getConfiguration('orpheus').get<boolean>('mcpDelegationEnabled', false),
    bridgeScriptPath,
    (message) => output.appendLine(message),
    () => {
      void managementProvider?.refresh().catch((error: unknown) => {
        output.appendLine(
          `[quota] usage display refresh failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
    },
    accounts,
    (accountId, threadId, usage) => {
      if (!lease.owned) return;
      void lease
        .whileOwned(async () => {
          const matches = await resolveThreadIdentity(agents, sessions, accountId, threadId);
          for (const match of matches) {
            const agent = await agents.get(match.agentId);
            if (!agent) continue;
            await sessions.setContextUsage(match.sessionId, match.agentId, {
              ...usage,
              threadRef: threadId,
              model: agent.model,
            });
          }
          await chatViewProvider.refresh();
        })
        .catch((error) => output.appendLine('Context update failed: ' + String(error)));
    },
    () => SIWC_AUTHENTICATION_ENABLED,
    (path) => runtime.connected('codex', path),
  );
  const copilotAdapters = new CopilotAdapterRegistry(
    vscode.Uri.joinPath(context.globalStorageUri, 'copilot').fsPath,
    (accountId) =>
      new CopilotAdapter(
        (request) => chatViewProvider.requestCopilotApproval(accountId, request),
        (message) => output.appendLine(message),
        async (threadId) => {
          const host = createMcpServerHost(
            accountId,
            '',
            {
              agents,
              sessions,
              orchestration,
              listAvailableTeammates,
              refresh: () => chatViewProvider.refresh(),
            },
            (message) => output.appendLine(message),
            threadId,
            () => {
              void managementProvider?.refresh().catch(() => {});
            },
          );
          const { ipcPath, token } = await host.start();
          return {
            servers: {
              orpheus: {
                type: 'stdio',
                command: process.execPath,
                args: [bridgeScriptPath, ipcPath],
                env: { ELECTRON_RUN_AS_NODE: '1', ORPHEUS_MCP_TOKEN: token },
                tools: ['list_teammates', 'delegate_task', 'propose_plan', 'get_plan'],
              },
            },
            isReady: () => host.isConnected?.() ?? false,
            stop: () => host.stop(),
          };
        },
        copilotRuntime,
        (path) => runtime.connected('copilot', path),
      ),
    (message) => output.appendLine(message),
    () => {
      void managementProvider?.refresh().catch((error: unknown) => {
        output.appendLine(
          `[quota] copilot usage display refresh failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
    },
    copilotRuntime,
  );

  const claudeHostEnabled =
    vscode.workspace.isTrusted &&
    vscode.ExtensionMode !== undefined &&
    context.extensionMode !== undefined &&
    (context.extensionMode === vscode.ExtensionMode.Development ||
      context.extensionMode === vscode.ExtensionMode.Production);
  const detectClaude = (interactive = true) =>
    resolveClaudeExecutable({
      executable: vscode.workspace
        .getConfiguration('orpheus')
        .inspect<string>('claudeExecutablePath')
        ?.globalValue?.trim(),
      log: (message) => output.appendLine(message),
    }).catch((error) => {
      if (!(error instanceof ClaudeNotInstalled)) throw error;
      return runtime('claude', interactive);
    });
  const claudeAdapters = new ClaudeAdapterRegistry({
    hostEnabled: claudeHostEnabled,
    runtimeRoot: vscode.Uri.joinPath(context.globalStorageUri, 'claude').fsPath,
    accounts,
    requestTimeoutMs:
      vscode.workspace
        .getConfiguration?.('orpheus')
        ?.get<number>('protocolRequestTimeoutSeconds', 0) * 1000 || 0,
    selectExecutable: detectClaude,
    onConnected: (path) => runtime.connected('claude', path),
    interactiveLogin: async (handle, signal) => {
      assertClaudeAccountAccess(claudeHostEnabled);
      if (!vscode.workspace.isTrusted)
        throw new Error('Trust this workspace before Claude authentication');
      if (
        (await vscode.window.showWarningMessage(
          'Open official Claude Code authentication? Sign-in stays in its native terminal and browser. This does not enable Orpheus inference or delegation. Select your own native account; its billing rules apply.',
          { modal: true },
          'Open native Claude Code',
        )) !== 'Open native Claude Code'
      )
        throw new Error('Native Claude sign-in was not confirmed');
      signal.throwIfAborted();
      assertClaudeAccountAccess(claudeHostEnabled);
      if (!vscode.workspace.isTrusted) throw new Error('Workspace trust was revoked');
      const terminal = vscode.window.createTerminal({
        name: 'Orpheus: native Claude sign-in',
        shellPath: handle.executable,
        shellArgs: ['auth', 'login'],
        cwd: handle.configDirectory,
        strictEnv: true,
        env: claudeEnvironment(handle.configDirectory),
      });
      terminal.show();
      let abort!: () => void;
      const cancelled = new Promise<never>((_resolve, reject) => {
        abort = () => {
          terminal.dispose();
          reject(new Error('Native Claude authentication cancelled'));
        };
        signal.addEventListener('abort', abort, { once: true });
        if (signal.aborted) abort();
      });
      try {
        const choice = await Promise.race([
          vscode.window.showInformationMessage(
            'Complete native Claude Code authentication in the terminal, then check its status. Orpheus inference remains separately gated.',
            'Check native sign-in',
          ),
          cancelled,
        ]);
        if (choice !== 'Check native sign-in') throw new Error('Claude sign-in cancelled');
      } finally {
        signal.removeEventListener('abort', abort);
        terminal.dispose();
      }
    },
    approveTool: (accountId, request) => chatViewProvider.requestClaudeApproval(accountId, request),
    confirmNativeExecution: async (accountId, promptContext) => {
      assertClaudeExecutionAccess(claudeHostEnabled);
      if (!vscode.workspace.isTrusted) throw new Error('Trust this workspace before execution');
      const configuration = nativeExecutionConfiguration(claudeAdapters.statusFor(accountId));
      if (
        promptContext.sessionId &&
        (await nativeExecutionAuthorization.isGranted(
          promptContext.sessionId,
          accountId,
          promptContext.cwd,
          configuration,
        ))
      )
        return true;
      const conversationOption = promptContext.sessionId
        ? 'Allow for This Conversation'
        : undefined;
      const workspaceOption = promptContext.cwd ? 'Always Allow in This Workspace' : undefined;
      const choice = await vscode.window.showWarningMessage(
        'Run this turn in native Claude mode? It has no Orpheus filesystem or network sandbox. Native tools and hooks can access files, stored credentials and the network as your OS user. Native tool policy and your account billing apply; cross-agent delegation still needs separate authorization.',
        { modal: true },
        'Allow Once',
        ...(conversationOption ? [conversationOption] : []),
        ...(workspaceOption ? [workspaceOption] : []),
      );
      if (conversationOption && choice === conversationOption)
        nativeExecutionAuthorization.allowSession(promptContext.sessionId!, accountId);
      else if (workspaceOption && choice === workspaceOption)
        await nativeExecutionAuthorization.allowWorkspace(
          accountId,
          promptContext.cwd!,
          configuration,
        );
      else if (choice !== 'Allow Once') return false;
      assertClaudeExecutionAccess(claudeHostEnabled);
      if (!vscode.workspace.isTrusted) throw new Error('Workspace trust was revoked');
      return true;
    },
    createMcp: async (accountId, threadId) => {
      assertClaudeExecutionAccess(claudeHostEnabled);
      const host = createMcpServerHost(
        accountId,
        '',
        {
          agents,
          sessions,
          orchestration,
          listAvailableTeammates,
          refresh: () => chatViewProvider.refresh(),
        },
        (message) => output.appendLine(message),
        threadId,
      );
      const { ipcPath, token } = await host.start();
      return {
        isReady: () => host.isConnected?.() ?? false,
        servers: {
          orpheus: {
            type: 'stdio',
            command: process.execPath,
            args: [bridgeScriptPath, ipcPath],
            env: { ELECTRON_RUN_AS_NODE: '1', ORPHEUS_MCP_TOKEN: token },
          },
        },
        stop: () => host.stop(),
      };
    },
    log: (message) => output.appendLine(message),
  });
  const antigravityAdapters = new AntigravityAdapterRegistry({
    accounts,
    log: (message) => output.appendLine(message),
    runtimeRoot: vscode.Uri.joinPath(context.globalStorageUri, 'antigravity').fsPath,
    checkAccess: () => {
      if (!vscode.workspace.isTrusted)
        throw new Error('Workspace trust is required for Gemini (Antigravity)');
    },
    onContext: (accountId, threadId, usage) => {
      if (!lease.owned) return;
      void lease
        .whileOwned(async () => {
          for (const match of await resolveThreadIdentity(agents, sessions, accountId, threadId)) {
            const agent = await agents.get(match.agentId);
            if (agent)
              await sessions.setContextUsage(match.sessionId, match.agentId, {
                ...usage,
                threadRef: threadId,
                model: agent.model,
              });
          }
          await chatViewProvider.refresh();
        })
        .catch((error: Error) =>
          output.appendLine(`Antigravity context update failed: ${error.message}`),
        );
    },
    selectExecutable: () =>
      resolveAntigravityExecutable(
        vscode.workspace
          .getConfiguration('orpheus')
          .inspect<string>('antigravityExecutablePath')
          ?.globalValue?.trim(),
      ),
    confirmBindingChange: async (previous, current) =>
      (await vscode.window.showWarningMessage(
        `Link Gemini (Antigravity) to ${current} instead of ${previous}? Existing Orpheus thread bindings and delegation grants will be invalidated.`,
        { modal: true },
        'Link native account',
      )) === 'Link native account',
    interactiveLogin: async (executable, signal) => {
      if (!vscode.workspace.isTrusted)
        throw new Error('Trust this workspace before native Google authentication');
      if (
        (await vscode.window.showWarningMessage(
          'Open native Google authentication for Gemini (Antigravity)? It uses your normal OS account and credential store. Choose your personal Google plan; do not select API-key or Cloud project billing. Orpheus does not receive credentials or change saved settings.',
          { modal: true },
          'Open native Google authentication',
        )) !== 'Open native Google authentication'
      )
        throw new Error('Native Google authentication was not confirmed');
      signal.throwIfAborted();
      if (!vscode.workspace.isTrusted) throw new Error('Workspace trust was revoked');
      const terminal = vscode.window.createTerminal({
        name: 'Orpheus: Gemini (Antigravity) authentication',
        shellPath: executable,
        shellArgs: ['--settings', JSON.stringify(ANTIGRAVITY_SETTINGS), 'login'],
        strictEnv: true,
        env: antigravityEnvironment(),
      });
      terminal.show();
      let abort!: () => void;
      const cancelled = new Promise<never>((_resolve, reject) => {
        abort = () => {
          terminal.dispose();
          reject(new Error('Native Google authentication cancelled'));
        };
        signal.addEventListener('abort', abort, { once: true });
        if (signal.aborted) abort();
      });
      try {
        const choice = await Promise.race([
          vscode.window.showInformationMessage(
            'Complete Google sign-in in the native terminal, then check authentication. Keep authorization codes in that terminal.',
            'Check native sign-in',
          ),
          cancelled,
        ]);
        if (choice !== 'Check native sign-in')
          throw new Error('Native Google authentication cancelled');
      } finally {
        signal.removeEventListener('abort', abort);
        terminal.dispose();
      }
    },
    onChange: () => {
      void Promise.all([managementProvider?.refresh(), chatViewProvider?.refresh()]).catch(
        (error: Error) =>
          output.appendLine(`Antigravity account view refresh failed: ${error.message}`),
      );
    },
  });
  const configureAntigravityExecutable = async () => {
    const value = await vscode.window.showInputBox({
      prompt:
        'Absolute path to the native Antigravity executable (agy or agy.exe). Leave empty for automatic detection.',
      value:
        vscode.workspace.getConfiguration('orpheus').inspect<string>('antigravityExecutablePath')
          ?.globalValue ?? '',
    });
    if (value === undefined) return;
    if (value.trim()) await resolveAntigravityExecutable(value.trim());
    // The onDidChangeConfiguration handler below reacts to this update: it invalidates
    // and re-checks each Antigravity account. Re-checking here too would race it and
    // lose, leaving the account stuck unchecked (both sides call the registry
    // concurrently for the same account).
    await vscode.workspace
      .getConfiguration('orpheus')
      .update('antigravityExecutablePath', value.trim(), vscode.ConfigurationTarget.Global);
  };
  const registryFor = (provider: ProviderId): AdapterRegistry => {
    switch (provider) {
      case 'codex':
        return codexAdapters;
      case 'copilot':
        return copilotAdapters;
      case 'claude':
        return claudeAdapters;
      case 'antigravity':
        return antigravityAdapters;
      default:
        throw new Error(`Unsupported provider: ${String(provider)}`);
    }
  };

  // Orchestration's AdapterResolver is synchronous (the adapter must already be
  // connected); an account is only ever live in exactly one supported registry.
  const resolveConnectedAdapter = (accountId: string): ProviderAdapter => {
    if (codexAdapters.isConnected(accountId)) return codexAdapters.resolve(accountId);
    if (copilotAdapters.isConnected(accountId)) return copilotAdapters.resolve(accountId);
    if (claudeAdapters.isConnected(accountId)) return claudeAdapters.resolve(accountId);
    if (antigravityAdapters.isConnected(accountId)) return antigravityAdapters.resolve(accountId);
    throw new Error(`Account ${accountId} is not connected — call ensureConnected() first`);
  };

  orchestration = new Orchestration(
    agents,
    sessions,
    resolveConnectedAdapter,
    listAvailableTeammates,
    (fromAgent, toAgent, taskDescription, sessionId, signal) =>
      chatViewProvider.requestDelegationApproval(
        fromAgent,
        toAgent,
        taskDescription,
        sessionId,
        signal,
      ),
    {
      questions: (sessionId, agent) => (questions, signal, blocking) =>
        chatViewProvider.answerQuestions(sessionId, agent, questions, signal, blocking),
      delegationCeilingSupported: (agent, permissions) => {
        switch (agent.provider) {
          case 'codex':
            return true;
          case 'copilot':
            return CopilotAdapter.supportsDelegationCeiling(permissions);
          case 'claude':
            return (
              claudeExecutionAvailable(claudeHostEnabled) &&
              ClaudeAdapter.supportsDelegationCeiling(permissions)
            );
          default:
            return false;
        }
      },
      prepare: async (sessionId, agent, signal) => {
        await chatViewProvider.refresh();
        signal.throwIfAborted();
        chatViewProvider.assertExecutionAllowed();
        const cwd = await chatViewProvider.prepareWorkspace(sessionId);
        signal.throwIfAborted();
        const adapter = await registryFor(agent.provider).ensureConnected(agent.accountId);
        if (agent.provider === 'codex') {
          const codexAdapter = adapter as CodexAdapter;
          codexAdapter.requestTimeoutMs =
            vscode.workspace
              .getConfiguration('orpheus')
              .get<number>('protocolRequestTimeoutSeconds', 0) * 1000;
          codexAdapter.inactivityTimeoutMs =
            vscode.workspace
              .getConfiguration('orpheus')
              .get<number>('inactivityTimeoutSeconds', 0) * 1000;
        }
        chatViewProvider.assertExecutionAllowed();
        await chatViewProvider.refresh();
        // Refresh an open Management panel when a chat turn changes connection state.
        await managementProvider.refresh();
        return { cwd };
      },
      turnStarted: async () => chatViewProvider.refresh(),
      finish: (sessionId, agent) => chatViewProvider.rejectApprovalsForTask(sessionId, agent.id),
      timeoutSeconds: (agent) =>
        agent.executionTimeoutSeconds ??
        vscode.workspace.getConfiguration('orpheus').get<number>('executionTimeoutSeconds', 0),
      reserveWriter: repositoryWriters(scope.profile),
      conversationDirectory: async (sessionId) => {
        const key = createHash('sha256').update(sessionId).digest('hex');
        const dir = join(scope.root, 'conversations', key);
        await mkdir(dir, { recursive: true, mode: 0o700 });
        return dir;
      },
      delegationEnabled: () =>
        vscode.workspace.getConfiguration('orpheus').get<boolean>('delegationEnabled', true),
      mcpDelegationActive: (agent) => codexAdapters.mcpReadyFor(agent.accountId),
      ensureConnected: (agent) => registryFor(agent.provider).ensureConnected(agent.accountId),
    },
    // Attempt a lazy connection; an uncached adapter does not mean the provider is unavailable.
    async (agent) => {
      try {
        await registryFor(agent.provider).ensureConnected(agent.accountId);
        return { available: true };
      } catch (error) {
        return { available: false, reason: error instanceof Error ? error.message : String(error) };
      }
    },
    // Display hint only; never gates delegation.
    (agent) => registryFor(agent.provider).isConnected(agent.accountId),
    authorization,
  );

  chatViewProvider = new ChatViewProvider(
    context.extensionUri,
    accounts,
    agents,
    sessions,
    orchestration,
    codexAdapters,
    copilotAdapters,
    claudeAdapters,
    context.workspaceState,
    ready,
    () => managementProvider.refresh(),
    (message) => output.appendLine(message),
    () => claudeExecutionAvailable(claudeHostEnabled),
    antigravityAdapters,
    attachmentStorage,
    fileGrants,
    secrets,
    scope,
    parent,
    parent
      ? undefined
      : (target, lock) =>
          activateOwned(
            context,
            target,
            new WorkspaceLease(target.root, lock),
            chatViewProvider,
            panels,
          ),
    lease,
  );

  context.subscriptions.push(lease);
  void ready.then(
    () => lease.listen(() => chatViewProvider.canYield(), recover),
    () => {},
  );
  const buildSignInDeps = () => ({
    makeProbeAdapter: () =>
      new CodexAdapter(
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        codexRuntime,
      ),
    openExternal: async (url: string): Promise<void> => {
      if (!(await vscode.env.openExternal(vscode.Uri.parse(url))))
        throw new Error('Could not open the sign-in browser');
    },
    siwcAuthenticationEnabled: () => SIWC_AUTHENTICATION_ENABLED,
    chooseAuthenticationMethod: (): Promise<CodexAuthenticationMethod | undefined> =>
      chooseCodexAuthenticationMethod(async () => {
        const selected = await vscode.window.showQuickPick(
          [
            {
              label: 'Native Codex',
              description: 'Sign in through the Codex runtime',
              method: 'native' as const,
            },
            {
              label: 'Sign in with ChatGPT (SIWC)',
              description: 'Authorize Orpheus to use your ChatGPT plan',
              method: 'siwc' as const,
            },
          ],
          { placeHolder: 'Choose how to authenticate this Codex account' },
        );
        return selected?.method;
      }),
    nativeSignIn: async (
      accountId: string,
      identity?: import('./accounts/accounts.types.ts').NativeCodexIdentity,
    ) =>
      await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: 'Orpheus: sign in to native Codex in your browser',
          cancellable: true,
        },
        async (_progress, cancellation) => {
          const abort = new AbortController();
          const listener = cancellation.onCancellationRequested(() => abort.abort());
          try {
            return await codexAdapters.signInNative(
              accountId,
              async (url) => {
                if (!(await vscode.env.openExternal(vscode.Uri.parse(url))))
                  throw new Error('Could not open the sign-in browser');
              },
              identity,
              abort.signal,
            );
          } finally {
            listener.dispose();
          }
        },
      ),
  });

  // One shared provider picker for both the command-palette sign-in flow and the
  // management panel's "Add account" button.
  const chooseProvider = async (): Promise<ProviderId | undefined> => {
    const picked = await vscode.window.showQuickPick(
      [
        { label: 'ChatGPT (Codex)', provider: 'codex' as const },
        { label: 'GitHub (Copilot)', provider: 'copilot' as const },
        {
          label: 'Gemini (Antigravity)',
          provider: 'antigravity' as const,
          description: 'One native Google account; multiple agents. No Gemini API key.',
        },
        ...(claudeHostEnabled
          ? [
              {
                label: 'Claude (native CLI)',
                provider: 'claude' as const,
                description:
                  'Create a local account; authenticate separately. Inference readiness is checked independently.',
              },
            ]
          : []),
      ],
      { placeHolder: 'Select a provider for the account' },
    );
    return picked?.provider;
  };

  const signInCopilot = async (
    labelHint: string,
  ): Promise<import('./accounts/accounts.types.ts').Account> =>
    vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Orpheus: sign in to GitHub Copilot',
        cancellable: true,
      },
      async (progress, cancellation) => {
        const abort = new AbortController();
        const listener = cancellation.onCancellationRequested(() => abort.abort());
        try {
          return await performCopilotSignIn(
            {
              accounts,
              copilotAdapters,
              signal: abort.signal,
              onDeviceCode: (url, code) => {
                progress.report({ message: `Visit ${url} and enter code ${code}` });
                void vscode.env.clipboard.writeText(code);
                void vscode.window.showInformationMessage(
                  `Enter code ${code} at ${url} (copied to clipboard)`,
                );
                void vscode.env.openExternal(vscode.Uri.parse(url));
              },
            },
            labelHint,
          );
        } finally {
          listener.dispose();
        }
      },
    );

  const disconnectAccountFlow = async (accountId: string): Promise<void> => {
    const release = await authorization.beginChange({ accountId }, 'Account removed');
    try {
      const account = await accounts.get(accountId);
      if (account?.provider === 'copilot') {
        await copilotAdapters.removeAccount(accountId);
      } else if (account?.provider === 'codex') {
        if (account.authenticationMethod === 'native') await codexAdapters.logoutNative(accountId);
        else {
          await codexAdapters.shutdown(accountId);
          await credentials.delete(accountId);
        }
      } else if (account?.provider === 'claude') {
        await claudeAdapters.removeAccount(accountId);
      } else if (account) {
        await registryFor(account.provider).shutdown(accountId);
      }
      await accounts.remove(accountId);
    } finally {
      release();
    }
    chatViewProvider.rejectApprovalsForAccount(accountId);
  };

  managementProvider = new ManagementPanelProvider({
    lease,
    extensionUri: context.extensionUri,
    accounts,
    agents,
    codexAdapters,
    copilotAdapters,
    claudeAdapters,
    antigravityAdapters,
    configureAntigravityExecutable,
    reauthenticateAntigravity: async (accountId) => {
      const release = await authorization.beginChange(
        { accountId },
        'Native Google authentication requested',
      );
      try {
        await antigravityAdapters.shutdown(accountId);
        for (const agent of await agents.list())
          if (agent.accountId === accountId) await sessions.clearThreadRefsForAgent(agent.id);
        await antigravityAdapters.signIn(accountId);
      } finally {
        release();
      }
    },
    chooseProvider,
    signInCopilot,
    createClaudeAccount: (label) => createClaudeAccount({ accounts, claudeAdapters }, label),
    reauthenticateClaude: async (accountId) => {
      const release = await authorization.beginChange(
        { accountId },
        'Native Claude authentication requested',
      );
      try {
        await claudeAdapters.shutdown(accountId);
        for (const agent of await agents.list())
          if (agent.accountId === accountId) await sessions.clearThreadRefsForAgent(agent.id);
        await fileGrants.invalidate(accountId);
        await claudeAdapters.signIn(accountId);
        await nativeExecutionAuthorization.invalidateAccount(
          accountId,
          'Native Claude authentication changed',
        );
      } finally {
        release();
      }
    },
    claudeAccountManagementAvailable: () => claudeHostEnabled,
    claudeAvailable: () => claudeExecutionAvailable(claudeHostEnabled),
    credentials,
    buildSignInDeps,
    codexSiwcAuthenticationEnabled: () => SIWC_AUTHENTICATION_ENABLED,
    disconnectAccount: disconnectAccountFlow,
    onChange: () => chatViewProvider.refresh(),
    clearAgentThreadRefs: (agentId) => sessions.clearThreadRefsForAgent(agentId),
    log: (message) => output.appendLine(message),
    authorization,
    nativeExecutionAuthorization,
    fileGrants,
    repositoryGrants,
    getDelegationContext: () => chatViewProvider.getDelegationContext(),
    previewDelegation: (fromAlias, toAlias) =>
      chatViewProvider.previewDelegation(fromAlias, toAlias),
    requestDelegation: (fromAlias, toAlias, task) =>
      chatViewProvider.requestDelegation(fromAlias, toAlias, task),
    readOrpheusSettings: () => {
      const config = vscode.workspace.getConfiguration('orpheus');
      return {
        defaultPromptSubmitMode: config.get<'queue' | 'steer'>('defaultPromptSubmitMode', 'queue'),
        delegationEnabled: config.get<boolean>('delegationEnabled', true),
        mcpDelegationEnabled: config.get<boolean>('mcpDelegationEnabled', false),
      };
    },
    updateOrpheusSetting: async (key, value) => {
      try {
        await vscode.workspace
          .getConfiguration('orpheus')
          .update(key, value, vscode.ConfigurationTarget.Global);
        return {};
      } catch (error) {
        return { error: error instanceof Error ? error.message : String(error) };
      }
    },
  });

  context.subscriptions.push(
    observeProfile(
      scope.profile,
      async () => {
        await ready;
        if (!lease.owned) return;
        await lease.whileOwned(syncBindings);
        await chatViewProvider.refresh();
        await managementProvider.refresh();
      },
      (e) => output.appendLine('Profile refresh failed: ' + String(e)),
    ),
  );

  // Check saved native bindings without opening a login flow or starting inference.
  // Each provider can refresh its views independently while other checks finish.
  void (async () => {
    const existing = await accounts.list();
    await Promise.allSettled([
      ...existing
        .filter((account) => account.provider === 'claude')
        .map((account) => claudeAdapters.refreshAccount(account.id)),
      ...existing
        .filter((account) => account.provider === 'antigravity')
        .map((account) => antigravityAdapters.refreshAccount(account.id)),
    ]);
    await chatViewProvider.refresh();
    await managementProvider.refresh();
  })().catch((error: Error) =>
    output.appendLine(`Initial account status check failed: ${error.message}`),
  );

  const authorizationSettings = vscode.workspace.onDidChangeConfiguration((event) => {
    if (event.affectsConfiguration('orpheus.antigravityExecutablePath')) {
      void (async () => {
        for (const account of await accounts.list()) {
          if (account.provider !== 'antigravity') continue;
          const release = await authorization.beginChange(
            { accountId: account.id },
            'Antigravity executable changed',
          );
          try {
            await antigravityAdapters.shutdown(account.id);
            for (const agent of await agents.list())
              if (agent.accountId === account.id) await sessions.clearThreadRefsForAgent(agent.id);
            await antigravityAdapters.refreshAccount(account.id, true);
          } finally {
            release();
          }
        }
        await managementProvider.refresh();
        await chatViewProvider.refresh();
      })().catch((error: Error) =>
        output.appendLine(`Antigravity executable change failed: ${error.message}`),
      );
    }
    if (
      event.affectsConfiguration('orpheus.delegationEnabled') &&
      !vscode.workspace.getConfiguration('orpheus').get<boolean>('delegationEnabled', true)
    ) {
      void authorization
        .beginChange({}, 'Delegation disabled globally')
        .then((release) => {
          release();
          return managementProvider.refresh();
        })
        .catch((error) =>
          output.appendLine(
            `Delegation authorization invalidation failed: ${error instanceof Error ? error.message : String(error)}`,
          ),
        );
    }
  });
  context.subscriptions.push(authorizationSettings);

  let signInPending = false;
  context.subscriptions.push({
    dispose: () => {
      orchestration.cancelAll();
      codexAdapters.disposeAll();
      copilotAdapters.disposeAll();
      claudeAdapters.disposeAll();
      antigravityAdapters.disposeAll();
      chatViewProvider.rejectAllApprovals();
      output.dispose();
    },
  });
  // A History workspace has its own stores and execution services, but shares
  // the existing sidebar and must never register a second set of commands.
  panels.set(chatViewProvider, managementProvider);
  if (parent) return chatViewProvider;
  const activePanel = () => panels.get(chatViewProvider.activeChat)!;
  context.subscriptions.push(
    vscode.commands.registerCommand('orpheus.openChat', () =>
      vscode.commands.executeCommand('orpheus.chatView.focus'),
    ),
    vscode.commands.registerCommand('orpheus.manageAgents', (section?: ManagementSection) =>
      activePanel().show(section),
    ),
    vscode.commands.registerCommand('orpheus.newChat', () => chatViewProvider.newEditorChat()),
    vscode.commands.registerCommand('orpheus.history', () =>
      chatViewProvider.activeChat.showHistory(),
    ),
    vscode.commands.registerCommand('orpheus.settings', () =>
      chatViewProvider.activeChat.showSettings(),
    ),
    vscode.commands.registerCommand('orpheus.checkClaudeRuntime', async () => {
      try {
        const executable = await detectClaude();
        const version = await readClaudeVersion(executable);
        output.appendLine(`[claude] ${version} executable=${executable}`);
        void vscode.window.showInformationMessage(
          `${version} detected. Configure and authenticate accounts in Management; inference readiness is separate. See Orpheus output for extension host PATH diagnostics.`,
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        output.appendLine(`[claude] ${message}`);
        void vscode.window.showErrorMessage(message);
      }
    }),
    vscode.window.registerWebviewViewProvider('orpheus.chatView', chatViewProvider),
    observeHistorySelection(
      scope,
      async (id) => {
        await ready;
        if (
          !vscode.workspace.isTrusted ||
          !(await sessions.get(id)) ||
          chatViewProvider.activeChat !== chatViewProvider
        )
          return;
        await chatViewProvider.openSession(id);
        await vscode.commands.executeCommand('orpheus.chatView.focus');
      },
      (error) => {
        void vscode.window.showWarningMessage('Could not resume conversation: ' + String(error));
      },
    ),

    vscode.commands.registerCommand('orpheus.signIn', async () => {
      if (signInPending) return;
      signInPending = true;
      try {
        const provider = await chooseProvider();
        if (!provider) return;
        if (provider === 'antigravity') {
          await antigravityAdapters.createAccount('Gemini (Antigravity)');
          await chatViewProvider.refresh();
          await managementProvider.refresh();
          return;
        }
        if (provider === 'claude') {
          const account = await createClaudeAccount({ accounts, claudeAdapters }, 'Claude account');
          void vscode.window.showInformationMessage(
            `Created ${account.label}. Use Management → Accounts to authenticate. Inference remains separately gated.`,
          );
          await chatViewProvider.refresh();
          await managementProvider.refresh();
          return;
        }
        if (provider !== 'codex' && provider !== 'copilot')
          throw new Error(`Unsupported provider: ${String(provider)}`);
        const account =
          provider === 'copilot'
            ? await signInCopilot('GitHub Account')
            : await (async () => {
                const deps = buildSignInDeps();
                const method = await deps.chooseAuthenticationMethod();
                if (!method) return undefined;
                return performSignIn(
                  { ...deps, accounts, credentials, codexAdapters },
                  method === 'native' ? 'Native Codex Account' : 'ChatGPT Account',
                  method,
                );
              })();
        if (!account) return;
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
      const account = all.find((a) => a.id === picked.accountId);
      if (!account) throw new Error('Unknown account');
      await registryFor(account.provider).shutdown(picked.accountId);
      chatViewProvider.rejectApprovalsForAccount(picked.accountId);
      await chatViewProvider.refresh();
      await managementProvider.refresh();
    }),

    vscode.commands.registerCommand('orpheus.configureAgent', () => activePanel().show('agents')),

    vscode.commands.registerCommand('orpheus.delegateTask', () => activePanel().show('delegation')),
  );
  return chatViewProvider;
}

export function deactivate(): void {}
