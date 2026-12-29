import { directEdit, type ProfileEdit } from '../storage/profileEdits.ts';
import { delegationSecurity } from '../permissions/delegationAuthorization.ts';
import type { Storage } from '../storage/storage.types.ts';
import type { AccountStore } from '../accounts/accounts.ts';
import type { Agent } from './agents.types.ts';

export class AgentStore {
  beforeSecurityChange?: (id: string, reason: string) => Promise<() => void>;
  private readonly edit: ProfileEdit;
  private readonly storage: Storage;
  private readonly accounts: AccountStore;

  constructor(storage: Storage, accounts: AccountStore, edit: ProfileEdit = directEdit) {
    this.edit = edit;
    this.storage = storage;
    this.accounts = accounts;
  }

  async create(agent: Agent): Promise<void> {
    return this.edit(async () => {
      this.validateTimeout(agent);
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
    });
  }

  async update(agent: Agent): Promise<void> {
    return this.edit(async () => {
      this.validateTimeout(agent);
      const existing = await this.get(agent.id);
      if (!existing) throw new Error(`Unknown agent: ${agent.id}`);
      // Keep agents editable after account removal; validate only a changed binding.
      if (agent.accountId !== existing.accountId) {
        const account = await this.accounts.get(agent.accountId);
        if (!account) {
          throw new Error(
            `Cannot update agent "${agent.alias}": account ${agent.accountId} does not exist`,
          );
        }
      }
      const all = await this.list();
      if (all.some((a) => a.id !== agent.id && a.alias === agent.alias)) {
        throw new Error(`Agent alias already in use: ${agent.alias}`);
      }
      const release =
        JSON.stringify(delegationSecurity(existing)) !== JSON.stringify(delegationSecurity(agent))
          ? await this.beforeSecurityChange?.(agent.id, 'Agent security configuration changed')
          : undefined;
      try {
        await this.storage.write(`agents/${agent.id}`, agent);
      } finally {
        release?.();
      }
    });
  }

  async remove(id: string): Promise<void> {
    return this.edit(async () => {
      const release = await this.beforeSecurityChange?.(id, 'Agent removed');
      try {
        await this.storage.remove(`agents/${id}`);
      } finally {
        release?.();
      }
    });
  }

  async updateModel(
    id: string,
    model: string | undefined,
    reasoningEffort: string | undefined,
  ): Promise<void> {
    return this.edit(async () => {
      const agent = await this.get(id);
      if (!agent) throw new Error(`Unknown agent: ${id}`);
      const release =
        agent.model !== model || agent.reasoningEffort !== reasoningEffort
          ? await this.beforeSecurityChange?.(id, 'Agent model/reasoning changed')
          : undefined;
      try {
        await this.storage.write(`agents/${id}`, { ...agent, model, reasoningEffort });
      } finally {
        release?.();
      }
    });
  }

  private validateTimeout(agent: Agent): void {
    const seconds = agent.executionTimeoutSeconds;
    if (seconds !== undefined && (!Number.isFinite(seconds) || seconds < 0 || seconds > 2147483))
      throw new Error('Execution timeout must be between 0 and 2147483 seconds');
  }

  async validateBinding(agent: Agent): Promise<void> {
    const account = await this.accounts.get(agent.accountId);
    if (!account || account.provider !== agent.provider)
      throw new Error(
        `Account binding for @${agent.alias} is unavailable or has a different provider`,
      );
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
