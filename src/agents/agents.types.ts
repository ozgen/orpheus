import type { ProviderId } from '../accounts/accounts.types.ts';

// Codex AskForApproval subset; the granular object variant is not exposed.
export type ApprovalPolicy = 'untrusted' | 'on-request' | 'never';

// Exposed subset of Codex SandboxMode.
export type PermissionMode = 'readOnly' | 'workspaceWrite';

// Delegation authorization is independent of native command approval.
// An unset receiving-agent policy requires approval.
export type DelegationAuthorization = 'allow' | 'ask' | 'deny';

export interface Agent {
  executionTimeoutSeconds?: number;
  id: string;
  alias: string;
  /** Human-facing label, independent of the unique alias used for @mentions. */
  displayName?: string;
  // Descriptive only; does not control behavior.
  role?: string;
  accountId: string;
  provider: ProviderId;
  instructions?: string;
  model?: string;
  reasoningEffort?: string;
  // Codex-only; unset defaults to Standard.
  speed?: 'standard' | 'fast';
  permissionMode?: PermissionMode;
  approvalPolicy?: ApprovalPolicy;
  /** Independent of permissionMode: workspaceWrite never implies network access. */
  networkAccess?: boolean;
  // Applies when this agent receives a delegated task.
  delegationAuthorization?: DelegationAuthorization;
}
