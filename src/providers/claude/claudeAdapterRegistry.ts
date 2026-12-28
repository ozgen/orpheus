import type { ClaudeToolRequest } from './claudePermissions.ts';
import type { AdapterRegistry, ProviderAdapter, QuotaState } from '../provider.contract.ts';
import { mkdir } from 'node:fs/promises';
import { join, resolve, basename } from 'node:path';
import type { AccountStore } from '../../accounts/accounts.ts';
import { ClaudeAdapter, type ClaudeAccountHandle } from './claudeAdapter.ts';
import {
  assertClaudeExecutionAccess,
  assertClaudeAccountAccess,
  claudeExecutionAvailable,
  CLAUDE_UNAVAILABLE_REASON,
} from './claudeAccess.ts';
import {
  createClaudeRuntimeLauncher,
  readClaudeAuthStatus,
  readClaudeVersion,
  resolveClaudeExecutable,
  ClaudeAuthenticationRequiredError,
} from './claudeRuntime.ts';

export { CLAUDE_UNAVAILABLE_REASON } from './claudeAccess.ts';

export interface ClaudeAccountStatus {
  configDirectory?: string;
  executable?: string;
  version?: string;
  runtime: 'unchecked' | 'available' | 'unavailable';
  runtimeReason?: string;
  authentication: 'unchecked' | 'inProgress' | 'required' | 'authenticated' | 'expired' | 'error';
  authenticationReason?: string;
  authMethod?: string;
  loginExpiresAt?: string;
  inferenceReady: boolean;
  inferenceReason?: string;
  delegation: 'blocked' | 'requiresAuthorization';
  delegationReason: string;
}

// loginExpiresAt is a documented upper bound, not a guarantee the CLI has actually stopped
// honoring the credential — surface it as a warning rather than blocking a working connection.
function isLoginExpired(loginExpiresAt?: string): boolean {
  if (!loginExpiresAt) return false;
  const expiry = Date.parse(loginExpiresAt);
  return !Number.isNaN(expiry) && expiry <= Date.now();
}

interface ClaudeRegistryOptions {
  hostEnabled: boolean;
  runtimeRoot: string;
  accounts: AccountStore;
  interactiveLogin(handle: ClaudeAccountHandle, signal: AbortSignal): Promise<void>;
  selectExecutable?(interactive?: boolean): Promise<string>;
  approveTool?(accountId: string, request: ClaudeToolRequest): Promise<boolean>;
  confirmNativeExecution?(
    accountId: string,
    context: { sessionId?: string; cwd?: string },
  ): Promise<boolean>;
  createMcp?: (
    accountId: string,
    threadId: string,
  ) => ReturnType<NonNullable<ConstructorParameters<typeof ClaudeAdapter>[1]>>;
  requestTimeoutMs?: number;
  log?(message: string): void;
}

export class ClaudeAdapterRegistry implements AdapterRegistry {
  private readonly options?: ClaudeRegistryOptions;
  private readonly live = new Map<string, ClaudeAdapter>();
  private readonly connecting = new Map<string, Promise<ClaudeAdapter>>();
  private readonly accountStates = new Map<string, Partial<ClaudeAccountStatus>>();
  private readonly authentication = new Map<
    string,
    { controller: AbortController; work: Promise<void> }
  >();

  constructor(options?: ClaudeRegistryOptions) {
    this.options = options;
  }

  private checkAccess(): ClaudeRegistryOptions {
    assertClaudeExecutionAccess(this.options?.hostEnabled === true);
    return this.accountOptions();
  }

  private accountOptions(): ClaudeRegistryOptions {
    assertClaudeAccountAccess(this.options?.hostEnabled === true);
    if (!this.options) throw new Error('Claude integration is not configured');
    return this.options;
  }

  private homeFor(accountId: string): string {
    const options = this.accountOptions();
    if (!accountId || basename(accountId) !== accountId || accountId === '.' || accountId === '..')
      throw new Error('Invalid Claude account identity');
    return join(options.runtimeRoot, accountId);
  }

  statusFor(accountId: string): ClaudeAccountStatus {
    const state = this.accountStates.get(accountId);
    const hostEnabled = this.options?.hostEnabled === true;
    const inferenceReady =
      claudeExecutionAvailable(hostEnabled) &&
      state?.runtime === 'available' &&
      (state.authentication === 'authenticated' || state.authentication === 'expired');
    // Name the actual remaining restriction rather than a generic reason: once authorized and
    // in a supported host, what's left is just runtime/authentication catching up.
    const inferenceReason = inferenceReady
      ? undefined
      : !hostEnabled
        ? CLAUDE_UNAVAILABLE_REASON
        : 'Requires an available runtime and completed native authentication';
    return {
      runtime: 'unchecked',
      runtimeReason: 'Check the installed Claude Code runtime',
      authentication: 'unchecked',
      authenticationReason: 'Native authentication has not been checked in this extension host',
      ...state,
      inferenceReady,
      inferenceReason,
      delegation: inferenceReady ? 'requiresAuthorization' : 'blocked',
      delegationReason: inferenceReady
        ? 'Requires Orpheus delegation authorization and a supported permission ceiling'
        : 'Inference is blocked; native sign-in does not authorize delegation',
    };
  }

