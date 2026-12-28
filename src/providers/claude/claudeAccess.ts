export const CLAUDE_UNAVAILABLE_REASON = 'Claude requires a trusted installed or development host';

// Published basis (not an Orpheus-specific approval): Anthropic's hosting provision permits
// an end user signing in to the unmodified Claude Code binary with their own subscription
// when hosted as agent infrastructure — see FR-008's authorization boundary
// for the conditions Orpheus satisfies by construction. Never set to a placeholder.
const authorizationBasis = 'https://code.claude.com/docs/en/legal-and-compliance';

export function claudeExecutionAvailable(hostEnabled: boolean): boolean {
  return hostEnabled && !!authorizationBasis;
}

export function assertClaudeExecutionAccess(hostEnabled: boolean): void {
  if (!authorizationBasis)
    throw new Error('Claude inference authorization has not been established');
  assertClaudeAccountAccess(hostEnabled);
}

export function assertClaudeAccountAccess(hostEnabled: boolean): void {
  if (!hostEnabled) throw new Error(CLAUDE_UNAVAILABLE_REASON);
}
