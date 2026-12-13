import type { Agent } from '../agents/agents.types.ts';

export type PermissionDecision = 'allow' | 'ask' | 'deny';

/**
 * Founded for exactly T042's need: re-evaluating a delegated action against
 * the RECEIVING agent's own permission baseline (security.md: judged by "the
 * receiving agent's configured permission mode, not the delegating agent's").
 *
 * Reads `toAgent.delegationAuthorization` — Orpheus's OWN delegation
 * decision, never Codex's native `approvalPolicy` (a provider sandbox/
 * command-approval setting, an unrelated concept; conflating the two was a
 * real bug in an earlier pass). Unset defaults to `'ask'`, never `'allow'` —
 * fail-closed: an unconfigured boundary always asks rather than silently
 * permitting.
 *
 * The global/workspace/account/session/provider/task layers from the
 * originally-specified 7-layer check have no corresponding configuration
 * surface anywhere in this codebase yet — implementing them now would mean
 * faking enforcement for settings that don't exist. They are intentionally
 * omitted rather than stubbed as always-allow-and-pretend-checked; the one
 * real, testable invariant below is the one this project will never violate:
 * delegation can only narrow permissions relative to the receiving agent's
 * own baseline, never escalate past it. An approval dialog (Codex-native or
 * this decision's own "ask") is never treated as having also checked
 * workspace trust, account authorization, or session boundaries — those are
 * separate, independently-enforced checks elsewhere.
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
