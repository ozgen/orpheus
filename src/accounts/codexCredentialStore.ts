import { randomUUID } from 'node:crypto';
import type { SecretStore } from './secretStore.types.ts';
import type { CodexTokens } from '../providers/codex/codexAuth.ts';

/**
 * Codex OAuth tokens live only in secret storage, never in the plain-JSON
 * `storage` module that `accounts.ts` uses for non-secret account metadata.
 */
export class CodexCredentialStore {
  private readonly secrets: SecretStore;

  constructor(secrets: SecretStore) {
    this.secrets = secrets;
  }

  private hostId: Promise<string> | undefined;

  getHostId(): Promise<string> {
    this.hostId ??= (async () => {
      const existing = await this.secrets.get('orpheus.codex.hostId');
      if (existing) return existing;
      const id = `urn:uuid:${randomUUID()}`;
      await this.secrets.store('orpheus.codex.hostId', id);
      return id;
    })();
    return this.hostId;
  }

  private keyFor(accountId: string): string {
    return `orpheus.codex.tokens.${accountId}`;
  }

  async save(accountId: string, tokens: CodexTokens): Promise<void> {
    await this.secrets.store(this.keyFor(accountId), JSON.stringify(tokens));
  }

  async load(accountId: string): Promise<CodexTokens | undefined> {
    const raw = await this.secrets.get(this.keyFor(accountId));
    return raw ? (JSON.parse(raw) as CodexTokens) : undefined;
  }

  async delete(accountId: string): Promise<void> {
    await this.secrets.delete(this.keyFor(accountId));
  }
}
