import { randomUUID } from 'node:crypto';
import { directEdit, type ProfileEdit } from '../storage/profileEdits.ts';
import type { Storage } from '../storage/storage.types.ts';
import type { Account, NativeCodexIdentity } from './accounts.types.ts';
import { ANTIGRAVITY_SINGLE_ACCOUNT_REASON } from './accounts.types.ts';

export class AccountStore {
  beforeSecurityChange?: (id: string, reason: string) => Promise<() => void>;
  private readonly edit: ProfileEdit;
  private readonly storage: Storage;
  private antigravityCreation: Promise<void> = Promise.resolve();

  constructor(storage: Storage, edit: ProfileEdit = directEdit) {
    this.edit = edit;
    this.storage = storage;
  }

  async create(account: Account): Promise<void> {
    return this.edit(async () => {
      if (account.provider === 'antigravity') {
        const work = this.antigravityCreation.then(async () => {
          if ((await this.list()).some((entry) => entry.provider === 'antigravity'))
            throw new Error(ANTIGRAVITY_SINGLE_ACCOUNT_REASON);
          await this.createRecord(account);
        });
        this.antigravityCreation = work.catch(() => {});
        return work;
      }
      return this.createRecord(account);
    });
  }

  private async createRecord(account: Account): Promise<void> {
    const existing = await this.storage.read<Account>(`accounts/${account.id}`);
    if (existing) throw new Error(`Account already exists: ${account.id}`);
    await this.storage.write(`accounts/${account.id}`, account);
  }

  async get(id: string): Promise<Account | undefined> {
    return this.storage.read<Account>(`accounts/${id}`);
  }

  async list(): Promise<Account[]> {
    const ids = await this.storage.list('accounts');
    const accounts = await Promise.all(ids.map((id) => this.get(id)));
    return accounts.filter((a): a is Account => a !== undefined);
  }

  async remove(id: string): Promise<void> {
    return this.edit(async () => {
      const release = await this.beforeSecurityChange?.(id, 'Account removed');
      try {
        await this.storage.remove(`accounts/${id}`);
      } finally {
        release?.();
      }
    });
  }

  async authenticationChanged(id: string): Promise<void> {
    await this.edit(async () => {
      const existing = await this.get(id);
      if (existing)
        await this.storage.write('accounts/' + id, { ...existing, authRevision: randomUUID() });
    });
  }

  async rename(id: string, label: string): Promise<void> {
    return this.edit(async () => {
      const existing = await this.get(id);
      if (!existing) throw new Error(`Unknown account: ${id}`);
      await this.storage.write(`accounts/${id}`, { ...existing, label });
    });
  }

  async updateCredentialHandle(id: string, credentialHandle: unknown): Promise<void> {
    return this.edit(async () => {
      const release = await this.beforeSecurityChange?.(id, 'Native account binding changed');
      try {
        const account = await this.get(id);
        if (!account) throw new Error('Unknown account');
        await this.storage.write(`accounts/${id}`, { ...account, credentialHandle });
      } finally {
        release?.();
      }
    });
  }

  // Migrates an existing Codex account from SIWC to native authentication in place: same id,
  // label, agent assignments and conversation history. Never touches the stored SIWC
  // credential — that is removed only through the ordinary account-removal path, if at all.
  async migrateCodexToNative(id: string, nativeIdentity: NativeCodexIdentity): Promise<void> {
    return this.edit(async () => {
      const release = await this.beforeSecurityChange?.(
        id,
        'Codex account migrated from SIWC to native authentication',
      );
      try {
        const account = await this.get(id);
        if (!account) throw new Error('Unknown account');
        if (account.provider !== 'codex')
          throw new Error('Only Codex accounts can migrate to native authentication');
        await this.storage.write(`accounts/${id}`, {
          ...account,
          authenticationMethod: 'native',
          nativeIdentity,
        });
      } finally {
        release?.();
      }
    });
  }
}
