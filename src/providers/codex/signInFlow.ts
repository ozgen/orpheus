import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { signIn as defaultSignIn } from './codexAuth.ts';
import type { CodexTokens, SignInDeps, SignInOptions } from './codexAuth.ts';
import { CodexAdapter } from './codexAdapter.ts';
import type { Account } from '../../accounts/accounts.types.ts';
import type { AccountStore } from '../../accounts/accounts.ts';
import type { CodexCredentialStore } from '../../accounts/codexCredentialStore.ts';
import type { CodexAdapterRegistry } from './codexAdapterRegistry.ts';

export interface SignInFlowDeps {
  openExternal: (url: string) => Promise<void> | void;
  accounts: AccountStore;
  credentials: CodexCredentialStore;
  codexAdapters: CodexAdapterRegistry;
  /** Injectable for tests; defaults to node:crypto randomUUID. */
  randomId?: () => string;
  /** Injectable for tests; defaults to the real codexAuth.signIn OAuth/PKCE flow. */
  signIn?: (deps: SignInDeps, options: SignInOptions) => Promise<CodexTokens>;
  /** Injectable for tests; defaults to a real `new CodexAdapter()` used only to probe new credentials. */
  makeProbeAdapter?: () => CodexAdapter;
}

/**
 * Runs the full SIWC sign-in, then records the result: tokens are saved
 * before the account is created, so a failure partway through leaves at most
 * orphaned secret-storage tokens (cleaned up below) rather than an account
 * entry with no usable credentials behind it.
 */
export async function performSignIn(deps: SignInFlowDeps, labelHint: string): Promise<Account> {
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

/**
 * Re-runs SIWC sign-in for an EXISTING account, replacing its stored
 * credentials only after verifying (a) the newly authenticated identity
 * matches the account's existing identity (never silently swap which
 * ChatGPT account backs an existing Orpheus account) and (b) the new
 * credentials actually connect. Old credentials are left untouched until
 * both checks pass, so a partial failure never corrupts the existing
 * account.
 */
export async function performReauthentication(
  deps: SignInFlowDeps,
  accountId: string,
): Promise<void> {
  const account = await deps.accounts.get(accountId);
  if (!account) throw new Error(`Unknown account: ${accountId}`);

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

  // Validate the new tokens actually connect BEFORE persisting anything, using
  // a disposable isolated home so this probe never touches the account's live
  // runtime home or an active session.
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
