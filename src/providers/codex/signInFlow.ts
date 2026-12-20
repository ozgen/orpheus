import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { signIn as defaultSignIn } from './codexAuth.ts';
import type { CodexTokens, SignInDeps, SignInOptions } from './codexAuth.ts';
import { CodexAdapter } from './codexAdapter.ts';
import type {
  Account,
  CodexAuthenticationMethod,
  NativeCodexIdentity,
} from '../../accounts/accounts.types.ts';
import type { AccountStore } from '../../accounts/accounts.ts';
import type { CodexCredentialStore } from '../../accounts/codexCredentialStore.ts';
import type { CodexAdapterRegistry } from './codexAdapterRegistry.ts';

export interface SignInFlowDeps {
  openExternal: (url: string) => Promise<void> | void;
  accounts: AccountStore;
  credentials: CodexCredentialStore;
  codexAdapters: CodexAdapterRegistry;
  randomId?: () => string;
  signIn?: (deps: SignInDeps, options: SignInOptions) => Promise<CodexTokens>;
  makeProbeAdapter?: () => CodexAdapter;
  chooseAuthenticationMethod?: () => Promise<CodexAuthenticationMethod | undefined>;
  nativeSignIn?: (
    accountId: string,
    expectedIdentity?: NativeCodexIdentity,
  ) => Promise<NativeCodexIdentity>;
}

// Save secrets first so account creation cannot leave an entry without credentials.
export async function performSignIn(
  deps: SignInFlowDeps,
  labelHint: string,
  authenticationMethod: CodexAuthenticationMethod = 'siwc',
): Promise<Account> {
  if (authenticationMethod === 'native') {
    const accountId = (deps.randomId ?? randomUUID)();
    if (await deps.accounts.get(accountId)) throw new Error('Account already exists');
    const identity = await (deps.nativeSignIn
      ? deps.nativeSignIn(accountId)
      : deps.codexAdapters.signInNative(accountId, deps.openExternal));
    try {
      const account: Account = {
        id: accountId,
        provider: 'codex',
        label: labelHint,
        credentialHandle: undefined,
        authenticationMethod: 'native',
        nativeIdentity: identity,
      };
      await deps.accounts.create(account);
      await deps.codexAdapters.ensureConnected(accountId);
      return account;
    } catch (error) {
      await deps.codexAdapters.logoutNative(accountId);
      await deps.accounts.remove(accountId);
      throw error;
    }
  }
  const signInFn = deps.signIn ?? defaultSignIn;
  const randomId = deps.randomId ?? randomUUID;

  const tokens = await signInFn(
    { openExternal: deps.openExternal },
    { extAgentHostId: await deps.credentials.getHostId(), agentNameHint: 'orpheus' },
  );

  const accountId = randomId();
  await deps.credentials.save(accountId, tokens);

  try {
    const account: Account = {
      id: accountId,
      provider: 'codex',
      label: labelHint,
      credentialHandle: undefined,
    };
    await deps.accounts.create(account);
    await deps.codexAdapters.ensureConnected(accountId);
    return account;
  } catch (err) {
    await deps.credentials.delete(accountId);
    await deps.accounts.remove(accountId);
    throw err;
  }
}

// Replace credentials only after identity and connection checks succeed.
// A failed reauthentication must preserve the existing credentials.
export async function performReauthentication(
  deps: SignInFlowDeps,
  accountId: string,
): Promise<void> {
  const account = await deps.accounts.get(accountId);
  if (!account) throw new Error(`Unknown account: ${accountId}`);
  if (account.provider !== 'codex')
    throw new Error('Codex reauthentication requires a Codex account');

  if (account.authenticationMethod === 'native') {
    if (!account.nativeIdentity) throw new Error('Native Codex account identity is missing');
    if (deps.nativeSignIn) await deps.nativeSignIn(accountId, account.nativeIdentity);
    else
      await deps.codexAdapters.signInNative(accountId, deps.openExternal, account.nativeIdentity);
    await deps.codexAdapters.ensureConnected(accountId);
    return;
  }

  const oldTokens = await deps.credentials.load(accountId);
  const signInFn = deps.signIn ?? defaultSignIn;
  const newTokens = await signInFn(
    { openExternal: deps.openExternal },
    { extAgentHostId: await deps.credentials.getHostId(), agentNameHint: 'orpheus' },
  );

  if (oldTokens?.subject && newTokens.subject && oldTokens.subject !== newTokens.subject) {
    throw new Error(
      "The newly authenticated ChatGPT account does not match this account's existing identity. Sign in with the same account, or add it as a new account instead.",
    );
  }

  // Probe in an isolated home to avoid changing the live account or its active sessions.
  const probeHome = await mkdtemp(join(tmpdir(), 'orpheus-reauth-probe-'));
  const probe = (deps.makeProbeAdapter ?? (() => new CodexAdapter()))();
  try {
    await probe.connect({ accessToken: newTokens.accessToken, codexHome: probeHome });
  } finally {
    probe.dispose();
    await rm(probeHome, { recursive: true, force: true });
  }

  await deps.credentials.save(accountId, newTokens);
  deps.codexAdapters.disconnect(accountId);
  await deps.codexAdapters.ensureConnected(accountId);
}
