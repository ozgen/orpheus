import {
  AntigravityAdapter,
  VERIFIED_ANTIGRAVITY_VERSIONS,
  type AntigravityHandle,
} from './antigravityAdapter.ts';
import { randomUUID } from 'node:crypto';
import type { AccountStore } from '../../accounts/accounts.ts';
import type { Account } from '../../accounts/accounts.types.ts';
import { ANTIGRAVITY_SINGLE_ACCOUNT_REASON } from '../../accounts/accounts.types.ts';
import type {
  AdapterRegistry,
  ModelInfo,
  ProviderAdapter,
  QuotaState,
} from '../provider.contract.ts';
import {
  ANTIGRAVITY_EXECUTION_BLOCKED_REASON,
  parseAntigravityModels,
  parseAntigravityQuota,
  runAntigravityCommand,
  prepareAntigravityProfile,
  type AntigravityCommand,
} from './antigravityRuntime.ts';

export interface AntigravityAccountStatus {
  runtime: 'unchecked' | 'available' | 'unavailable';
  executable?: string;
  version?: string;
  runtimeReason?: string;
  authentication: 'unchecked' | 'inProgress' | 'required' | 'authenticated' | 'mismatch' | 'error';
  authenticationReason?: string;
  identity?: string;
  models: ModelInfo[];
  modelError?: string;
  inferenceReady: boolean;
  inferenceReason: string;
  singleAccountExplanation: string;
}

interface RegistryOptions {
  accounts: AccountStore;
  runtimeRoot: string;
  checkAccess?(): void;
  onContext?(
    accountId: string,
    threadId: string,
    usage: import('../provider.contract.ts').ContextUsage,
  ): void;
  selectExecutable(): Promise<string>;
  interactiveLogin(executable: string, signal: AbortSignal): Promise<void>;
  confirmBindingChange?(previous: string, current: string): Promise<boolean>;
  run?: AntigravityCommand;
  onChange?(): void;
  log?(message: string): void;
}

export class AntigravityAdapterRegistry implements AdapterRegistry {
  private readonly live = new Map<string, AntigravityAdapter>();
  private readonly connecting = new Map<string, Promise<AntigravityAdapter>>();
  private profilePreparing?: Promise<string>;
  private readonly states = new Map<string, AntigravityAccountStatus>();
  private readonly quotas = new Map<string, QuotaState>();
  private readonly checking = new Map<
    string,
    {
      generation: number;
      review: boolean;
      work: Promise<AntigravityAccountStatus>;
    }
  >();
  private readonly authenticating = new Map<string, AbortController>();
  private readonly executionFailures = new Map<string, string>();
  private readonly options: RegistryOptions;
  private generation = 0;

  constructor(options: RegistryOptions) {
    this.options = options;
  }

  isChecking(accountId: string): boolean {
    return this.checking.has(accountId) || this.authenticating.has(accountId);
  }

  statusFor(accountId: string): AntigravityAccountStatus {
    return (
      this.states.get(accountId) ?? {
        runtime: 'unchecked',
        authentication: 'unchecked',
        models: [],
        inferenceReady: false,
        inferenceReason: ANTIGRAVITY_EXECUTION_BLOCKED_REASON,
        singleAccountExplanation: ANTIGRAVITY_SINGLE_ACCOUNT_REASON,
      }
    );
  }

  private async account(accountId: string): Promise<Account> {
    this.options.checkAccess?.();
    const accounts = (await this.options.accounts.list()).filter(
      (account) => account.provider === 'antigravity',
    );
    if (accounts.length > 1) throw new Error(ANTIGRAVITY_SINGLE_ACCOUNT_REASON);
    const account = accounts.find((account) => account.id === accountId);
    if (!account) throw new Error('Unknown Gemini (Antigravity) account');
    return account;
  }

  async createAccount(label: string): Promise<Account> {
    const account: Account = {
      id: randomUUID(),
      provider: 'antigravity',
      label,
      credentialHandle: { kind: 'native' },
    };
    await this.options.accounts.create(account);
    await this.refreshAccount(account.id, true);
    return account;
  }

