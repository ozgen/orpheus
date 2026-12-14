import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { refreshTokens } from './codexAuth.ts';
import { CodexAdapter } from './codexAdapter.ts';
import type { CodexAccountHandle } from './codexAdapter.ts';
import type { CodexCredentialStore } from '../../accounts/codexCredentialStore.ts';
import type { ProviderAdapter } from '../provider.contract.ts';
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
  ) {
    this.runtimeRoot = runtimeRoot;
    this.credentials = credentials;
    this.makeAdapter = makeAdapter;
    this.makeMcpServerHost = makeMcpServerHost;
    this.mcpDelegationEnabled = mcpDelegationEnabled;
    this.bridgeScriptPath = bridgeScriptPath;
    this.log = log;
  }

  mcpReadyFor(accountId: string): boolean {
    return this.mcpReady.get(accountId) === true;
  }

  mcpFailureReasonFor(accountId: string): string | undefined {
    return this.mcpFailureReason.get(accountId);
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
      const codexHome = this.runtimeRoot ? join(this.runtimeRoot, accountId) : undefined;
      if (codexHome) await mkdir(codexHome, { recursive: true, mode: 0o700 });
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
    this.mcpReady.delete(accountId);
    this.mcpFailureReason.delete(accountId);
    const host = this.mcpHosts.get(accountId);
    this.mcpHosts.delete(accountId);
    // Closing host connections also terminates their bridge processes.
    void host?.stop();
  }

  disposeAll(): void {
    for (const id of new Set([...this.connecting.keys(), ...this.live.keys()])) this.disconnect(id);
    this.live.clear();
  }

  // Register before spawning the app-server so settings cannot switch mechanisms mid-turn.
  private async startMcpServerHost(accountId: string, codexHome: string): Promise<void> {
    try {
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