  async prepareAccount(
    accountId: string,
  ): Promise<{ configDirectory: string; executable?: string }> {
    const options = this.accountOptions();
    const configDirectory = this.homeFor(accountId);
    await mkdir(options.runtimeRoot, { recursive: true, mode: 0o700 });
    await mkdir(configDirectory, { mode: 0o700 });
    this.accountStates.set(accountId, { configDirectory });
    try {
      const handle = await this.validateRuntime(accountId);
      return handle;
    } catch {
      return { configDirectory };
    }
  }

  private async accountHandle(
    accountId: string,
  ): Promise<{ configDirectory: string; executable?: string }> {
    const account = await this.accountOptions().accounts.get(accountId);
    if (account?.provider !== 'claude')
      throw new Error('Claude operation requires a Claude account');
    const handle = account.credentialHandle as
      { configDirectory?: unknown; executable?: unknown } | undefined;
    if (
      !handle ||
      typeof handle.configDirectory !== 'string' ||
      resolve(handle.configDirectory) !== resolve(this.homeFor(accountId))
    )
      throw new Error('Claude account directory does not match this account');
    return {
      configDirectory: handle.configDirectory,
      executable: typeof handle.executable === 'string' ? handle.executable : undefined,
    };
  }

  private async validateRuntime(
    accountId: string,
    stored?: { executable?: string },
    interactive = true,
  ): Promise<ClaudeAccountHandle> {
    const options = this.accountOptions();
    try {
      const executable = await (options.selectExecutable?.(interactive) ??
        resolveClaudeExecutable({ executable: stored?.executable }));
      const version = await readClaudeVersion(executable);
      this.accountStates.set(accountId, {
        ...this.accountStates.get(accountId),
        configDirectory: this.homeFor(accountId),
        runtime: 'available',
        executable,
        version,
        runtimeReason: undefined,
      });
      return { executable, configDirectory: this.homeFor(accountId) };
    } catch (error) {
      this.accountStates.set(accountId, {
        ...this.accountStates.get(accountId),
        runtime: 'unavailable',
        executable: undefined,
        version: undefined,
        runtimeReason: error instanceof Error ? error.message : String(error),
        authentication: 'unchecked',
        authMethod: undefined,
        loginExpiresAt: undefined,
        authenticationReason: 'Validate the runtime before checking native authentication',
      });
      throw error;
    }
  }