  async refreshAccount(accountId: string, review = false): Promise<AntigravityAccountStatus> {
    const generation = this.generation;
    const pending = this.checking.get(accountId);
    if (pending) {
      if (pending.generation === generation && (!review || pending.review)) return pending.work;
      // A passive or invalidated check cannot satisfy an explicit binding review.
      await pending.work.catch(() => {});
      this.assertGeneration(generation);
      return this.refreshAccount(accountId, review);
    }
    const work = this.checkAccount(accountId, review, generation).then((state) => {
      this.assertGeneration(generation);
      return state;
    });
    const entry = { generation, review, work };
    this.checking.set(accountId, entry);
    try {
      return await work;
    } finally {
      if (this.checking.get(accountId) === entry) this.checking.delete(accountId);
      this.options.onChange?.();
    }
  }

  private assertGeneration(generation: number): void {
    if (generation !== this.generation)
      throw new Error(
        'Gemini (Antigravity) account was reset by a concurrent change (executable path update, stop or reauthentication); check authentication again.',
      );
  }

  private async checkAccount(
    accountId: string,
    review: boolean,
    generation: number,
  ): Promise<AntigravityAccountStatus> {
    const account = await this.account(accountId);
    this.assertGeneration(generation);
    if (review) this.executionFailures.delete(accountId);
    const state: AntigravityAccountStatus = {
      runtime: 'unchecked',
      authentication: 'unchecked',
      models: [],
      inferenceReady: false,
      inferenceReason: ANTIGRAVITY_EXECUTION_BLOCKED_REASON,
      singleAccountExplanation: ANTIGRAVITY_SINGLE_ACCOUNT_REASON,
    };
    this.states.set(accountId, state);
    this.quotas.set(accountId, { status: 'unavailable', refreshing: false });
    const run = this.options.run ?? runAntigravityCommand;
    try {
      state.executable = await this.options.selectExecutable();
      const version = await run(state.executable, ['--version']);
      this.assertGeneration(generation);
      if (version.code !== 0 || !/^\d+\.\d+\.\d+$/.test(version.stdout.trim()))
        throw new Error('The selected executable did not report an Antigravity CLI version');
      state.version = version.stdout.trim();
      state.runtime = 'available';
    } catch (error) {
      this.assertGeneration(generation);
      state.runtime = 'unavailable';
      state.runtimeReason = (error as Error).message;
      return state;
    }
    try {
      const result = await run(state.executable!, ['login', '--status']);
      this.assertGeneration(generation);
      if (result.code === 1 && /not signed in/i.test(result.stdout + result.stderr)) {
        state.authentication = 'required';
        state.authenticationReason =
          'Complete native Google authentication through the Antigravity runtime.';
        return state;
      }
      const match = /^Signed in as (.+) \(Google OAuth\)\.\s*$/.exec(result.stdout.trim());
      if (result.code !== 0 || !match)
        throw new Error(
          'Native Google OAuth could not be confirmed. API-key and Cloud billing authentication are not supported.',
        );
      state.authentication = 'authenticated';
      state.identity = match[1];
      const handle = account.credentialHandle as
        { kind?: string; identity?: string; executable?: string } | undefined;
      if (handle?.kind !== 'native') throw new Error('Unverified native Google account binding');
      if (handle.identity !== state.identity || handle.executable !== state.executable) {
        const adapter = this.live.get(accountId);
        this.live.delete(accountId);
        await adapter?.shutdown();
        const approved =
          review &&
          (!handle.identity ||
            handle.identity === state.identity ||
            (await this.options.confirmBindingChange?.(handle.identity, state.identity)));
        this.assertGeneration(generation);
        if (!approved) {
          state.authentication = 'mismatch';
          state.authenticationReason =
            'The native Google account changed or has not been linked. Check authentication to review the account binding.';
          return state;
        }
        await this.options.accounts.updateCredentialHandle(accountId, {
          kind: 'native',
          identity: state.identity,
          executable: state.executable,
        });
      }
      try {
        const catalog = await run(state.executable!, ['models']);
        if (catalog.code !== 0) throw new Error('Native model discovery failed');
        state.models = parseAntigravityModels(catalog.stdout);
      } catch (error) {
        state.modelError = (error as Error).message;
      }
      this.assertGeneration(generation);
      await this.readQuota(accountId, state.executable!, generation);
      try {
        const failure = this.executionFailures.get(accountId);
        if (failure) throw new Error(failure);
        if (!VERIFIED_ANTIGRAVITY_VERSIONS.includes(state.version ?? ''))
          throw new Error(
            `Conversation-only chat is verified for Antigravity CLI ${VERIFIED_ANTIGRAVITY_VERSIONS.join(', ')}. This runtime version requires verification.`,
          );
        const quota = this.quotaFor(accountId);
        if (
          quota.status !== 'available' ||
          !quota.info?.buckets.every((bucket) => (bucket.primary?.remainingPercent ?? 0) > 0)
        )
          throw new Error(
            'Native subscription quota is unavailable or exhausted. API billing and credit fallback are not permitted.',
          );
        if (!this.profilePreparing)
          this.profilePreparing = prepareAntigravityProfile(this.options.runtimeRoot);
        await this.profilePreparing;
        await prepareAntigravityProfile(this.options.runtimeRoot);
        this.assertGeneration(generation);
        state.inferenceReady = true;
        state.inferenceReason =
          'Conversation only: native file, terminal, web and delegation tools are disabled.';
      } catch (error) {
        state.inferenceReason = (error as Error).message;
      }
    } catch (error) {
      this.assertGeneration(generation);
      state.authentication = 'error';
      state.authenticationReason = (error as Error).message;
    }
    return state;
  }

