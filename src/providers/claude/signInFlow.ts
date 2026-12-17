import { randomUUID } from 'node:crypto';
import type { Account } from '../../accounts/accounts.types.ts';
import type { AccountStore } from '../../accounts/accounts.ts';
import type { ClaudeAdapterRegistry } from './claudeAdapterRegistry.ts';

export async function createClaudeAccount(
  deps: { accounts: AccountStore; claudeAdapters: ClaudeAdapterRegistry },
  label: string,
): Promise<Account> {
  const id = randomUUID();
  const handle = await deps.claudeAdapters.prepareAccount(id);
  const account: Account = { id, provider: 'claude', label, credentialHandle: handle };
  await deps.accounts.create(account);
  return account;
}
