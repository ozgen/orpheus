import type { ClaudeFileGrants } from '../../providers/claude/claudeFileGrants.ts';
import type { AntigravityAdapterRegistry } from '../../providers/antigravity/antigravityAdapterRegistry.ts';
import { assertAntigravityExecutionOptions } from '../../providers/antigravity/antigravityRuntime.ts';
import { CLAUDE_UNAVAILABLE_REASON } from '../../providers/claude/claudeAdapterRegistry.ts';
import type { ClaudeAccountStatus } from '../../providers/claude/claudeAdapterRegistry.ts';
import type { DelegationAuthorization } from '../../permissions/delegationAuthorization.ts';
import type { NativeExecutionAuthorization } from '../../providers/claude/nativeExecutionAuthorization.ts';
import * as vscode from 'vscode';
import { randomUUID } from 'node:crypto';
import type { AccountStore } from '../../accounts/accounts.ts';
import type { AgentStore } from '../../agents/agents.ts';
import type { Agent } from '../../agents/agents.types.ts';
import type { CodexAdapterRegistry } from '../../providers/codex/codexAdapterRegistry.ts';
import type { CopilotAdapterRegistry } from '../../providers/copilot/copilotAdapterRegistry.ts';
import { performSignIn, performReauthentication } from '../../providers/codex/signInFlow.ts';
import type { SignInFlowDeps } from '../../providers/codex/signInFlow.ts';
import { renderManagementHtml } from './managementWebviewHtml.ts';
import type {
  AgentDetail,
  DelegationContext,
  ManagementHostMessage,
  ManagementRenderState,
  ManagementSection,
  ManagementWebviewMessage,
  OrpheusSettingsValues,
} from './managementProtocol.ts';
import type { DelegationPreview } from '../../orchestration/orchestration.ts';
import type { AdapterRegistry, ModelInfo } from '../../providers/provider.contract.ts';
import type { Account, ProviderId } from '../../accounts/accounts.types.ts';

export interface ManagementPanelDeps {
  lease?: import('../../storage/workspaceLease.ts').WorkspaceLease;
  repositoryGrants?: import('../../permissions/repositoryGrants.ts').RepositoryGrants;
  authorization?: DelegationAuthorization;
  fileGrants?: ClaudeFileGrants;
  nativeExecutionAuthorization?: NativeExecutionAuthorization;
  extensionUri: vscode.Uri;
  accounts: AccountStore;
  agents: AgentStore;
  codexAdapters: CodexAdapterRegistry;
  copilotAdapters: CopilotAdapterRegistry;
  claudeAdapters: AdapterRegistry & {
    collaborationFor?(accountId: string): { active: 'mcp' | 'mcpPending' | 'notConnected' };
    statusFor?(accountId: string): ClaudeAccountStatus;
    refreshAccount?(accountId: string): Promise<ClaudeAccountStatus>;
  };
  antigravityAdapters?: AntigravityAdapterRegistry;
  configureAntigravityExecutable?: () => Promise<void>;
  reauthenticateAntigravity?: (accountId: string) => Promise<void>;
  buildSignInDeps: () => Omit<SignInFlowDeps, 'accounts' | 'credentials' | 'codexAdapters'>;
  // Cheap, side-effect-free: safe to call from buildState(). buildSignInDeps() is reserved for
  // actual sign-in/reauthentication actions and must not be invoked merely to render state.
  codexSiwcAuthenticationEnabled?: () => boolean;
  credentials: SignInFlowDeps['credentials'];
  disconnectAccount: (accountId: string) => Promise<void>;
  onChange: () => Promise<void>;
  // Provider choice for a new account; Codex's own auth-method choice stays within buildSignInDeps.
  chooseProvider: () => Promise<ProviderId | undefined>;
  signInCopilot: (labelHint: string) => Promise<Account>;
  createClaudeAccount?: (labelHint: string) => Promise<Account>;
  reauthenticateClaude?: (accountId: string) => Promise<void>;
  claudeAccountManagementAvailable?: () => boolean;
  claudeAvailable?: () => boolean;
  /** Clears any stale provider thread reference left over from the agent's previous account. */
  clearAgentThreadRefs: (agentId: string) => Promise<void>;
  log?: (message: string) => void;
  getDelegationContext: () => Promise<DelegationContext>;
  // Informational preview; execution repeats authorization checks.
  previewDelegation: (
    fromAlias: string,
    toAlias: string,
  ) => Promise<DelegationPreview | { error: string }>;
  // Results stream into the active chat session.
  requestDelegation: (
    fromAlias: string,
    toAlias: string,
    task: string,
  ) => Promise<{ error?: string }>;
  readOrpheusSettings: () => OrpheusSettingsValues;
  // Application-scoped settings must be written to ConfigurationTarget.Global.
  updateOrpheusSetting: (
    key: keyof OrpheusSettingsValues,
    value: boolean | 'queue' | 'steer',
  ) => Promise<{ error?: string }>;
}

