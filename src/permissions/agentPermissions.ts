import type { Agent } from '../agents/agents.types.ts';
import type { PromptOptions } from '../providers/provider.contract.ts';

export interface AgentPermissionOverride {
  permissionMode?: PromptOptions['permissionMode'];
  approvalPolicy?: PromptOptions['approvalPolicy'];
}

export interface EffectivePermissions {
  permissionMode: NonNullable<PromptOptions['permissionMode']>;
  approvalPolicy: NonNullable<PromptOptions['approvalPolicy']>;
  networkAccess: boolean;
}

const PERMISSION_MODE_RANK: Record<EffectivePermissions['permissionMode'], number> = {
  readOnly: 0,
  workspaceWrite: 1,
  dangerFullAccess: 2,
};

// Higher ranks require more approval.
const APPROVAL_POLICY_RANK: Record<EffectivePermissions['approvalPolicy'], number> = {
  never: 0,
  'on-request': 1,
  untrusted: 2,
};

// Clamp each axis independently so delegation cannot exceed either permission tuple.
export function narrowPermissions(
  a: EffectivePermissions,
  b: EffectivePermissions,
): EffectivePermissions {
  return {
    permissionMode:
      PERMISSION_MODE_RANK[a.permissionMode] <= PERMISSION_MODE_RANK[b.permissionMode]
        ? a.permissionMode
        : b.permissionMode,
    approvalPolicy:
      APPROVAL_POLICY_RANK[a.approvalPolicy] >= APPROVAL_POLICY_RANK[b.approvalPolicy]
        ? a.approvalPolicy
        : b.approvalPolicy,
    networkAccess: a.networkAccess && b.networkAccess,
  };
}

export function effectiveAgentPermissions(
  agent: Agent,
  override?: AgentPermissionOverride,
  workspaceFree = false,
) {
  if (workspaceFree)
    return {
      permissionMode: 'readOnly' as const,
      approvalPolicy: 'never' as const,
      networkAccess: false,
    };
  if (agent.provider === 'claude') {
    return {
      permissionMode: override?.permissionMode ?? agent.permissionMode ?? 'dangerFullAccess',
      approvalPolicy: override?.approvalPolicy ?? agent.approvalPolicy ?? 'never',
      networkAccess: agent.networkAccess ?? true,
    };
  }
  const permissionMode = override?.permissionMode ?? agent.permissionMode ?? 'readOnly';
  const approvalPolicy = override?.approvalPolicy ?? agent.approvalPolicy ?? 'on-request';
  if (
    !['readOnly', 'workspaceWrite', 'dangerFullAccess'].includes(permissionMode) ||
    !['untrusted', 'on-request', 'never'].includes(approvalPolicy)
  )
    throw new Error('Unsupported Codex permission settings');
  return {
    permissionMode,
    approvalPolicy,
    networkAccess: permissionMode === 'dangerFullAccess' || (agent.networkAccess ?? false),
  };
}
