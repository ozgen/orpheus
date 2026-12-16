import type { Storage } from '../storage/storage.types.ts';
import type { Account } from './accounts.types.ts';

export class AccountStore {
  beforeSecurityChange?: (id: string, reason: string) => Promise<() => void>;
  private readonly storage: Storage;

  constructor(storage: Storage) {
    this.storage = storage;
  }

  async create(account: Account): Promise<void> {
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
    const release = await this.beforeSecurityChange?.(id, 'Account removed');
    try {
      await this.storage.remove(`accounts/${id}`);
    } finally {
      release?.();
    }
  }

  async rename(id: string, label: string): Promise<void> {
    const existing = await this.get(id);
    if (!existing) throw new Error(`Unknown account: ${id}`);
    await this.storage.write(`accounts/${id}`, { ...existing, label });
  }
}