  private async readQuota(
    accountId: string,
    executable: string,
    generation: number,
  ): Promise<void> {
    this.quotas.set(accountId, { ...this.quotaFor(accountId), refreshing: true });
    try {
      const result = await (this.options.run ?? runAntigravityCommand)(executable, [
        'usage',
        '--json',
      ]);
      this.assertGeneration(generation);
      if (result.code !== 0)
        throw new Error('Native quota retrieval failed; subscription quota is unavailable');
      const info = parseAntigravityQuota(result.stdout);
      this.quotas.set(accountId, {
        status: info.buckets.some((bucket) => (bucket.primary?.resetsAt ?? 0) <= Date.now() / 1000)
          ? 'stale'
          : info.buckets.some((bucket) => bucket.primary?.remainingPercent === 0)
            ? 'exhausted'
            : 'available',
        refreshing: false,
        info,
      });
    } catch (error) {
      this.assertGeneration(generation);
      this.quotas.set(accountId, {
        status: 'unavailable',
        refreshing: false,
        error: (error as Error).message,
      });
    }
  }

  async signIn(accountId: string): Promise<void> {
    await this.account(accountId);
    if (this.authenticating.has(accountId))
      throw new Error('Native Google authentication is already in progress');
    const executable = await this.options.selectExecutable();
    const controller = new AbortController();
    this.authenticating.set(accountId, controller);
    this.states.set(accountId, {
      ...this.statusFor(accountId),
      authentication: 'inProgress',
      authenticationReason: undefined,
      inferenceReady: false,
      inferenceReason: 'Native Google authentication is in progress.',
    });
    this.options.onChange?.();
    try {
      await this.options.interactiveLogin(executable, controller.signal);
      controller.signal.throwIfAborted();
      const status = await this.refreshAccount(accountId, true);
      controller.signal.throwIfAborted();
      if (status.authentication !== 'authenticated')
        throw new Error(
          status.authenticationReason ?? 'Native Google authentication was not confirmed',
        );
    } finally {
      this.authenticating.delete(accountId);
      if (this.statusFor(accountId).authentication === 'inProgress')
        this.states.set(accountId, {
          ...this.statusFor(accountId),
          authentication: 'unchecked',
          inferenceReason: 'Check native Google authentication before continuing.',
        });
      this.options.onChange?.();
    }
  }

