import { createHash } from 'node:crypto';
import { watchFile, unwatchFile } from 'node:fs';
import { join } from 'node:path';
import type { Account } from '../accounts/accounts.types.ts';
import type { Agent } from '../agents/agents.types.ts';
import { FileStorage } from './storage.ts';

type Snapshot = { accounts: Record<string, string>; agents: Record<string, string> };
const fingerprint = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');

export async function reconcileBindings(
  local: FileStorage,
  accounts: Account[],
  agents: Agent[],
  invalidateAccount: (id: string) => Promise<void>,
  invalidateAgent: (id: string) => Promise<void>,
) {
  const current: Snapshot = {
    accounts: Object.fromEntries(
      accounts.map((a) => [
        a.id,
        fingerprint([
          a.provider,
          a.authenticationMethod,
          a.nativeIdentity,
          a.credentialHandle,
          a.authRevision,
        ]),
      ]),
    ),
    agents: Object.fromEntries(agents.map((a) => [a.id, fingerprint([a.provider, a.accountId])])),
  };
  const old = await local.read<Snapshot>('bindings');
  if (old) {
    for (const [id, value] of Object.entries(old.accounts))
      if (current.accounts[id] !== value) await invalidateAccount(id);
    for (const [id, value] of Object.entries(old.agents))
      if (current.agents[id] !== value) await invalidateAgent(id);
  }
  if (JSON.stringify(old) !== JSON.stringify(current)) await local.write('bindings', current);
}

export function observeProfile(
  profile: string,
  refresh: () => Promise<void>,
  failed: (e: unknown) => void,
) {
  const marker = join(profile, 'profile-change.json');
  let pending = Promise.resolve();
  let disposed = false;
  const update = () => {
    pending = pending.then(() => (disposed ? undefined : refresh())).catch(failed);
  };
  watchFile(marker, { persistent: false, interval: 750 }, update);
  return {
    dispose() {
      disposed = true;
      unwatchFile(marker, update);
    },
  };
}
