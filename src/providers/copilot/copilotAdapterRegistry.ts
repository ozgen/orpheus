import { chmod, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { CopilotAdapter } from './copilotAdapter.ts';
import type { CopilotAccountHandle } from './copilotAdapter.ts';
import { performCopilotDeviceLogin } from './copilotAuth.ts';
import { hasQuotaData } from '../provider.contract.ts';
import type { ProviderAdapter, QuotaState } from '../provider.contract.ts';

export type CopilotAdapterFactory = (accountId: string) => CopilotAdapter;

const defaultFactory: CopilotAdapterFactory = () => new CopilotAdapter();

// One isolated runtime home + one subprocess per account; never the SDK's own
// account.setActive multiplexing (that primitive's concurrent-access semantics are
// documented as undefined, and Orpheus owns isolation itself instead of relying on it).
export class CopilotAdapterRegistry {
  private readonly runtimeRoot: string;
  private readonly makeAdapter: CopilotAdapterFactory;
  private readonly log: (message: string) => void;
  private readonly live = new Map<string, CopilotAdapter>();
  private readonly connecting = new Map<string, Promise<CopilotAdapter>>();
  private readonly quotas = new Map<string, QuotaState>();
  private readonly quotaReads = new Map<string, Promise<void>>();
  private readonly onQuotaChange: () => void;

  private readonly resolveRuntime?: () => Promise<string>;

  constructor(
    runtimeRoot: string,
    makeAdapter: CopilotAdapterFactory = defaultFactory,
    log: (message: string) => void = () => {},
    onQuotaChange: () => void = () => {},
    resolveRuntime?: () => Promise<string>,
  ) {
    this.resolveRuntime = resolveRuntime;
    this.runtimeRoot = runtimeRoot;
    this.makeAdapter = makeAdapter;
    this.log = log;
    this.onQuotaChange = onQuotaChange;
  }

  private homeFor(accountId: string): string {
    return join(this.runtimeRoot, accountId);
  }

  async ensureConnected(accountId: string): Promise<CopilotAdapter> {
    const cached = this.live.get(accountId);
    if (cached?.isConnected) return cached;
    if (cached) this.disconnect(accountId);

    const inFlight = this.connecting.get(accountId);
    if (inFlight) return inFlight;

    const promise = (async () => {
      const adapter = this.makeAdapter(accountId);
      const handle: CopilotAccountHandle = { copilotHome: this.homeFor(accountId) };
      try {
        await adapter.connect(handle);
      } catch (error) {
        adapter.dispose();
        throw error;
      }
      this.live.set(accountId, adapter);
      void this.refreshQuota(accountId);
      return adapter;
    })();

    this.connecting.set(accountId, promise);
    try {
      return await promise;
    } finally {
      if (this.connecting.get(accountId) === promise) this.connecting.delete(accountId);
    }
  }

  isConnected(accountId: string): boolean {
    return this.live.get(accountId)?.isConnected === true;
  }

  resolve(accountId: string): ProviderAdapter {
    const adapter = this.live.get(accountId);
    if (!adapter)
      throw new Error(`Account ${accountId} is not connected — call ensureConnected() first`);
    return adapter;
  }

  // Fresh account only: this account's home must not already exist. Deletes it on
  // any failure (wrong/incomplete sign-in) rather than leaving a partial credential.
  async signIn(
    accountId: string,
    onDeviceCode: (url: string, code: string) => void,
    signal?: AbortSignal,
  ): Promise<{ username: string }> {
    const home = this.homeFor(accountId);
    await mkdir(home, { recursive: true, mode: 0o700 });
    await chmod(home, 0o700);
    try {
      return await performCopilotDeviceLogin(
        home,
        onDeviceCode,
        signal,
        await this.resolveRuntime?.(),
      );
    } catch (error) {
      await rm(home, { recursive: true, force: true });
      throw error;
    }
  }

  collaborationFor(accountId: string): {
    active: 'mcp' | 'mcpPending' | 'notConnected';
    error?: string;
  } {
    const adapter = this.live.get(accountId);
    if (!adapter?.isConnected) return { active: 'notConnected' };
    return adapter.collaborationStatus();
  }

  quotaFor(accountId: string): QuotaState {
    const cached = this.quotas.get(accountId);
    if (!cached || !hasQuotaData(cached.info))
      return { refreshing: false, ...cached, status: 'unavailable' };
    const stale = !this.isConnected(accountId) || !!cached.error;
    return { ...cached, status: stale ? 'stale' : 'available' };
  }

  async refreshQuota(accountId: string): Promise<void> {
    const inFlight = this.quotaReads.get(accountId);
    if (inFlight) return inFlight;
    const adapter = this.live.get(accountId);
    if (!adapter?.isConnected || !adapter.capabilities.readQuota || !adapter.readQuota) return;
    this.quotas.set(accountId, { ...this.quotaFor(accountId), refreshing: true });
    const pending = (async () => {
      try {
        const info = await adapter.readQuota();
        if (this.live.get(accountId) !== adapter) return;
        this.quotas.set(accountId, { status: 'unavailable', info, refreshing: false });
      } catch (error) {
        if (this.live.get(accountId) !== adapter) return;
        this.quotas.set(accountId, {
          ...this.quotaFor(accountId),
          refreshing: false,
          error: error instanceof Error ? error.message : String(error),
        });
      } finally {
        this.onQuotaChange();
      }
    })();
    this.quotaReads.set(accountId, pending);
    try {
      await pending;
    } finally {
      if (this.quotaReads.get(accountId) === pending) this.quotaReads.delete(accountId);
    }
  }

  disconnect(accountId: string): void {
    this.quotaReads.delete(accountId);
    this.connecting.delete(accountId);
    this.live.get(accountId)?.dispose();
    this.live.delete(accountId);
    const quota = this.quotas.get(accountId);
    if (quota)
      this.quotas.set(accountId, {
        ...quota,
        refreshing: false,
        error: quota.error ?? 'Provider disconnected',
      });
    this.onQuotaChange();
  }

  async shutdown(accountId: string): Promise<void> {
    await this.connecting.get(accountId)?.catch(() => {});
    const adapter = this.live.get(accountId);
    this.live.delete(accountId);
    try {
      await adapter?.shutdown();
    } finally {
      this.disconnect(accountId);
    }
  }

  disposeAll(): void {
    for (const id of new Set([...this.connecting.keys(), ...this.live.keys()])) this.disconnect(id);
    this.live.clear();
  }

  async removeAccount(accountId: string): Promise<void> {
    await this.shutdown(accountId);
    await rm(this.homeFor(accountId), { recursive: true, force: true });
  }
}
