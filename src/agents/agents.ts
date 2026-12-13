import type { Storage } from '../storage/storage.types.ts';
import type { AccountStore } from '../accounts/accounts.ts';
import type { Agent } from './agents.types.ts';

export class AgentStore {
  private readonly storage: Storage;
  private readonly accounts: AccountStore;

  constructor(storage: Storage, accounts: AccountStore) {
    this.storage = storage;
    this.accounts = accounts;
  }

  async create(agent: Agent): Promise<void> {
    const account = await this.accounts.get(agent.accountId);
    if (!account) {
      throw new Error(
        `Cannot create agent "${agent.alias}": account ${agent.accountId} does not exist`,
      );
    }
    const existing = await this.storage.read<Agent>(`agents/${agent.id}`);
    if (existing) throw new Error(`Agent already exists: ${agent.id}`);
    const all = await this.list();
    if (all.some((a) => a.alias === agent.alias)) {
      throw new Error(`Agent alias already in use: ${agent.alias}`);
    }
    await this.storage.write(`agents/${agent.id}`, agent);
  }

  async get(id: string): Promise<Agent | undefined> {
    return this.storage.read<Agent>(`agents/${id}`);
  }

  async resolve(alias: string): Promise<Agent> {
    const all = await this.list();
    const found = all.find((a) => a.alias === alias);
    if (!found) throw new Error(`Unknown agent alias: ${alias}`);
    return found;
  }

  async list(): Promise<Agent[]> {
    const ids = await this.storage.list('agents');
    const agents = await Promise.all(ids.map((id) => this.get(id)));
    return agents.filter((a): a is Agent => a !== undefined);
  }
}
