import type {
  ApprovalPolicy,
  DelegationAuthorization,
  PermissionMode,
} from '../../agents/agents.types.ts';
import type { CodexModel } from '../../providers/codex/codexAdapter.ts';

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

export interface ManagementRenderState {
  accounts: AccountDetail[];
  agents: AgentDetail[];
  modelsByAccount: Record<string, CodexModel[]>;
  error?: string;
}

export type ManagementHostMessage =
  { type: 'state'; state: ManagementRenderState } | { type: 'agentSaved' };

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
  | { type: 'loadModels'; accountId: string };
