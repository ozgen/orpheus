import type { AgentDetail } from './managementProtocol.ts';

/** Pure client-side pre-validation — server-side AgentStore.create/update remains the real enforcement. */
export function isAliasTaken(
  agents: Pick<AgentDetail, 'id' | 'alias'>[],
  alias: string,
  excludingId?: string,
): boolean {
  return agents.some((a) => a.id !== excludingId && a.alias === alias);
}

export interface AgentDraft {
  alias: string;
  accountId: string;
}

export function isFormValid(draft: AgentDraft): boolean {
  return draft.alias.trim().length > 0 && draft.accountId.trim().length > 0;
}
