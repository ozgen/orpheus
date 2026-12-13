import type { Session } from '../sessions/sessions.types.ts';
import type { Agent } from '../agents/agents.types.ts';

export interface SessionSummary {
  id: string;
  title: string;
  lastActivity: string;
  participantAliases: string[];
}

function deriveTitle(session: Session): string {
  if (session.title) return session.title;
  const firstUserMessage = session.history.find((entry) => entry.role === 'user')?.content;
  if (firstUserMessage) return firstUserMessage.slice(0, 80);
  return 'New conversation';
}

/** Pure, no vscode import — unit-tested directly. */
export function summarizeSession(session: Session, agents: Agent[]): SessionSummary {
  const lastEntry = session.history[session.history.length - 1];
  return {
    id: session.id,
    title: deriveTitle(session),
    lastActivity: lastEntry?.timestamp ?? session.history[0]?.timestamp ?? '',
    participantAliases: session.participatingAgentIds
      .map((agentId) => agents.find((a) => a.id === agentId)?.alias)
      .filter((alias): alias is string => Boolean(alias)),
  };
}

export function sortByRecentActivity(summaries: SessionSummary[]): SessionSummary[] {
  return [...summaries].sort((a, b) => {
    if (!a.lastActivity) return 1;
    if (!b.lastActivity) return -1;
    return b.lastActivity.localeCompare(a.lastActivity);
  });
}

export function filterBySearch(summaries: SessionSummary[], query: string): SessionSummary[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return summaries;
  return summaries.filter((s) => s.title.toLowerCase().includes(needle));
}
