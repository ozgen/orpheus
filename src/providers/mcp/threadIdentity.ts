import type { AgentStore } from '../../agents/agents.ts';
import type { SessionStore } from '../../sessions/sessions.ts';

export interface ResolvedThreadIdentity {
  agentId: string;
  agentAlias?: string;
  sessionId: string;
  threadId: string;
}

// Require a server-asserted threadId, scoped to the authenticated account.
// Return all matches so callers can reject ambiguous identity.
export async function resolveThreadIdentity(
  agents: AgentStore,
  sessions: SessionStore,
  accountId: string,
  threadId: string | undefined,
): Promise<ResolvedThreadIdentity[]> {
  if (!threadId) return [];
  const [allAgents, allSessions] = await Promise.all([agents.list(), sessions.list()]);
  const accountAgentIds = new Set(
    allAgents.filter((a) => a.accountId === accountId).map((a) => a.id),
  );
  const matches: ResolvedThreadIdentity[] = [];
  for (const session of allSessions) {
    for (const [agentId, ref] of Object.entries(session.providerThreadRefs)) {
      if (ref === threadId && accountAgentIds.has(agentId)) {
        const agent = allAgents.find((a) => a.id === agentId);
        matches.push({ agentId, agentAlias: agent?.alias, sessionId: session.id, threadId });
      }
    }
  }
  return matches;
}
