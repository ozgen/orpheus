export type ProviderId = 'codex';

export interface Account {
  id: string;
  provider: ProviderId;
  label: string;
  // Opaque provider-specific credential reference.
  credentialHandle: unknown;
}
