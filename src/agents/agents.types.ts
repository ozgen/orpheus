import type { ProviderId } from '../accounts/accounts.types.ts';

/** Codex's documented AskForApproval enum, minus the `granular` object variant (not exposed yet). */
export type ApprovalPolicy = 'untrusted' | 'on-request' | 'never';

/** Codex's SandboxMode enum values Orpheus exposes today (danger-full-access not offered yet). */
export type PermissionMode = 'readOnly' | 'workspaceWrite';

/**
 * Orpheus's OWN delegation-authorization decision for this agent — distinct
 * from `approvalPolicy` (Codex's native sandbox/command-approval setting).
 * Never inferred from `approvalPolicy`: a Codex approval dialog answers "may
 * Codex run this command," not "may another Orpheus agent hand this agent a
 * task." Unset defaults to `'ask'`, never `'allow'` (fail-closed).
 */
export type DelegationAuthorization = 'allow' | 'ask' | 'deny';

export interface Agent {
  executionTimeoutSeconds?: number;
  id: string;
  alias: string;
  /** Human-facing label, independent of the unique alias used for @mentions. */
  displayName?: string;
  /** Free-text role/responsibility description — descriptive only, never a hardcoded behavior switch. */
  role?: string;
  accountId: string;
  provider: ProviderId;
  instructions?: string;
  model?: string;
  reasoningEffort?: string;
  /** Verified against the pinned Codex runtime's generated SandboxMode/SandboxPolicy types — see codexAdapter.ts. */
  permissionMode?: PermissionMode;
  approvalPolicy?: ApprovalPolicy;
  /** Independent of permissionMode — workspaceWrite never implies network access. */
  networkAccess?: boolean;
  /** Orpheus's own delegation authorization for this agent as a RECEIVER — see DelegationAuthorization. */
  delegationAuthorization?: DelegationAuthorization;
}