  private async checkAuthentication(
    accountId: string,
    handle: ClaudeAccountHandle,
    signal?: AbortSignal,
  ): Promise<void> {
    const launch = createClaudeRuntimeLauncher(() => this.accountOptions());
    try {
      const status = await readClaudeAuthStatus(
        handle,
        (invocation) => {
          if (
            invocation.args.length !== 2 ||
            invocation.args[0] !== 'auth' ||
            invocation.args[1] !== 'status'
          )
            throw new Error('Account management permits only native authentication status');
          return launch(invocation);
        },
        signal,
      );
      const expired = isLoginExpired(status.loginExpiresAt);
      this.accountStates.set(accountId, {
        ...this.accountStates.get(accountId),
        authentication: expired ? 'expired' : 'authenticated',
        authMethod: status.authMethod,
        loginExpiresAt: status.loginExpiresAt,
        authenticationReason: expired
          ? `Stored login was expected to end ${status.loginExpiresAt}; reauthenticate to be sure`
          : undefined,
      });
    } catch (error) {
      this.accountStates.set(accountId, {
        ...this.accountStates.get(accountId),
        authentication: error instanceof ClaudeAuthenticationRequiredError ? 'required' : 'error',
        authMethod: undefined,
        loginExpiresAt: undefined,
        authenticationReason: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  }

  async refreshAccount(accountId: string): Promise<ClaudeAccountStatus> {
    this.accountOptions();
    if (this.authentication.has(accountId)) return this.statusFor(accountId);
    let runtimeValidated = false;
    try {
      const stored = await this.accountHandle(accountId);
      const handle = await this.validateRuntime(accountId, stored, false);
      runtimeValidated = true;
      await this.checkAuthentication(accountId, handle);
    } catch (error) {
      if (!runtimeValidated)
        this.accountStates.set(accountId, {
          ...this.accountStates.get(accountId),
          runtime: 'unavailable',
          runtimeReason: error instanceof Error ? error.message : String(error),
          authentication: 'unchecked',
          authMethod: undefined,
          authenticationReason: 'Validate account configuration and runtime before authentication',
        });
    }
    return this.statusFor(accountId);
  }

  async signIn(accountId: string): Promise<void> {
    const options = this.accountOptions();
    if (this.authentication.has(accountId))
      throw new Error('Native authentication is already in progress');
    const controller = new AbortController();
    this.accountStates.set(accountId, {
      ...this.accountStates.get(accountId),
      authentication: 'inProgress',
      authMethod: undefined,
      authenticationReason: 'Complete authentication in the official Claude Code terminal',
    });
    const work = (async () => {
      try {
        const stored = await this.accountHandle(accountId);
        const handle = await this.validateRuntime(accountId, stored);
        controller.signal.throwIfAborted();
        await options.interactiveLogin(handle, controller.signal);
        controller.signal.throwIfAborted();
        await this.accountHandle(accountId);
        await this.checkAuthentication(accountId, handle, controller.signal);
      } catch (error) {
        if (this.statusFor(accountId).authentication === 'inProgress')
          this.accountStates.set(accountId, {
            ...this.accountStates.get(accountId),
            authentication: 'error',
            authenticationReason: error instanceof Error ? error.message : String(error),
          });
        throw error;
      }
    })();
    this.authentication.set(accountId, { controller, work });
    try {
      await work;
    } finally {
      this.authentication.delete(accountId);
    }
  }

  async ensureConnected(accountId: string): Promise<ClaudeAdapter> {
    const options = this.checkAccess();
    const existing = this.live.get(accountId);
    if (existing) return existing;
    const pending = this.connecting.get(accountId);
    if (pending) return pending;
    const connection = (async () => {
      const handle = await this.accountHandle(accountId);
      const executable = await (options.selectExecutable?.() ??
        resolveClaudeExecutable({ executable: handle.executable }));
      await readClaudeVersion(executable);
      const launch = createClaudeRuntimeLauncher(() => this.checkAccess());
      const status = await readClaudeAuthStatus(
        { executable, configDirectory: handle.configDirectory },
        launch,
      );
      // Only refuse on an actual recorded change of method (e.g. the CLI silently switched
      // payer on login expiry) — an empty/unchecked cache (first check this session, or after
      // an extension-host restart) has nothing to drift from and must not block a genuinely
      // authenticated account.
      const recordedMethod = this.accountStates.get(accountId)?.authMethod;
      if (recordedMethod !== undefined && recordedMethod !== status.authMethod)
        throw new Error(
          'Native Claude authentication method changed; review the account before execution',
        );
      const expired = isLoginExpired(status.loginExpiresAt);
      this.accountStates.set(accountId, {
        ...this.accountStates.get(accountId),
        runtime: 'available',
        executable,
        authentication: expired ? 'expired' : 'authenticated',
        authMethod: status.authMethod,
        loginExpiresAt: status.loginExpiresAt,
        authenticationReason: expired
          ? `Stored login was expected to end ${status.loginExpiresAt}; reauthenticate to be sure`
          : undefined,
      });
      const adapter = new ClaudeAdapter(
        launch,
        options.createMcp ? (threadId) => options.createMcp!(accountId, threadId) : undefined,
        async (context) => {
          this.checkAccess();
          const confirmed = await options.confirmNativeExecution?.(accountId, context);
          this.checkAccess();
          return confirmed === true;
        },
        options.approveTool
          ? async (request) => {
              this.checkAccess();
              const allowed = await options.approveTool!(accountId, request);
              this.checkAccess();
              return allowed;
            }
          : undefined,
      );
      adapter.requestTimeoutMs = options.requestTimeoutMs ?? 0;
      await adapter.connect({ executable, configDirectory: handle.configDirectory });
      this.checkAccess();
      this.live.set(accountId, adapter);
      return adapter;
    })();
    this.connecting.set(accountId, connection);
    try {
      return await connection;
    } finally {
      if (this.connecting.get(accountId) === connection) this.connecting.delete(accountId);
    }
  }

  isConnected(accountId: string): boolean {
    return claudeExecutionAvailable(this.options?.hostEnabled === true) && this.live.has(accountId);
  }

  resolve(accountId: string): ProviderAdapter {
    this.checkAccess();
    const adapter = this.live.get(accountId);
    if (!adapter) throw new Error('Claude account is not connected');
    return adapter;
  }

  collaborationFor(accountId: string): { active: 'mcp' | 'mcpPending' | 'notConnected' } {
    return this.live.get(accountId)?.collaborationStatus() ?? { active: 'notConnected' };
  }

  quotaFor(_accountId: string): QuotaState {
    return {
      status: 'unavailable',
      refreshing: false,
      error: 'Claude quota discovery is unsupported',
    };
  }

  async refreshQuota(_accountId: string): Promise<void> {}
  disconnect(accountId: string): void {
    void this.shutdown(accountId).catch((error: Error) => this.options?.log?.(error.message));
  }
  async shutdown(accountId: string): Promise<void> {
    const authentication = this.authentication.get(accountId);
    authentication?.controller.abort(new Error('Claude account operation cancelled'));
    await authentication?.work.catch(() => {});
    await this.connecting.get(accountId)?.catch(() => {});
    const adapter = this.live.get(accountId);
    await adapter?.shutdown();
    this.live.delete(accountId);
  }
  async removeAccount(accountId: string): Promise<void> {
    await this.shutdown(accountId);
    this.accountStates.delete(accountId);
  }
  disposeAll(): void {
    for (const id of new Set([
      ...this.connecting.keys(),
      ...this.live.keys(),
      ...this.authentication.keys(),
    ]))
      this.disconnect(id);
  }
}