export class ManagementPanelProvider {
  private readonly deps: ManagementPanelDeps;
  private panel: vscode.WebviewPanel | undefined;
  private readonly modelsByAccount = new Map<string, ModelInfo[]>();

  constructor(deps: ManagementPanelDeps) {
    this.deps = deps;
  }

  private registryFor(provider: ProviderId): AdapterRegistry {
    switch (provider) {
      case 'codex':
        return this.deps.codexAdapters;
      case 'copilot':
        return this.deps.copilotAdapters;
      case 'claude':
        return this.deps.claudeAdapters;
      case 'antigravity':
        if (!this.deps.antigravityAdapters) throw new Error('Gemini (Antigravity) is unavailable');
        return this.deps.antigravityAdapters;
      default:
        throw new Error(`Unsupported provider: ${String(provider)}`);
    }
  }

  show(section?: ManagementSection): void {
    if (this.panel) {
      this.panel.reveal();
      if (section) this.post({ type: 'showSection', section });
      return;
    }
    const panel = vscode.window.createWebviewPanel(
      'orpheus.management',
      'Orpheus Management',
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        localResourceRoots: [vscode.Uri.joinPath(this.deps.extensionUri, 'media')],
      },
    );
    this.panel = panel;

    const cssUri = panel.webview
      .asWebviewUri(vscode.Uri.joinPath(this.deps.extensionUri, 'media', 'management.css'))
      .toString();
    const jsUri = panel.webview
      .asWebviewUri(vscode.Uri.joinPath(this.deps.extensionUri, 'media', 'management.js'))
      .toString();
    panel.webview.html = renderManagementHtml({
      cssUri,
      jsUri,
      cspSource: panel.webview.cspSource,
      initialSection: section,
    });

