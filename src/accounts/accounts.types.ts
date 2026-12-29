export type ProviderId = 'codex' | 'copilot' | 'claude' | 'antigravity';
export const ANTIGRAVITY_SINGLE_ACCOUNT_REASON =
  'Orpheus initially supports one native Google account for Gemini (Antigravity). Use this account for multiple agents. Independent account credential isolation is not supported.';
export type CodexAuthenticationMethod = 'siwc' | 'native';

export interface NativeCodexIdentity {
  userId: string;
  accountId: string;
}

export interface Account {
  id: string;
  provider: ProviderId;
  label: string;
  // Opaque provider-specific credential reference.
  credentialHandle: unknown;
  authRevision?: string;
  authenticationMethod?: CodexAuthenticationMethod;
  nativeIdentity?: NativeCodexIdentity;
}
