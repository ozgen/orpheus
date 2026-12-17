export type ProviderId = 'codex' | 'copilot' | 'claude';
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
  authenticationMethod?: CodexAuthenticationMethod;
  nativeIdentity?: NativeCodexIdentity;
}