  modelsFor(accountId: string): ModelInfo[] {
    return this.statusFor(accountId).models;
  }
  quotaFor(accountId: string): QuotaState {
    return this.quotas.get(accountId) ?? { status: 'unavailable', refreshing: false };
  }
  async refreshQuota(accountId: string): Promise<void> {
    await this.refreshAccount(accountId);
  }
  isConnected(accountId: string): boolean {
    return this.live.has(accountId) && this.statusFor(accountId).inferenceReady;
  }
  private async verifiedHandle(accountId: string): Promise<AntigravityHandle> {
    if (this.authenticating.has(accountId))
      throw new Error('Native Google authentication is in progress');
    const state = await this.refreshAccount(accountId);
    if (this.authenticating.has(accountId))
      throw new Error('Native Google authentication is in progress');
    this.options.checkAccess?.();
    await this.account(accountId);
    if (!state.inferenceReady || !state.executable || !state.identity)
      throw new Error(state.authenticationReason ?? state.runtimeReason ?? state.inferenceReason);
    return { executable: state.executable, identity: state.identity };
  }
  async ensureConnected(accountId: string): Promise<AntigravityAdapter> {
    const pending = this.connecting.get(accountId);
    if (pending) return pending;
    const generation = this.generation;
    const work = (async () => {
      const handle = await this.verifiedHandle(accountId);
      let adapter = this.live.get(accountId);
      if (!adapter) {
        adapter = new AntigravityAdapter({
          runtimeRoot: this.options.runtimeRoot,
          log: this.options.log,
          checkAccess: () => this.options.checkAccess?.(),
          verify: () => this.verifiedHandle(accountId),
          models: async () => {
            await this.refreshAccount(accountId);
            return this.modelsFor(accountId);
          },
          quota: async () => {
            await this.refreshQuota(accountId);
            return this.quotaFor(accountId).info;
          },
          onContext: (thread, usage) => this.options.onContext?.(accountId, thread, usage),
          failure: (reason) => {
            this.executionFailures.set(accountId, reason);
            const state = this.statusFor(accountId);
            state.inferenceReady = false;
            state.inferenceReason = reason;
            this.options.onChange?.();
          },
        });
        await adapter.connect(handle);
        if (generation !== this.generation) {
          await adapter.shutdown();
          throw new Error(
            'Gemini (Antigravity) account was reset by a concurrent change (executable path update, stop or reauthentication); try connecting again.',
          );
        }
        this.live.set(accountId, adapter);
      }
      return adapter;
    })();
    this.connecting.set(accountId, work);
    try {
      return await work;
    } finally {
      this.connecting.delete(accountId);
    }
  }
  resolve(accountId: string): ProviderAdapter {
    const adapter = this.live.get(accountId);
    if (!adapter || !this.statusFor(accountId).inferenceReady)
      throw new Error(this.statusFor(accountId).inferenceReason);
    return adapter;
  }
  disconnect(accountId: string): void {
    void this.shutdown(accountId).catch((error: Error) => this.options.log?.(error.message));
  }
  async shutdown(accountId: string): Promise<void> {
    this.generation++;
    this.authenticating.get(accountId)?.abort();
    const adapter = this.live.get(accountId);
    this.live.delete(accountId);
    this.states.delete(accountId);
    this.quotas.delete(accountId);
    await adapter?.shutdown();
  }
  disposeAll(): void {
    this.generation++;
    for (const controller of this.authenticating.values()) controller.abort();
    for (const adapter of this.live.values())
      void adapter.shutdown().catch((error: Error) => this.options.log?.(error.message));
    this.live.clear();
    this.states.clear();
    this.quotas.clear();
  }
}
