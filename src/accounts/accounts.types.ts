export type ProviderId = 'codex';

export interface Account {
  id: string;
  provider: ProviderId;
  label: string;
  /** Opaque, provider-specific credential reference (e.g. a config-dir path or token handle). */
  credentialHandle: unknown;
}
