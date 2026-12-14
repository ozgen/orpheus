import type {
  ApprovalPolicy,
  DelegationAuthorization,
  PermissionMode,
} from '../../agents/agents.types.ts';
import type { CodexModel } from '../../providers/codex/codexAdapter.ts';
import type { DelegationPreview } from '../../orchestration/orchestration.ts';

export type ManagementSection = 'agents' | 'accounts' | 'delegation';

export interface AgentDetail {
  executionTimeoutSeconds?: number;
  id: string;
  alias: string;
  displayName?: string;
  role?: string;
  accountId: string;
  provider: 'codex';
  instructions?: string;
  model?: string;
  reasoningEffort?: string;
  permissionMode?: PermissionMode;
  approvalPolicy?: ApprovalPolicy;
  networkAccess?: boolean;
  delegationAuthorization?: DelegationAuthorization;
}

export interface AccountDetail {
  id: string;
  label: string;
  provider: 'codex';
  connected: boolean;
  agentCount: number;
  quota?: { usedPercent: number; resetsAt: number };
}

export interface DelegationContext {
  sessionId: string;
  workspaceLabel?: string;
  defaultFromAlias?: string;
  busy: boolean;
}

export interface ManagementRenderState {
  accounts: AccountDetail[];
  agents: AgentDetail[];
  modelsByAccount: Record<string, CodexModel[]>;
  error?: string;
  delegationContext?: DelegationContext;
  delegationPreview?: DelegationPreview | { error: string };
}

export type ManagementHostMessage =
  | { type: 'state'; state: ManagementRenderState }
  | { type: 'agentSaved' }
  | { type: 'showSection'; section: ManagementSection };

export type ManagementWebviewMessage =
  | { type: 'ready' }
  | { type: 'createAgent'; agent: Omit<AgentDetail, 'id'> }
  | { type: 'updateAgent'; agent: AgentDetail }
  | { type: 'duplicateAgent'; id: string }
  | { type: 'deleteAgent'; id: string }
  | { type: 'createAccount' }
  | { type: 'renameAccount'; id: string }
  | { type: 'reauthenticateAccount'; id: string }
  | { type: 'disconnectAccount'; id: string }
  | { type: 'loadModels'; accountId: string }
  | { type: 'previewDelegation'; fromAlias: string; toAlias: string }
  | { type: 'submitDelegation'; fromAlias: string; toAlias: string; task: string };
