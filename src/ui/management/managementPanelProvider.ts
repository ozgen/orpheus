import * as vscode from 'vscode';
import { randomUUID } from 'node:crypto';
import type { AccountStore } from '../../accounts/accounts.ts';
import type { AgentStore } from '../../agents/agents.ts';
import type { Agent } from '../../agents/agents.types.ts';
import type { CodexAdapterRegistry } from '../../providers/codex/codexAdapterRegistry.ts';
import type { CodexModel } from '../../providers/codex/codexAdapter.ts';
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

export interface ManagementPanelDeps {
  extensionUri: vscode.Uri;
  accounts: AccountStore;
  agents: AgentStore;
  codexAdapters: CodexAdapterRegistry;
  buildSignInDeps: () => Omit<SignInFlowDeps, 'accounts' | 'credentials' | 'codexAdapters'>;
  credentials: SignInFlowDeps['credentials'];
  disconnectAccount: (accountId: string) => Promise<void>;
  onChange: () => Promise<void>;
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
    value: boolean,
  ) => Promise<{ error?: string }>;
}

export class ManagementPanelProvider {
  private readonly deps: ManagementPanelDeps;
  private panel: vscode.WebviewPanel | undefined;
  private readonly modelsByAccount = new Map<string, CodexModel[]>();

  constructor(deps: ManagementPanelDeps) {
    this.deps = deps;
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
      void this.handleMessage(message).catch((error: Error) => this.postError(error.message));
    });
    panel.onDidDispose(() => {
      this.panel = undefined;
    });
  }

  // Refresh after changes made outside this panel.
  async refresh(): Promise<void> {
    await this.postState();
  }

  private async handleMessage(message: ManagementWebviewMessage): Promise<void> {
    switch (message.type) {
      case 'ready':
        await this.postState();
        return;
      case 'createAgent':
        await this.deps.agents.create({ ...message.agent, id: randomUUID() } as Agent);
        this.post({ type: 'agentSaved' });
        await this.afterChange();
        return;
      case 'updateAgent': {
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
      case 'createAccount':
        await performSignIn(
          {
            ...this.deps.buildSignInDeps(),
            accounts: this.deps.accounts,
            credentials: this.deps.credentials,
            codexAdapters: this.deps.codexAdapters,
          },
          'ChatGPT Account',
        );
        await this.afterChange();
        return;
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
      case 'reauthenticateAccount':
        await performReauthentication(
          {
            ...this.deps.buildSignInDeps(),
            accounts: this.deps.accounts,
            credentials: this.deps.credentials,
            codexAdapters: this.deps.codexAdapters,
          },
          message.id,
        );
        await this.afterChange();
        return;
      case 'disconnectAccount': {
        const account = await this.deps.accounts.get(message.id);
        if (!account) return;
        const choice = await vscode.window.showWarningMessage(
          `Disconnect "${account.label}"? Its agents will stop working until reconnected.`,
          { modal: true },
          'Disconnect',
        );
        if (choice !== 'Disconnect') return;
        await this.deps.disconnectAccount(message.id);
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
    let alias = `${source.alias}-copy`;
    const existing = await this.deps.agents.list();
    while (existing.some((a) => a.alias === alias)) alias = `${alias}-2`;
    await this.deps.agents.create({ ...source, id: randomUUID(), alias });
  }

  private async loadModels(accountId: string): Promise<void> {
    try {
      const adapter = await this.deps.codexAdapters.ensureConnected(accountId);
      this.modelsByAccount.set(accountId, await adapter.listModels());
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
        const connected = this.deps.codexAdapters.isConnected(account.id);
        let quota: { usedPercent: number; resetsAt: number } | undefined;
        let quotaUnavailable = false;
        if (connected) {
          try {
            const info = await this.deps.codexAdapters.resolve(account.id).readQuota?.();
            if (info) quota = { usedPercent: info.usedPercent, resetsAt: info.resetsAt };
            else quotaUnavailable = true;
          } catch (error) {
            quotaUnavailable = true;
            this.deps.log?.(
              `[quota] readQuota failed for account ${account.id}: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        }
        return {
          id: account.id,
          label: account.label,
          provider: 'codex' as const,
          connected,
          agentCount: agents.filter((a) => a.accountId === account.id).length,
          quota,
          quotaUnavailable,
        };
      }),
    );
    const agentDetails: AgentDetail[] = agents.map((agent) => {
      const account = accounts.find((a) => a.id === agent.accountId);
      const status: AgentDetail['status'] = !account
        ? 'accountRemoved'
        : this.deps.codexAdapters.isConnected(agent.accountId)
          ? 'active'
          : 'accountDisconnected';
      return {
        id: agent.id,
        alias: agent.alias,
        displayName: agent.displayName,
        role: agent.role,
        accountId: agent.accountId,
        provider: 'codex',
        instructions: agent.instructions,
        model: agent.model,
        reasoningEffort: agent.reasoningEffort,
        permissionMode: agent.permissionMode,
        approvalPolicy: agent.approvalPolicy,
        networkAccess: agent.networkAccess,
        executionTimeoutSeconds: agent.executionTimeoutSeconds,
        delegationAuthorization: agent.delegationAuthorization,
        status,
      };
    });
    const settingsValues = this.deps.readOrpheusSettings();
    const accountMechanisms = accounts.map((account) => {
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
        connected,
        configuredMechanism,
        activeMechanism,
        mcpFailureReason: this.deps.codexAdapters.mcpFailureReasonFor(account.id),
        reconnectRequired: connected && activeMechanism !== configuredMechanism,
      };
    });
    return {
      accounts: accountDetails,
      agents: agentDetails,
      modelsByAccount: Object.fromEntries(this.modelsByAccount),
      delegationContext: await this.deps.getDelegationContext(),
      settingsValues,
      accountMechanisms,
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
