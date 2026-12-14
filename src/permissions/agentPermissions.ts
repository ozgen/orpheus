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

/** Higher = asks for more, i.e. more restrictive. */
const APPROVAL_POLICY_RANK: Record<EffectivePermissions['approvalPolicy'], number> = {
  never: 0,
  'on-request': 1,
  untrusted: 2,
};

/**
 * Clamps two effective-permission tuples to the more restrictive setting on
 * EACH axis independently (sandbox mode, approval policy, network access),
 * never as one combined scalar ordering: `workspaceWrite`+`never` is far more
 * dangerous than `readOnly`+`never`, so the axes cannot be ranked as a single
 * score. Clamping every axis to its own more-restrictive value still cannot
 * produce a joint result riskier than either input: each resulting axis value
 * already appeared on that axis in at least one of the two inputs. Used to
 * enforce T042's Task layer: a delegated task's effective permission can
 * never exceed either the delegating task's ceiling or the receiving agent's
 * own configuration.
 */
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
