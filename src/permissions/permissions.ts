import type { Agent } from '../agents/agents.types.ts';

export type PermissionDecision = 'allow' | 'ask' | 'deny';

/**
 * Founded for exactly T042's need: re-evaluating a delegated action against
 * the RECEIVING agent's own permission baseline (security.md: judged by "the
 * receiving agent's configured permission mode, not the delegating agent's").
 *
 * Reads `toAgent.delegationAuthorization`: Orpheus's OWN delegation
 * decision, never Codex's native `approvalPolicy` (a provider sandbox/
 * command-approval setting, an unrelated concept; conflating the two was a
 * real bug in an earlier pass). Unset defaults to `'ask'`, never `'allow'`:
 * fail-closed: an unconfigured boundary always asks rather than silently
 * permitting.
 *
 * This function implements layer 7 only (the receiving agent's own policy).
 * The other six layers (T042) are enforced elsewhere, not here, and not by
 * treating this function's result as if it already covered them:
 * - Global: `Orchestration.delegate`'s `delegationEnabled` hook check.
 * - Workspace: already structurally enforced by `runTurn`'s session-workspace
 *   resolution (`session.workspacePath`) and per-turn `hooks.prepare`
 *   workspace-trust check, which run for every task, delegated or not.
 * - Account/Session/Provider: `Orchestration.delegate`'s pre-decision checks
 *   (cross-account forces `ask`; a non-participating receiving agent is
 *   floored to `ask`; provider availability is checked before any decision).
 * - Task: `agentPermissions.narrowPermissions`, applied in `runTurn` via the
 *   delegation's `permissionCeiling`.
 * The one invariant this project never violates: delegation can only narrow
 * permissions relative to the receiving agent's own baseline, never escalate
 * past it. An approval dialog (Codex-native or this decision's own "ask") is
 * never treated as having also checked the other layers above.
 */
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
