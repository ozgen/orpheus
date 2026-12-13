import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { refreshTokens } from './codexAuth.ts';
import { CodexAdapter } from './codexAdapter.ts';
import type { CodexAccountHandle } from './codexAdapter.ts';
import type { CodexCredentialStore } from '../../accounts/codexCredentialStore.ts';
import type { ProviderAdapter } from '../provider.contract.ts';

export type CodexAdapterFactory = (accountId: string) => CodexAdapter;

const defaultFactory: CodexAdapterFactory = () => new CodexAdapter();

/**
 * Caches one connected CodexAdapter (one spawned app-server process) per
 * account, so independent accounts get independent processes/threads while
 * repeated calls for the same account reuse the existing connection.
 * `Orchestration`'s AdapterResolver is synchronous, so callers must await
 * `ensureConnected` before anything that reaches `Orchestration`.
 */
export class CodexAdapterRegistry {
  private readonly credentials: CodexCredentialStore;
  private readonly makeAdapter: CodexAdapterFactory;
  private readonly runtimeRoot?: string;
  private readonly expiries = new Map<string, number>();
  private readonly generations = new Map<string, number>();
  private readonly live = new Map<string, CodexAdapter>();
  private readonly connecting = new Map<string, Promise<CodexAdapter>>();

  constructor(
    credentials: CodexCredentialStore,
    makeAdapter: CodexAdapterFactory = defaultFactory,
    runtimeRoot?: string,
  ) {
    this.runtimeRoot = runtimeRoot;
    this.credentials = credentials;
    this.makeAdapter = makeAdapter;
  }

  async ensureConnected(accountId: string): Promise<CodexAdapter> {
    const cached = this.live.get(accountId);
    if (
      cached &&
      (!this.runtimeRoot || cached.isConnected) &&
      (!this.runtimeRoot || (this.expiries.get(accountId) ?? 0) > Date.now())
    )
      return cached;
    if (cached) this.disconnect(accountId);

    const inFlight = this.connecting.get(accountId);
    if (inFlight) return inFlight;

    const promise = (async () => {
      const generation = this.generations.get(accountId) ?? 0;
      let tokens = await this.credentials.load(accountId);
      if (!tokens) throw new Error(`No stored Codex credentials for account ${accountId}`);
      // Legacy token records must be reauthorized before inference.
      if (
        this.runtimeRoot &&
        (!tokens.subject || !tokens.scopes?.includes('chatgpt.tokens.use.direct'))
      ) {
        throw new Error(
          'Sign in with ChatGPT again to validate account identity and plan permission',
        );
      }
      if (this.runtimeRoot && tokens.expiresAt <= Date.now()) {
        const renewed = await refreshTokens(tokens.clientId, tokens.refreshToken);
        tokens = { ...tokens, ...renewed };
        await this.credentials.save(accountId, tokens);
      }
      const codexHome = this.runtimeRoot ? join(this.runtimeRoot, accountId) : undefined;
      if (codexHome) await mkdir(codexHome, { recursive: true, mode: 0o700 });
      const adapter = this.makeAdapter(accountId);
      const handle: CodexAccountHandle = { accessToken: tokens.accessToken, codexHome };
      try {
        await adapter.connect(handle);
        if ((this.generations.get(accountId) ?? 0) !== generation)
          throw new Error('Account disconnected while connecting');
      } catch (error) {
        adapter.dispose();
        throw error;
      }
      this.expiries.set(accountId, tokens.expiresAt);
      this.live.set(accountId, adapter);
      return adapter;
    })();

    this.connecting.set(accountId, promise);
    try {
      return await promise;
    } finally {
      this.connecting.delete(accountId);
    }
  }

  isConnected(accountId: string): boolean {
    return this.live.get(accountId)?.isConnected === true;
  }

  /** Synchronous lookup matching Orchestration's AdapterResolver signature. */
  resolve(accountId: string): ProviderAdapter {
    const adapter = this.live.get(accountId);
    if (!adapter) {
      throw new Error(`Account ${accountId} is not connected — call ensureConnected() first`);
    }
    return adapter;
  }

  disconnect(accountId: string): void {
    this.generations.set(accountId, (this.generations.get(accountId) ?? 0) + 1);
    this.live.get(accountId)?.dispose();
    this.live.delete(accountId);
    this.expiries.delete(accountId);
  }

  disposeAll(): void {
    for (const id of new Set([...this.connecting.keys(), ...this.live.keys()])) this.disconnect(id);
    this.live.clear();
  }
}
