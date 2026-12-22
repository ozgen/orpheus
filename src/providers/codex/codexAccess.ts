import type { CodexAuthenticationMethod } from '../../accounts/accounts.types.ts';

// Temporarily disabled: Native Codex is the only authentication method offered to new accounts.
// The SIWC implementation itself (codexAuth.ts) is untouched and can be reactivated by flipping
// this flag back — see DEVELOPMENT.md's dated entry for the rationale. This is a product
// decision, not a provider-imposed restriction, so it is applied only at the composition root
// (extension.ts) and threaded through as an injectable dependency everywhere else, never
// imported directly by signInFlow.ts/codexAdapterRegistry.ts, to keep the existing SIWC code
// paths independently testable.
export const SIWC_AUTHENTICATION_ENABLED = false;

export const SIWC_DISABLED_REASON =
  'Sign in with ChatGPT (SIWC) is temporarily disabled for new connections. Reauthenticate this account to migrate it to Native Codex.';

// Skips the authentication-method picker entirely when Native Codex is the only supported
// method, rather than showing a dialog with a single real choice.
export async function chooseCodexAuthenticationMethod(
  showPicker: () => Promise<CodexAuthenticationMethod | undefined>,
  siwcEnabled: boolean = SIWC_AUTHENTICATION_ENABLED,
): Promise<CodexAuthenticationMethod | undefined> {
  if (!siwcEnabled) return 'native';
  return showPicker();
}
