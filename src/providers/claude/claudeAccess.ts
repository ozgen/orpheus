export const CLAUDE_UNAVAILABLE_REASON =
  'Claude integration is available only in the extension development host';

// Published basis (not an Orpheus-specific approval): Anthropic's hosting provision permits
// an end user signing in to the unmodified Claude Code binary with their own subscription
// when hosted as agent infrastructure — see docs/claude-native-f5.md's authorization boundary
// for the conditions Orpheus satisfies by construction. Never set to a placeholder.
const authorizationBasis = 'https://code.claude.com/docs/en/legal-and-compliance';

export function claudeDevelopmentAvailable(development: boolean): boolean {
  return development && !!authorizationBasis;
}

export function assertClaudeDevelopmentAccess(development: boolean): void {
  if (!authorizationBasis)
    throw new Error('Claude inference authorization has not been established');
  assertClaudeAccountAccess(development);
}

export function assertClaudeAccountAccess(development: boolean): void {
  if (!development) throw new Error(CLAUDE_UNAVAILABLE_REASON);
}