    panel.webview.onDidReceiveMessage((message: ManagementWebviewMessage) => {
      const handle = () => this.handleMessage(message);
      void (this.deps.lease ? this.deps.lease.run(handle) : handle()).catch((error: Error) =>
        this.postError(error.message),
      );
    });
    panel.onDidDispose(() => {
      this.panel = undefined;
    });
  }

  // Refresh after changes made outside this panel.
  async refresh(): Promise<void> {
    if (!this.panel) return;
    await this.postState();
  }

  private async handleMessage(message: ManagementWebviewMessage): Promise<void> {
    switch (message.type) {
      case 'grantDelegation': {
        if (!vscode.workspace.isTrusted || !this.deps.authorization)
          throw new Error('Delegation authorization requires a trusted workspace');
        const context = await this.deps.getDelegationContext();
        if (
          message.sessionId !== context.sessionId ||
          typeof message.fromAgentId !== 'string' ||
          !Array.isArray(message.toAgentIds) ||
          message.toAgentIds.some((id) => typeof id !== 'string') ||
          !message.toAgentIds.length ||
          !['session', 'workspace'].includes(message.scope) ||
          typeof message.bidirectional !== 'boolean'
        )
          throw new Error('Authorization scope changed or is invalid');
        const source = await this.deps.agents.get(message.fromAgentId);
        const targets = await Promise.all(
          [...new Set(message.toAgentIds)].map((id) => this.deps.agents.get(id)),
        );
        if (!source || targets.some((t) => !t || t.id === source.id))
          throw new Error('Select distinct configured teammates');
        const names = await Promise.all(
          [source, ...targets].map(async (agent) => {
            const account = await this.deps.accounts.get(agent!.accountId);
            return `@${agent!.alias} (${account?.label ?? agent!.accountId}, ${agent!.provider}, account ID ${agent!.accountId})`;
          }),
        );
        const detail = `Direction: ${names[0]} ${message.bidirectional ? '↔' : '→'} ${names.slice(1).join(', ')}. Scope: ${message.scope === 'session' ? 'this conversation' : 'future conversations in this workspace'}. Future task-relevant content may be shared across these accounts without repeated delegation prompts. Tool permissions and security ceilings still apply. Workspace: ${context.workspaceLabel ?? 'General conversation'}.`;
        const reviewToken = await this.deps.authorization.review(
          message.sessionId,
          source.id,
          message.toAgentIds,
          message.scope,
          message.bidirectional,
        );
        const configuration = JSON.stringify([source, ...targets]);
        if (
          (await vscode.window.showWarningMessage(
            'Authorize directed teammate collaboration?',
            { modal: true, detail },
            'Authorize',
          )) !== 'Authorize'
        )
          return;
        const latest = await Promise.all(
          [source, ...targets].map((a) => this.deps.agents.get(a!.id)),
        );
        if (
          !vscode.workspace.isTrusted ||
          (await this.deps.getDelegationContext()).sessionId !== message.sessionId ||
          JSON.stringify(latest) !== configuration
        )
          throw new Error('Authorization configuration changed during confirmation');
        await this.deps.authorization.grant(
          message.sessionId,
          source.id,
          message.toAgentIds,
          message.scope,
          message.bidirectional,
          reviewToken,
        );
        await this.afterChange();
        return;
      }
      case 'revokeDelegation': {
        if (!vscode.workspace.isTrusted || !this.deps.authorization)
          throw new Error('Authorization management requires workspace trust');
        if (
          (await vscode.window.showWarningMessage(
            'Revoke authorization and stop dependent delegated tasks?',
            { modal: true },
            'Revoke',
          )) !== 'Revoke'
        )
          return;
        await this.deps.authorization.revoke(message.id);
        await this.afterChange();
        return;
      }
      case 'revokeRepositoryGrant': {
        if (!vscode.workspace.isTrusted || !this.deps.repositoryGrants)
          throw new Error('Workspace trust required');
        await this.deps.repositoryGrants.remove((g) => g.id === message.id);
        await this.afterChange();
        return;
      }
      case 'revokeClaudeFileGrant': {
        if (!vscode.workspace.isTrusted || !this.deps.fileGrants)
          throw new Error('Authorization management requires workspace trust');
        await this.deps.fileGrants.revoke(message.id);
        await this.afterChange();
        return;
      }
      case 'revokeNativeExecutionGrant': {
        if (!vscode.workspace.isTrusted || !this.deps.nativeExecutionAuthorization)
          throw new Error('Authorization management requires workspace trust');
        if (
          (await vscode.window.showWarningMessage(
            'Revoke this workspace’s native execution authorization? The next turn will ask again.',
            { modal: true },
            'Revoke',
          )) !== 'Revoke'
        )
          return;
        await this.deps.nativeExecutionAuthorization.revoke(message.id);
        await this.afterChange();
        return;
      }
      case 'ready':
        await this.postState();
        return;
      case 'refreshQuota': {
        const accounts = await this.deps.accounts.list();
        const pending = Promise.all(
          accounts
            .filter((account) => !message.accountId || account.id === message.accountId)
            .map((account) => this.registryFor(account.provider).refreshQuota(account.id)),
        );
        await this.postState();
        await pending;
        await this.postState();
        return;
      }
      case 'createAgent':
        if (message.agent.provider === 'antigravity')
          assertAntigravityExecutionOptions(message.agent);
        await this.deps.agents.create({ ...message.agent, id: randomUUID() } as Agent);
        this.post({ type: 'agentSaved' });
        await this.afterChange();
        return;
      case 'updateAgent': {
        if (message.agent.provider === 'antigravity')
          assertAntigravityExecutionOptions(message.agent);
        const previous = await this.deps.agents.get(message.agent.id);
        await this.deps.agents.update(message.agent as Agent);
        if (previous && previous.accountId !== message.agent.accountId)
          await this.deps.clearAgentThreadRefs(message.agent.id);
        this.post({ type: 'agentSaved' });
        await this.afterChange();
        return;
      }
      case 'duplicateAgent':
        await this.duplicateAgent(message.id);
        await this.afterChange();
        return;
      case 'deleteAgent': {
        const agent = await this.deps.agents.get(message.id);
        if (!agent) return;
        const choice = await vscode.window.showWarningMessage(
          `Delete agent @${agent.alias}? This cannot be undone.`,
          { modal: true },
          'Delete',
        );
        if (choice !== 'Delete') return;
        await this.deps.agents.remove(message.id);
        await this.afterChange();
        return;
      }
      case 'configureAntigravityExecutable':
        await this.deps.configureAntigravityExecutable?.();
        await this.afterChange();
        return;
      case 'createAccount': {
        const provider = await this.deps.chooseProvider();
        if (!provider) return;
        if (provider === 'antigravity') {
          if (!this.deps.antigravityAdapters)
            throw new Error('Gemini (Antigravity) is unavailable');
          await this.deps.antigravityAdapters.createAccount('Gemini (Antigravity)');
          await this.afterChange();
          return;
        }
        if (provider === 'copilot') {
          await this.deps.signInCopilot('GitHub Account');
          await this.afterChange();
          return;
        }
        if (provider === 'claude') {
          if (!this.deps.createClaudeAccount)
            throw new Error('Claude account management is unavailable in this extension host');
          await this.deps.createClaudeAccount('Claude account');
          await this.afterChange();
          return;
        }
        if (provider !== 'codex') throw new Error(`Unsupported provider: ${String(provider)}`);
        const deps = this.deps.buildSignInDeps();
        const method = deps.chooseAuthenticationMethod
          ? await deps.chooseAuthenticationMethod()
          : 'siwc';
        if (!method) return;
        await performSignIn(
          {
            ...deps,
            accounts: this.deps.accounts,
            credentials: this.deps.credentials,
            codexAdapters: this.deps.codexAdapters,
          },
          method === 'native' ? 'Native Codex Account' : 'ChatGPT Account',
          method,
        );
        await this.afterChange();
        return;
      }
      case 'renameAccount': {
        const account = await this.deps.accounts.get(message.id);
        if (!account) return;
        // Use native dialogs because VS Code webviews disable window.prompt().
        const label = await vscode.window.showInputBox({
          prompt: 'New display name',
          value: account.label,
          validateInput: (value) => (value.trim() ? undefined : 'Display name cannot be empty'),
        });
        if (label && label.trim()) await this.deps.accounts.rename(message.id, label.trim());
        await this.afterChange();
        return;
      }
      case 'reauthenticateAccount': {
        const account = await this.deps.accounts.get(message.id);
        if (!account) throw new Error('Unknown account');
        if (account.provider === 'antigravity') {
          if (!this.deps.reauthenticateAntigravity)
            throw new Error('Native Google authentication is unavailable');
          try {
            await this.deps.reauthenticateAntigravity(message.id);
          } finally {
            await this.deps.accounts.authenticationChanged(message.id);
            await this.afterChange();
          }
          return;
        }
        if (account.provider === 'claude') {
          if (!this.deps.reauthenticateClaude)
            throw new Error(
              'Native Claude authentication is not configured in this extension host',
            );
          try {
            await this.deps.reauthenticateClaude(message.id);
          } finally {
            await this.deps.accounts.authenticationChanged(message.id);
            await this.afterChange();
          }
          return;
        }
        if (account.provider !== 'codex')
          throw new Error('Reauthentication is unavailable for this provider');
        const release = await this.deps.authorization?.beginChange(
          { accountId: message.id },
          'Account reauthentication requested',
        );
        let migratedToNative = false;
        try {
          ({ migratedToNative } = await performReauthentication(
            {
              ...this.deps.buildSignInDeps(),
              accounts: this.deps.accounts,
              credentials: this.deps.credentials,
              codexAdapters: this.deps.codexAdapters,
              siwcAuthenticationEnabled: this.deps.codexSiwcAuthenticationEnabled,
            },
            message.id,
          ));
        } finally {
          release?.();
        }
        if (migratedToNative) {
          // Codex's own thread/conversation state lives under the app-server's CODEX_HOME,
          // which differs entirely between the SIWC and native homes for the same account —
          // a thread created before migration cannot be resumed afterward. Clear every
          // affected agent's stored thread reference so the next turn starts fresh instead
          // of attempting (and failing) to resume an unknown thread.
          for (const agent of await this.deps.agents.list())
            if (agent.accountId === message.id) await this.deps.clearAgentThreadRefs(agent.id);
          void vscode.window.showInformationMessage(
            `Migrated "${account.label}" to Native Codex. Its existing conversation threads could not carry over and will start fresh on the next message; the agent, account and prior chat history are unchanged.`,
          );
        }
        await this.deps.accounts.authenticationChanged(message.id);
        await this.afterChange();
        return;
      }
      case 'disconnectAccount': {
        const account = await this.deps.accounts.get(message.id);
        if (!account) return;
        const choice = await vscode.window.showWarningMessage(
          account.provider === 'antigravity'
            ? `Remove "${account.label}" from Orpheus? Native Google authentication will be retained. Its agents will need another account.`
            : account.provider === 'claude'
              ? `Remove "${account.label}" from Orpheus? Its agents will need another account. The native Claude authentication directory will be retained; this does not sign it out.`
              : `Remove "${account.label}" and its saved sign-in? Its agents will need another account.`,
          { modal: true },
          'Remove',
        );
        if (choice !== 'Remove') return;
        await this.deps.disconnectAccount(message.id);
        await this.afterChange();
        return;
      }
      case 'stopAccountProvider': {
        const account = await this.deps.accounts.get(message.id);
        if (!account) return;
        await this.registryFor(account.provider).shutdown(message.id);
        await this.afterChange();
        return;
      }
      case 'connectAccount': {
        const account = await this.deps.accounts.get(message.id);
        if (!account) return;
        if (account.provider === 'antigravity') {
          await this.deps.antigravityAdapters?.refreshAccount(message.id, true);
        } else if (account.provider === 'claude') {
          if (!this.deps.claudeAdapters.refreshAccount)
            throw new Error('Native Claude account checks are not configured');
          await this.deps.claudeAdapters.refreshAccount(message.id);
        } else await this.registryFor(account.provider).ensureConnected(message.id);
        await this.afterChange();
        return;
      }
      case 'logoutAccount': {
        const account = await this.deps.accounts.get(message.id);
        if (account?.provider === 'antigravity')
          throw new Error(
            'Remove the Gemini (Antigravity) account from Orpheus without signing out the shared native Google account.',
          );
        if (account?.provider === 'claude')
          throw new Error(
            'Claude accounts do not support this sign-out action; use Remove instead',
          );
        if (!account) return;
        this.registryFor(account.provider);
        if (account.provider !== 'codex' || account.authenticationMethod !== 'native') return;
        const choice = await vscode.window.showWarningMessage(
          `Sign out of "${account.label}"? The account and its agents will remain.`,
          { modal: true },
          'Sign out',
        );
        if (choice !== 'Sign out') return;
        const release = await this.deps.authorization?.beginChange(
          { accountId: message.id },
          'Account signed out',
        );
        try {
          await this.deps.codexAdapters.logoutNative(message.id);
          await this.deps.accounts.authenticationChanged(message.id);
        } finally {
          release?.();
        }
        this.modelsByAccount.delete(message.id);
        await this.afterChange();
        return;
      }
      case 'loadModels':
        await this.loadModels(message.accountId);
        return;
      case 'updateSetting': {
        const result = await this.deps.updateOrpheusSetting(message.key, message.value);
        if (result.error) {
          await this.postError(result.error);
          return;
        }
        await this.afterChange();
        return;
      }
      case 'previewDelegation': {
        const base = await this.buildState();
        if (base.delegationContext?.sessionId !== message.sessionId) {
          this.post({
            type: 'state',
            state: {
              ...base,
              delegationPreview: { error: 'The active conversation changed; reopen this tab.' },
              delegationPreviewToken: message.token,
            },
          });
          return;
        }
        const preview = await this.deps.previewDelegation(message.fromAlias, message.toAlias);
        const refreshed = await this.buildState();
        this.post({
          type: 'state',
          state: {
            ...refreshed,
            delegationPreview: preview,
            delegationPreviewToken: message.token,
          },
        });
        return;
      }
      case 'submitDelegation': {
        const base = await this.buildState();
        if (base.delegationContext?.sessionId !== message.sessionId) {
          this.post({
            type: 'state',
            state: {
              ...base,
              delegationSubmitResult: {
                ok: false,
                error: 'The active conversation changed; reopen this tab and try again.',
              },
            },
          });
          return;
        }
        const result = await this.deps.requestDelegation(
          message.fromAlias,
          message.toAlias,
          message.task,
        );
        try {
          await vscode.commands.executeCommand('orpheus.openChat');
        } catch {
          /* best-effort reveal only; delegation still proceeds in the background. */
        }
        const refreshed = await this.buildState();
        this.post({
          type: 'state',
          state: {
            ...refreshed,
            delegationSubmitResult: result.error
              ? { ok: false, error: result.error }
              : { ok: true },
          },
        });
        return;
      }
    }
  }

  private async duplicateAgent(id: string): Promise<void> {
    const source = await this.deps.agents.get(id);
    if (!source) return;
    if (source.provider === 'antigravity') assertAntigravityExecutionOptions(source);
    let alias = `${source.alias}-copy`;
    const existing = await this.deps.agents.list();
    while (existing.some((a) => a.alias === alias)) alias = `${alias}-2`;
    await this.deps.agents.create({ ...source, id: randomUUID(), alias });
  }

  private async loadModels(accountId: string): Promise<void> {
    try {
      const account = await this.deps.accounts.get(accountId);
      if (!account) throw new Error('Unknown account');
      if (account.provider === 'antigravity') {
        await this.deps.antigravityAdapters?.refreshAccount(accountId);
        this.modelsByAccount.set(
          accountId,
          this.deps.antigravityAdapters?.modelsFor(accountId) ?? [],
        );
        await this.postState();
        return;
      }
      const adapter = await this.registryFor(account.provider).ensureConnected(accountId);
      this.modelsByAccount.set(
        accountId,
        adapter.capabilities.listModels && adapter.listModels ? await adapter.listModels() : [],
      );
    } catch {
      this.modelsByAccount.set(accountId, []);
    }
    await this.postState();
  }

  private async afterChange(): Promise<void> {
    await this.postState();
    await this.deps.onChange();
  }

  private async buildState(): Promise<ManagementRenderState> {
    const [accounts, agents] = await Promise.all([
      this.deps.accounts.list(),
      this.deps.agents.list(),
    ]);
    const accountDetails = await Promise.all(
      accounts.map(async (account) => {
        const registry = this.registryFor(account.provider);
        const connected = registry.isConnected(account.id);
        const state = registry.quotaFor(account.id);
        const info = state.info
          ? {
              buckets: state.info.buckets,
              ordinaryUsageAllowed: state.info.ordinaryUsageAllowed,
              observedAt: state.info.observedAt,
            }
          : undefined;
        return {
          id: account.id,
          label: account.label,
          provider: account.provider,
          authenticationMethod:
            account.provider === 'codex' ? (account.authenticationMethod ?? 'siwc') : undefined,
          connected,
          claude:
            account.provider === 'claude'
              ? this.deps.claudeAdapters.statusFor?.(account.id)
              : undefined,
          antigravity:
            account.provider === 'antigravity'
              ? this.deps.antigravityAdapters?.statusFor(account.id)
              : undefined,
          agentCount: agents.filter((a) => a.accountId === account.id).length,
          quota: { ...state, info },
        };
      }),
    );
    const agentDetails: AgentDetail[] = agents.map((agent) => {
      const account = accounts.find((a) => a.id === agent.accountId);
      const status: AgentDetail['status'] = !account
        ? 'accountRemoved'
        : account.provider === 'antigravity' &&
            !this.deps.antigravityAdapters?.statusFor(account.id).inferenceReady
          ? 'executionBlocked'
          : account.provider === 'claude' &&
              !this.deps.claudeAdapters.statusFor?.(account.id).inferenceReady
            ? 'executionBlocked'
            : this.registryFor(agent.provider).isConnected(agent.accountId)
              ? 'active'
              : 'accountDisconnected';
      return {
        id: agent.id,
        alias: agent.alias,
        displayName: agent.displayName,
        role: agent.role,
        accountId: agent.accountId,
        provider: agent.provider,
        instructions: agent.instructions,
        model: agent.model,
        reasoningEffort: agent.reasoningEffort,
        speed: agent.speed,
        permissionMode: agent.permissionMode,
        approvalPolicy: agent.approvalPolicy,
        networkAccess: agent.networkAccess,
        executionTimeoutSeconds: agent.executionTimeoutSeconds,
        delegationAuthorization: agent.delegationAuthorization,
        status,
        blockingReason:
          account?.provider === 'antigravity'
            ? this.deps.antigravityAdapters?.statusFor(account.id).inferenceReason
            : account?.provider === 'claude'
              ? (this.deps.claudeAdapters.statusFor?.(account.id).inferenceReason ??
                CLAUDE_UNAVAILABLE_REASON)
              : undefined,
      };
    });
    const settingsValues = this.deps.readOrpheusSettings();
    const accountMechanisms = accounts.map((account) => {
      if (account.provider === 'antigravity')
        return {
          accountId: account.id,
          label: account.label,
          provider: account.provider,
          connected: this.deps.antigravityAdapters?.isConnected(account.id) ?? false,
          configuredMechanism: 'unavailable' as const,
          activeMechanism: 'notConnected' as const,
          mcpFailureReason:
            'Gemini (Antigravity) delegation is disabled until permission ceilings are verified.',
          reconnectRequired: false,
        };
      if (account.provider === 'claude')
        return {
          accountId: account.id,
          label: account.label,
          provider: account.provider,
          connected: this.deps.claudeAdapters.isConnected(account.id),
          configuredMechanism: this.deps.claudeAvailable?.()
            ? ('mcp' as const)
            : ('unavailable' as const),
          activeMechanism:
            this.deps.claudeAdapters.collaborationFor?.(account.id).active ??
            ('notConnected' as const),
          mcpFailureReason: this.deps.claudeAvailable?.() ? undefined : CLAUDE_UNAVAILABLE_REASON,
          reconnectRequired: false,
        };
      if (account.provider === 'copilot') {
        const status = this.deps.copilotAdapters.collaborationFor(account.id);
        return {
          accountId: account.id,
          label: account.label,
          provider: account.provider,
          connected: this.deps.copilotAdapters.isConnected(account.id),
          configuredMechanism: 'mcp' as const,
          activeMechanism: status.active,
          mcpFailureReason: status.error,
          reconnectRequired: false,
        };
      }
      if (account.provider !== 'codex')
        throw new Error(`Unsupported provider: ${String(account.provider)}`);
      const connected = this.deps.codexAdapters.isConnected(account.id);
      const mcpReady = this.deps.codexAdapters.mcpReadyFor(account.id);
      const activeMechanism: 'mcp' | 'dynamicTools' | 'notConnected' = !connected
        ? 'notConnected'
        : mcpReady
          ? 'mcp'
          : 'dynamicTools';
      const configuredMechanism: 'mcp' | 'dynamicTools' = settingsValues.mcpDelegationEnabled
        ? 'mcp'
        : 'dynamicTools';
      return {
        accountId: account.id,
        label: account.label,
        provider: account.provider,
        connected,
        configuredMechanism,
        activeMechanism,
        mcpFailureReason: this.deps.codexAdapters.mcpFailureReasonFor(account.id),
        reconnectRequired: connected && activeMechanism !== configuredMechanism,
      };
    });
    return {
      claudeAvailable: this.deps.claudeAvailable?.() === true,
      claudeAccountManagementAvailable: this.deps.claudeAccountManagementAvailable?.() === true,
      codexSiwcEnabled: this.deps.codexSiwcAuthenticationEnabled?.() ?? true,
      accounts: accountDetails,
      agents: agentDetails,
      modelsByAccount: {
        ...Object.fromEntries(this.modelsByAccount),
        ...Object.fromEntries(
          accounts
            .filter((account) => account.provider === 'antigravity')
            .map((account) => [
              account.id,
              this.deps.antigravityAdapters?.modelsFor(account.id) ?? [],
            ]),
        ),
      },
      delegationContext: await this.deps.getDelegationContext(),
      settingsValues,
      accountMechanisms,
      delegationGrants: await this.deps.authorization?.list(),
      repositoryGrants: await this.deps.repositoryGrants?.list(),
      fileGrants: await this.deps.fileGrants?.list().catch(() => []),
      nativeExecutionGrants: await this.deps.nativeExecutionAuthorization?.list(),
    };
  }

  private async postState(partial?: Partial<ManagementRenderState>): Promise<void> {
    const base = await this.buildState();
    this.post({ type: 'state', state: { ...base, ...partial } });
  }

  private async postError(message: string): Promise<void> {
    const base = await this.buildState();
    this.post({ type: 'state', state: { ...base, error: message } });
  }

  private post(message: ManagementHostMessage): void {
    void this.panel?.webview.postMessage(message);
  }
}
