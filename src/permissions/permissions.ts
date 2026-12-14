import type { Agent } from '../agents/agents.types.ts';

export type PermissionDecision = 'allow' | 'ask' | 'deny';

// Only the receiving agent's delegation policy is evaluated here; unset means ask.
// Orchestration enforces the remaining permission boundaries separately.
export function evaluateDelegatedAction(toAgent: Agent): PermissionDecision {
  switch (toAgent.delegationAuthorization) {
    case 'allow':
      return 'allow';
    case 'deny':
      return 'deny';
    case 'ask':
    case undefined:
      return 'ask';
    default:
      return 'deny';
  }
}
