import { chmod, lstat, mkdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { basename, join } from 'node:path';
import type { AccountStore } from '../../accounts/accounts.ts';
import type { NativeCodexIdentity } from '../../accounts/accounts.types.ts';
import type { CodexTokens } from './codexAuth.ts';
import { refreshTokens } from './codexAuth.ts';
import { CodexAdapter } from './codexAdapter.ts';
import type { CodexAccountHandle } from './codexAdapter.ts';
import type { CodexCredentialStore } from '../../accounts/codexCredentialStore.ts';
import { SIWC_DISABLED_REASON } from './codexAccess.ts';
import { hasQuotaData } from '../provider.contract.ts';
import type { ProviderAdapter, QuotaState, ContextUsage } from '../provider.contract.ts';
import type { McpServerHost } from '../mcp/mcpServerHost.ts';

export type CodexAdapterFactory = (accountId: string) => CodexAdapter;

const defaultFactory: CodexAdapterFactory = () => new CodexAdapter();

export type McpServerHostFactory = (accountId: string, codexHome: string) => McpServerHost;

// One process per account; await ensureConnected before synchronous resolution.
export class CodexAdapterRegistry {
  private readonly credentials: CodexCredentialStore;
  private readonly makeAdapter: CodexAdapterFactory;
  private readonly runtimeRoot?: string;
  private readonly makeMcpServerHost?: McpServerHostFactory;
  private readonly mcpDelegationEnabled: () => boolean;
  private readonly bridgeScriptPath?: string;
  private readonly expiries = new Map<string, number>();
  private readonly generations = new Map<string, number>();
  private readonly live = new Map<string, CodexAdapter>();
  private readonly connecting = new Map<string, Promise<CodexAdapter>>();
  private readonly mcpHosts = new Map<string, McpServerHost>();
  private readonly mcpStops = new Map<string, Promise<void>>();
  private readonly quotas = new Map<string, QuotaState>();
  private readonly quotaReads = new Map<string, Promise<void>>();
  private readonly quotaSubscriptions = new Map<string, () => void>();
  private readonly contextUsageSubscriptions = new Map<string, () => void>();
  private readonly onQuotaChange: () => void;
  private readonly onContextUsageChange: (
    accountId: string,
    threadId: string,
    usage: ContextUsage,
  ) => void;
  private readonly accounts?: AccountStore;
  private readonly onConnected?: (path: string) => void;
  private readonly siwcAuthenticationEnabled: () => boolean;
  private nativeSignInAccount: string | undefined;
  get nativeAuthenticationPending(): boolean {
    return this.nativeSignInAccount !== undefined;
  }
  // Ready only after the listener and config.toml exist for the current connection.
  // Use runtime readiness to gate dynamic tools, rather than the configured setting.
  private readonly mcpReady = new Map<string, boolean>();
  // Cleared after successful startup or disconnect.
  private readonly mcpFailureReason = new Map<string, string>();
  // Diagnostics must exclude tokens and secrets.
  private readonly log: (message: string) => void;

  constructor(
    credentials: CodexCredentialStore,
    makeAdapter: CodexAdapterFactory = defaultFactory,
    runtimeRoot?: string,
    makeMcpServerHost?: McpServerHostFactory,
    mcpDelegationEnabled: () => boolean = () => false,
    bridgeScriptPath?: string,
    log: (message: string) => void = () => {},
    onQuotaChange: () => void = () => {},
    accounts?: AccountStore,
    onContextUsageChange: (
      accountId: string,
      threadId: string,
      usage: ContextUsage,
    ) => void = () => {},
    // Product-level policy, applied only by the real composition root; defaults to enabled so
    // the SIWC connection/refresh path stays independently testable here.
    siwcAuthenticationEnabled: () => boolean = () => true,
    onConnected?: (path: string) => void,
  ) {
    this.accounts = accounts;
    this.runtimeRoot = runtimeRoot;
    this.credentials = credentials;
    this.makeAdapter = makeAdapter;
    this.makeMcpServerHost = makeMcpServerHost;
    this.mcpDelegationEnabled = mcpDelegationEnabled;
    this.bridgeScriptPath = bridgeScriptPath;
    this.log = log;
    this.onQuotaChange = onQuotaChange;
    this.onContextUsageChange = onContextUsageChange;
    this.onConnected = onConnected;
    this.siwcAuthenticationEnabled = siwcAuthenticationEnabled;
  }

  mcpReadyFor(accountId: string): boolean {
    return this.mcpReady.get(accountId) === true;
  }

  mcpFailureReasonFor(accountId: string): string | undefined {
    return this.mcpFailureReason.get(accountId);
  }

  async ensureConnected(accountId: string): Promise<CodexAdapter> {
    const account = await this.accounts?.get(accountId);
    const native = account?.authenticationMethod === 'native';
    const cached = this.live.get(accountId);
    if (
      cached &&
      (!this.runtimeRoot || cached.isConnected) &&
      (native || !this.runtimeRoot || (this.expiries.get(accountId) ?? 0) > Date.now())
    )
      return cached;
    if (cached) this.disconnect(accountId);

    const inFlight = this.connecting.get(accountId);
    if (inFlight) return inFlight;

    const promise = (async () => {
      const generation = this.generations.get(accountId) ?? 0;
      let tokens: CodexTokens | undefined;
      if (!native) {
        if (!this.siwcAuthenticationEnabled()) {
          this.log(`[auth] refusing SIWC connection for account ${accountId}: SIWC is disabled`);
          throw new Error(SIWC_DISABLED_REASON);
        }
        tokens = await this.credentials.load(accountId);
        if (!tokens) {
          this.log(`[auth] no stored credentials for account ${accountId} — sign-in required`);
          throw new Error(`No stored Codex credentials for account ${accountId}`);
        }
        // Legacy tokens require reauthorization; log missing fields without token values.
        if (
          this.runtimeRoot &&
          (!tokens.subject || !tokens.scopes?.includes('chatgpt.tokens.use.direct'))
        ) {
          this.log(
            `[auth] account ${accountId} has a legacy stored token (missing ${!tokens.subject ? 'subject' : 'the chatgpt.tokens.use.direct scope'}) — reauthentication required`,
          );
          throw new Error(
            'Sign in with ChatGPT again to validate account identity and plan permission',
          );
        }
        if (this.runtimeRoot && tokens.expiresAt <= Date.now()) {
          this.log(`[auth] access token expired for account ${accountId}; attempting refresh`);
          let renewed;
          try {
            renewed = await refreshTokens(tokens.clientId, tokens.refreshToken);
          } catch (error) {
            this.log(
              `[auth] token refresh failed for account ${accountId}: ${error instanceof Error ? error.message : String(error)}`,
            );
            throw error;
          }
          tokens = { ...tokens, ...renewed };
          await this.credentials.save(accountId, tokens);
          this.log(`[auth] token refreshed and persisted for account ${accountId}`);
        }
      }
      const protectedPaths = this.runtimeRoot ? [await this.nativeRoot()] : undefined;
      const codexHome = native
        ? await this.nativeHome(accountId)
        : this.runtimeRoot
          ? join(this.runtimeRoot, accountId)
          : undefined;
      if (codexHome) {
        await mkdir(codexHome, { recursive: true, mode: 0o700 });
        await chmod(codexHome, 0o700);
      }
      if (codexHome && this.makeMcpServerHost && this.mcpDelegationEnabled()) {
        this.log(`[mcp] attempting startup for account ${accountId}`);
        try {
          await this.startMcpServerHost(accountId, codexHome);
        } catch {
          // MCP failure is already logged; ordinary chat and dynamic tools remain available.
        }
      } else {
        this.mcpReady.set(accountId, false);
        if (codexHome && this.makeMcpServerHost) {
          this.log(
            `[mcp] skipped for account ${accountId}: orpheus.mcpDelegationEnabled is off for this connection attempt`,
          );
        }
      }
      const adapter = this.makeAdapter(accountId);
      const handle: CodexAccountHandle = {
        accessToken: tokens?.accessToken,
        codexHome,
        protectedPaths,
        authenticationMethod: native ? 'native' : 'siwc',
        conversationDirectory: native
          ? join(this.runtimeRoot!, 'conversations', accountId)
          : undefined,
      };
      try {
        await adapter.connect(handle);
        if (native) {
          const identity = await adapter.readNativeIdentity();
          if (!account?.nativeIdentity || !sameNativeIdentity(account.nativeIdentity, identity))
            throw new Error(
              'Native Codex account identity changed; sign in with the original user and workspace',
            );
        }
        if ((this.generations.get(accountId) ?? 0) !== generation)
          throw new Error('Account disconnected while connecting');
      } catch (error) {
        if (native) await adapter.shutdown();
        else adapter.dispose();
        throw error;
      }
      if (tokens) this.expiries.set(accountId, tokens.expiresAt);
      this.live.set(accountId, adapter);
      if (adapter.executable) this.onConnected?.(adapter.executable);
      const unsubscribe = adapter.onQuotaUpdated?.((info) => {
        const previous = this.quotas.get(accountId);
        this.quotas.set(accountId, {
          status: 'unavailable',
          ...previous,
          info: info ?? previous?.info,
          refreshing: previous?.refreshing ?? false,
          error:
            info === undefined
              ? (previous?.error ?? 'Provider disconnected')
              : hasQuotaData(info)
                ? undefined
                : previous?.error,
        });
        this.onQuotaChange();
      });
      if (unsubscribe) this.quotaSubscriptions.set(accountId, unsubscribe);
      const unsubscribeContextUsage = adapter.onContextUsageUpdated?.((threadId, usage) => {
        this.onContextUsageChange(accountId, threadId, usage);
      });
      if (unsubscribeContextUsage)
        this.contextUsageSubscriptions.set(accountId, unsubscribeContextUsage);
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

  private async nativeRoot(): Promise<string> {
    if (!this.runtimeRoot) throw new Error('An isolated Codex runtime root is required');
    const root = join(this.runtimeRoot, 'native');
    await mkdir(root, { recursive: true, mode: 0o700 });
    if ((await lstat(root)).isSymbolicLink())
      throw new Error('Native Codex storage must not be a symbolic link');
    await chmod(root, 0o700);
    return realpath(root);
  }

  private async nativeHome(accountId: string): Promise<string> {
    if (!accountId || basename(accountId) !== accountId || accountId === '.' || accountId === '..')
      throw new Error('Invalid Codex account identifier');
    const home = join(await this.nativeRoot(), accountId);
    for (const path of [home, join(home, 'auth.json')]) {
      const info = await lstat(path).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return undefined;
        throw error;
      });
      if (info?.isSymbolicLink())
        throw new Error('Native Codex storage must not contain credential symbolic links');
      if (path.endsWith('auth.json') && info?.isFile() && info.nlink !== 1)
        throw new Error('Native Codex credentials must not be hard-linked');
    }
    return home;
  }

  async signInNative(
    accountId: string,
    openExternal: (url: string) => Promise<void> | void,
    expectedIdentity?: NativeCodexIdentity,
    signal?: AbortSignal,
  ): Promise<NativeCodexIdentity> {
    if (this.nativeAuthenticationPending)
      throw new Error('A native Codex sign-in is already in progress');
    this.nativeSignInAccount = accountId;
    let staging: string | undefined;
    let adapter: CodexAdapter | undefined;
    try {
      adapter = this.makeAdapter(accountId);
      const root = await this.nativeRoot();
      staging = join(root, `.signin-${randomUUID()}`);
      await mkdir(staging, { mode: 0o700 });
      await adapter.connect({
        authenticationMethod: 'native',
        codexHome: staging,
        protectedPaths: [root],
        conversationDirectory: join(this.runtimeRoot!, 'conversations', accountId),
      });
      const identity = await adapter.signInNative(openExternal, signal);
      if (expectedIdentity && !sameNativeIdentity(expectedIdentity, identity))
        throw new Error(
          'The newly authenticated Codex user or workspace does not match this account. Add a new account instead.',
        );
      const current = await this.accounts?.get(accountId);
      if (
        expectedIdentity &&
        (!current?.nativeIdentity || !sameNativeIdentity(current.nativeIdentity, expectedIdentity))
      )
        throw new Error('The account changed during native Codex sign-in');
      if (!expectedIdentity && current) throw new Error('Account already exists');
      signal?.throwIfAborted();
      await adapter.shutdown();
      await this.shutdown(accountId);
      const home = await this.nativeHome(accountId);
      await mkdir(home, { recursive: true, mode: 0o700 });
      await chmod(home, 0o700);
      await chmod(join(staging, 'auth.json'), 0o600);
      signal?.throwIfAborted();
      await rename(join(staging, 'auth.json'), join(home, 'auth.json'));
      return identity;
    } finally {
      try {
        await adapter?.shutdown();
        if (staging) await rm(staging, { recursive: true, force: true });
      } finally {
        this.nativeSignInAccount = undefined;
      }
    }
  }

  async shutdown(accountId: string): Promise<void> {
    const adapter = this.live.get(accountId);
    const connecting = this.connecting.get(accountId);
    this.disconnect(accountId);
    await connecting?.catch(() => {});
    await adapter?.shutdown();
    await this.mcpStops.get(accountId);
  }

  async logoutNative(accountId: string): Promise<void> {
    if (this.nativeSignInAccount === accountId)
      throw new Error(
        'Complete or cancel native sign-in before signing out or removing this account',
      );
    await this.shutdown(accountId);
    const adapter = this.makeAdapter(accountId);
    try {
      const home = await this.nativeHome(accountId);
      await mkdir(home, { recursive: true, mode: 0o700 });
      await adapter.connect({
        authenticationMethod: 'native',
        codexHome: home,
        conversationDirectory: join(this.runtimeRoot!, 'conversations', accountId),
      });
      await adapter.signOutNative();
      this.quotas.delete(accountId);
      this.onQuotaChange();
    } finally {
      await adapter.shutdown();
    }
  }

  quotaFor(accountId: string): QuotaState {
    const cached = this.quotas.get(accountId);
    if (!cached || !hasQuotaData(cached.info))
      return { refreshing: false, ...cached, status: 'unavailable' };
    const info = cached.info!;
    const windows = info.buckets.flatMap((bucket) => [
      bucket.primary,
      bucket.secondary,
      bucket.individualLimit,
    ]);
    const stale =
      !this.isConnected(accountId) ||
      !!cached.error ||
      windows.some(
        (window) => window?.resetsAt !== undefined && window.resetsAt * 1000 <= Date.now(),
      );
    const exhausted =
      info.ordinaryUsageAllowed === false ||
      info.buckets.some(
        (bucket) =>
          bucket.spendControlReached === true ||
          !!bucket.rateLimitReachedType ||
          [bucket.primary, bucket.secondary].some(
            (window) => window && window.remainingPercent <= 0,
          ) ||
          (bucket.individualLimit?.remainingPercent !== undefined &&
            bucket.individualLimit.remainingPercent <= 0),
      );
    return { ...cached, status: stale ? 'stale' : exhausted ? 'exhausted' : 'available' };
  }

  async refreshQuota(accountId: string): Promise<void> {
    const inFlight = this.quotaReads.get(accountId);
    if (inFlight) return inFlight;
    const adapter = this.live.get(accountId);
    if (!adapter?.isConnected || !adapter.capabilities?.readQuota || !adapter.readQuota) return;
    const generation = this.generations.get(accountId) ?? 0;
    this.quotas.set(accountId, { ...this.quotaFor(accountId), refreshing: true });
    const pending = (async () => {
      try {
        const info = await adapter.readQuota();
        if (
          this.live.get(accountId) !== adapter ||
          (this.generations.get(accountId) ?? 0) !== generation
        )
          return;
        this.quotas.set(accountId, { status: 'unavailable', info, refreshing: false });
      } catch (error) {
        if (
          this.live.get(accountId) !== adapter ||
          (this.generations.get(accountId) ?? 0) !== generation
        )
          return;
        const reason = error instanceof Error ? error.message : String(error);
        this.quotas.set(accountId, {
          ...this.quotaFor(accountId),
          refreshing: false,
          error: reason,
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

  resolve(accountId: string): ProviderAdapter {
    const adapter = this.live.get(accountId);
    if (!adapter) {
      throw new Error(`Account ${accountId} is not connected — call ensureConnected() first`);
    }
    return adapter;
  }

  disconnect(accountId: string): void {
    this.generations.set(accountId, (this.generations.get(accountId) ?? 0) + 1);
    this.quotaSubscriptions.get(accountId)?.();
    this.quotaSubscriptions.delete(accountId);
    this.contextUsageSubscriptions.get(accountId)?.();
    this.contextUsageSubscriptions.delete(accountId);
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
    this.expiries.delete(accountId);
    this.mcpReady.delete(accountId);
    this.mcpFailureReason.delete(accountId);
    const host = this.mcpHosts.get(accountId);
    this.mcpHosts.delete(accountId);
    // Closing host connections also terminates their bridge processes.
    if (host) {
      const stopped = host.stop();
      this.mcpStops.set(accountId, stopped);
      void stopped
        .finally(() => {
          if (this.mcpStops.get(accountId) === stopped) this.mcpStops.delete(accountId);
        })
        .catch(() => {});
    }
  }

  disposeAll(): void {
    for (const id of new Set([...this.connecting.keys(), ...this.live.keys()])) this.disconnect(id);
    this.live.clear();
  }

  // Register before spawning the app-server so settings cannot switch mechanisms mid-turn.
  private async startMcpServerHost(accountId: string, codexHome: string): Promise<void> {
    try {
      await this.mcpStops.get(accountId);
      await this.mcpHosts.get(accountId)?.stop();
      const host = this.makeMcpServerHost!(accountId, codexHome);
      const { ipcPath, token } = await host.start();
      this.mcpHosts.set(accountId, host);
      await writeFile(
        join(codexHome, 'config.toml'),
        renderMcpServerConfigToml(ipcPath, token, this.bridgeScriptPath),
        'utf8',
      );
      this.mcpReady.set(accountId, true);
      this.mcpFailureReason.delete(accountId);
      this.log(`[mcp] ready for account ${accountId} at ${ipcPath}`);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.mcpReady.set(accountId, false);
      this.mcpFailureReason.set(accountId, reason);
      this.log(`[mcp] startup failed for account ${accountId}: ${reason}`);
      throw error;
    }
  }
}

function sameNativeIdentity(a: NativeCodexIdentity, b: NativeCodexIdentity): boolean {
  return a.userId === b.userId && a.accountId === b.accountId;
}

// This replaces config.toml only in Orpheus's isolated account home, never ~/.codex.
function renderMcpServerConfigToml(
  ipcPath: string,
  token: string,
  bridgeScriptPath: string | undefined,
): string {
  const command = JSON.stringify(process.execPath);
  const bridgeArg = JSON.stringify(bridgeScriptPath ?? '');
  const ipcArg = JSON.stringify(ipcPath);
  const tokenValue = JSON.stringify(token);
  return [
    '[mcp_servers.orpheus]',
    `command = ${command}`,
    `args = [${bridgeArg}, ${ipcArg}]`,
    '',
    '[mcp_servers.orpheus.env]',
    'ELECTRON_RUN_AS_NODE = "1"',
    `ORPHEUS_MCP_TOKEN = ${tokenValue}`,
    '',
  ].join('\n');
}
