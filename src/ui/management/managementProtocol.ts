import type { FileGrant } from '../../providers/claude/claudeFileGrants.ts';
import type { AntigravityAccountStatus } from '../../providers/antigravity/antigravityAdapterRegistry.ts';
import type { DelegationGrant } from '../../permissions/delegationAuthorization.ts';
import type {
  ApprovalPolicy,
  DelegationAuthorization,
  PermissionMode,
} from '../../agents/agents.types.ts';
import type { DelegationPreview } from '../../orchestration/orchestration.ts';
import type { ModelInfo, QuotaState } from '../../providers/provider.contract.ts';
import type { CodexAuthenticationMethod } from '../../accounts/accounts.types.ts';
import type { ProviderId } from '../../accounts/accounts.types.ts';
import type { ClaudeAccountStatus } from '../../providers/claude/claudeAdapterRegistry.ts';
import type { NativeExecutionGrant } from '../../providers/claude/nativeExecutionAuthorization.ts';

export type ManagementSection = 'agents' | 'accounts' | 'delegation' | 'settings';

// Removed accounts require reassignment; disconnected accounts can reconnect lazily.
export type AgentStatus = 'active' | 'accountDisconnected' | 'accountRemoved' | 'executionBlocked';

export interface AgentDetail {
  executionTimeoutSeconds?: number;
  id: string;
  alias: string;
  displayName?: string;
  role?: string;
  accountId: string;
  provider: ProviderId;
  instructions?: string;
  model?: string;
  reasoningEffort?: string;
  speed?: 'standard' | 'fast';
  permissionMode?: PermissionMode;
  approvalPolicy?: ApprovalPolicy;
  networkAccess?: boolean;
  delegationAuthorization?: DelegationAuthorization;
  // Computed by the host; omitted from webview mutation messages.
  status?: AgentStatus;
  blockingReason?: string;
}

export interface AccountDetail {
  id: string;
  label: string;
  provider: ProviderId;
  connected: boolean;
  agentCount: number;
  authenticationMethod?: CodexAuthenticationMethod;
  claude?: ClaudeAccountStatus;
  antigravity?: AntigravityAccountStatus;
  quota?: Omit<QuotaState, 'info'> & { info?: Omit<NonNullable<QuotaState['info']>, 'raw'> };
}

export interface DelegationContext {
  sessionId: string;
  workspaceLabel?: string;
  defaultFromAlias?: string;
  busy: boolean;
}

export interface OrpheusSettingsValues {
  defaultPromptSubmitMode?: 'queue' | 'steer';
  delegationEnabled: boolean;
  mcpDelegationEnabled: boolean;
}

// Configured and active mechanisms may differ until the next account connection.
export interface AccountMechanismStatus {
  provider?: ProviderId;
  accountId: string;
  label: string;
  connected: boolean;
  configuredMechanism: 'mcp' | 'dynamicTools' | 'unavailable';
  activeMechanism: 'mcp' | 'dynamicTools' | 'notConnected' | 'mcpPending';
  mcpFailureReason?: string;
  reconnectRequired: boolean;
}

export interface ManagementRenderState {
  claudeAvailable?: boolean;
  claudeAccountManagementAvailable?: boolean;
  // When false, new Codex accounts offer only Native Codex, and any existing non-native
  // ("SIWC"/legacy) account is shown as requiring migration via its Reauthenticate action.
  codexSiwcEnabled?: boolean;
  accounts: AccountDetail[];
  agents: AgentDetail[];
  modelsByAccount: Record<string, ModelInfo[]>;
  error?: string;
  delegationContext?: DelegationContext;
  delegationPreview?: DelegationPreview | { error: string };
  // Echoed token lets the webview discard stale preview responses.
  delegationPreviewToken?: number;
  // Submission acknowledgement; results appear in chat.
  delegationSubmitResult?: { ok: boolean; error?: string };
  settingsValues?: OrpheusSettingsValues;
  accountMechanisms?: AccountMechanismStatus[];
  delegationGrants?: DelegationGrant[];
  repositoryGrants?: import('../../permissions/repositoryGrants.ts').RepositoryGrant[];
  fileGrants?: FileGrant[];
  nativeExecutionGrants?: NativeExecutionGrant[];
}

export type ManagementHostMessage =
  | { type: 'state'; state: ManagementRenderState }
  | { type: 'agentSaved' }
  | { type: 'showSection'; section: ManagementSection };

export type ManagementWebviewMessage =
  | { type: 'ready' }
  | {
      type: 'grantDelegation';
      sessionId: string;
      fromAgentId: string;
      toAgentIds: string[];
      scope: 'session' | 'workspace';
      bidirectional: boolean;
    }
  | { type: 'revokeDelegation'; id: string }
  | { type: 'revokeRepositoryGrant'; id: string }
  | { type: 'revokeClaudeFileGrant'; id: string }
  | { type: 'revokeNativeExecutionGrant'; id: string }
  | { type: 'refreshQuota'; accountId?: string }
  | { type: 'createAgent'; agent: Omit<AgentDetail, 'id'> }
  | { type: 'updateAgent'; agent: AgentDetail }
  | { type: 'duplicateAgent'; id: string }
  | { type: 'deleteAgent'; id: string }
  | { type: 'createAccount' }
  | { type: 'configureAntigravityExecutable' }
  | { type: 'renameAccount'; id: string }
  | { type: 'reauthenticateAccount'; id: string }
  | { type: 'disconnectAccount'; id: string }
  | { type: 'stopAccountProvider'; id: string }
  | { type: 'connectAccount'; id: string }
  | { type: 'logoutAccount'; id: string }
  | { type: 'loadModels'; accountId: string }
  | {
      type: 'previewDelegation';
      sessionId: string;
      fromAlias: string;
      toAlias: string;
      token: number;
    }
  | {
      type: 'submitDelegation';
      sessionId: string;
      fromAlias: string;
      toAlias: string;
      task: string;
    }
  | {
      type: 'updateSetting';
      key: keyof OrpheusSettingsValues;
      value: boolean | 'queue' | 'steer';
    };
