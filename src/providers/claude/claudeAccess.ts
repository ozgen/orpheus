export const CLAUDE_UNAVAILABLE_REASON =
  'Claude inference is unavailable pending authorization review and subscription-billing verification';

// Set only to a specific recorded reference once both items in docs/claude-native-f5.md's
// "Native completion criteria" are satisfied — never a placeholder or inferred from silence.
const authorizationReference: string | undefined = undefined;

export function claudeDevelopmentAvailable(development: boolean): boolean {
  return development && !!authorizationReference;
}

export function assertClaudeDevelopmentAccess(development: boolean): void {
  if (!authorizationReference) throw new Error(CLAUDE_UNAVAILABLE_REASON);
  assertClaudeAccountAccess(development);
}

export function assertClaudeAccountAccess(development: boolean): void {
  if (!development)
    throw new Error('Claude integration is available only in the extension development host');
}
