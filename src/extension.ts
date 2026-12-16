import { DelegationAuthorization } from './permissions/delegationAuthorization.ts';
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
import type { CodexAuthenticationMethod, ProviderId } from './accounts/accounts.types.ts';
import { performSignIn } from './providers/codex/signInFlow.ts';
import { CopilotAdapter } from './providers/copilot/copilotAdapter.ts';
import { CopilotAdapterRegistry } from './providers/copilot/copilotAdapterRegistry.ts';
import { performCopilotSignIn } from './providers/copilot/signInFlow.ts';
import type { AdapterRegistry, ProviderAdapter } from './providers/provider.contract.ts';
import { ChatViewProvider } from './ui/chatViewProvider.ts';
import { ManagementPanelProvider } from './ui/management/managementPanelProvider.ts';
import type { ManagementSection } from './ui/management/managementProtocol.ts';
import { createMcpServerHost } from './providers/mcp/mcpServerHost.ts';
import { resolveThreadIdentity } from './providers/mcp/threadIdentity.ts';

export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel('Orpheus');
  const storage = new FileStorage(context.globalStorageUri.fsPath);
  // Adapt VS Code Thenables to SecretStore's native Promise contract.
  const secrets: SecretStore = {
    get: (key) => Promise.resolve(context.secrets.get(key)),
    store: (key, value) => Promise.resolve(context.secrets.store(key, value)),
    delete: (key) => Promise.resolve(context.secrets.delete(key)),
  };
  const credentials = new CodexCredentialStore(secrets);
  const accounts = new AccountStore(storage);
  const agents = new AgentStore(storage, accounts);
  const sessions = new SessionStore(storage);
  const authorization = new DelegationAuthorization(secrets, agents, sessions, accounts);
  agents.beforeSecurityChange = (agentId, reason) => authorization.beginChange({ agentId }, reason);
  accounts.beforeSecurityChange = (accountId, reason) =>
    authorization.beginChange({ accountId }, reason);
  sessions.beforeSecurityChange = (sessionId, agentId, reason) =>
    authorization.beginChange({ sessionId, agentId }, reason);
  const ready = sessions.recoverInterruptedTasks();
  void ready.catch((error: Error) =>
    vscode.window.showErrorMessage(`Orpheus task recovery failed: ${error.message}`),
  );

  // Factories run lazily after initialization, allowing callbacks to reference these bindings.
  let chatViewProvider: ChatViewProvider;
  let orchestration: Orchestration;
  let managementProvider: ManagementPanelProvider;

  const listAvailableTeammates = async (excludingAgentId: string) => {
    const [all, accountList] = await Promise.all([agents.list(), accounts.list()]);
    // Unused accounts connect lazily; exclude only teammates whose accounts were removed.
    // Native accounts are temporarily unsupported (NATIVE_AUTH_DISABLED_REASON): excluded
    // from delegation eligibility, not just connection.
    return all
      .filter((a) => {
        const account = accountList.find((acc) => acc.id === a.accountId);
        return (
          a.id !== excludingAgentId &&
          a.delegationAuthorization !== 'deny' &&
          account &&
          account.authenticationMethod !== 'native'
        );
      })
      .map((a) => ({ alias: a.alias, displayName: a.displayName, role: a.role }));
  };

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
      void (async () => {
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
      })();
    },
  );
  const copilotAdapters = new CopilotAdapterRegistry(
    vscode.Uri.joinPath(context.globalStorageUri, 'copilot').fsPath,
    (accountId) =>
      new CopilotAdapter(
        undefined,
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
      ),
    (message) => output.appendLine(message),
    () => {
      void managementProvider?.refresh().catch((error: unknown) => {
        output.appendLine(
          `[quota] copilot usage display refresh failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
    },
  );

  const registryFor = (provider: ProviderId): AdapterRegistry =>
    provider === 'copilot' ? copilotAdapters : codexAdapters;

  // Orchestration's AdapterResolver is synchronous (the adapter must already be
  // connected); an account is only ever live in exactly one of the two registries.
  const resolveConnectedAdapter = (accountId: string): ProviderAdapter => {
    if (codexAdapters.isConnected(accountId)) return codexAdapters.resolve(accountId);
    if (copilotAdapters.isConnected(accountId)) return copilotAdapters.resolve(accountId);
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
      delegationCeilingSupported: (agent, permissions) =>
        agent.provider === 'codex' || CopilotAdapter.supportsDelegationCeiling(permissions),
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
      conversationDirectory: async (sessionId) => {
        const key = createHash('sha256').update(sessionId).digest('hex');
        const dir = vscode.Uri.joinPath(context.globalStorageUri, 'conversations', key).fsPath;
        await mkdir(dir, { recursive: true, mode: 0o700 });
        return dir;
      },
      delegationEnabled: () =>
        vscode.workspace.getConfiguration('orpheus').get<boolean>('delegationEnabled', true),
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
    context.workspaceState,
    ready,
    () => managementProvider.refresh(),
    (message) => output.appendLine(message),
  );

  const buildSignInDeps = () => ({
    openExternal: async (url: string): Promise<void> => {
      if (!(await vscode.env.openExternal(vscode.Uri.parse(url))))
        throw new Error('Could not open the sign-in browser');
    },
    // Native Codex sign-in is temporarily disabled (NATIVE_AUTH_DISABLED_REASON);
    // SIWC is the only choice until it's re-enabled.
    chooseAuthenticationMethod: async (): Promise<CodexAuthenticationMethod | undefined> => 'siwc',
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
      ],
      { placeHolder: 'Select a provider to sign in to' },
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
      } else if (account?.authenticationMethod === 'native') {
        await codexAdapters.logoutNative(accountId);
      } else {
        await codexAdapters.shutdown(accountId);
        await credentials.delete(accountId);
      }
      await accounts.remove(accountId);
    } finally {
      release();
    }
    chatViewProvider.rejectApprovalsForAccount(accountId);
  };

  managementProvider = new ManagementPanelProvider({
    extensionUri: context.extensionUri,
    accounts,
    agents,
    codexAdapters,
    copilotAdapters,
    chooseProvider,
    signInCopilot,
    credentials,
    buildSignInDeps,
    disconnectAccount: disconnectAccountFlow,
    onChange: () => chatViewProvider.refresh(),
    clearAgentThreadRefs: (agentId) => sessions.clearThreadRefsForAgent(agentId),
    log: (message) => output.appendLine(message),
    authorization,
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

  const authorizationSettings = vscode.workspace.onDidChangeConfiguration((event) => {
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
  context.subscriptions.push(
    {
      dispose: () => {
        orchestration.cancelAll();
        codexAdapters.disposeAll();
        copilotAdapters.disposeAll();
        chatViewProvider.rejectAllApprovals();
        output.dispose();
      },
    },
    vscode.commands.registerCommand('orpheus.openChat', () =>
      vscode.commands.executeCommand('orpheus.chatView.focus'),
    ),
    vscode.commands.registerCommand('orpheus.manageAgents', (section?: ManagementSection) =>
      managementProvider.show(section),
    ),
    vscode.commands.registerCommand('orpheus.newChat', () => chatViewProvider.newChat()),
    vscode.commands.registerCommand('orpheus.history', () => chatViewProvider.showHistory()),
    vscode.commands.registerCommand('orpheus.settings', () => chatViewProvider.showSettings()),
    vscode.window.registerWebviewViewProvider('orpheus.chatView', chatViewProvider),

    vscode.commands.registerCommand('orpheus.signIn', async () => {
      if (signInPending) return;
      signInPending = true;
      try {
        const provider = await chooseProvider();
        if (!provider) return;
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
      await registryFor(account?.provider ?? 'codex').shutdown(picked.accountId);
      chatViewProvider.rejectApprovalsForAccount(picked.accountId);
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
