import { randomUUID } from 'node:crypto';
import type { Account } from '../../accounts/accounts.types.ts';
import type { AccountStore } from '../../accounts/accounts.ts';
import type { CopilotAdapterRegistry } from './copilotAdapterRegistry.ts';

export interface CopilotSignInFlowDeps {
  accounts: AccountStore;
  copilotAdapters: CopilotAdapterRegistry;
  onDeviceCode: (url: string, code: string) => void;
  randomId?: () => string;
  signal?: AbortSignal;
}

// Mirrors providers/codex/signInFlow.ts's performSignIn shape, but Copilot has no
// Orpheus-managed credential to save: the isolated home itself (written by the CLI's
// own `copilot login`) is the credential, owned entirely by CopilotAdapterRegistry.
export async function performCopilotSignIn(
  deps: CopilotSignInFlowDeps,
  labelHint: string,
): Promise<Account> {
  const randomId = deps.randomId ?? randomUUID;
  const accountId = randomId();
  const { username } = await deps.copilotAdapters.signIn(accountId, deps.onDeviceCode, deps.signal);
  try {
    const account: Account = {
      id: accountId,
      provider: 'copilot',
      label: labelHint || `GitHub (${username})`,
      credentialHandle: undefined,
    };
    await deps.accounts.create(account);
    await deps.copilotAdapters.ensureConnected(accountId);
    return account;
  } catch (error) {
    await deps.copilotAdapters.removeAccount(accountId);
    await deps.accounts.remove(accountId).catch(() => {});
    throw error;
  }
}
