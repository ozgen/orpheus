import type { AgentPermissionOverride } from '../permissions/agentPermissions.ts';
import type { ResponsePart } from '../providers/provider.contract.ts';
export interface SessionHistoryEntry {
  agentAlias?: string;
  responseParts?: ResponsePart[];
  taskId?: string;
  agentId: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  /** Set when this turn was delegated by another agent — the delegating agent's id. */
  delegatedBy?: string;
}

export interface Session {
  agentPermissions?: Record<string, AgentPermissionOverride>;
  id: string;
  /** User-set title, if renamed. Falls back to a derived title (first user message) when absent. */
  title?: string;
  /** Resolved/selected working directory for this conversation's provider turns. Undefined = general conversation, no repository operations. */
  workspacePath?: string | null;
  participatingAgentIds: string[];
  /** agentId -> provider-native thread reference */
  providerThreadRefs: Record<string, string>;
  history: SessionHistoryEntry[];
  tasks?: SessionTask[];
}

export interface SessionTask {
  agentAlias?: string;
  responseParts?: ResponsePart[];
  id: string;
  agentId: string;
  parentTaskId?: string;
  description: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled' | 'timedOut' | 'interrupted';
  startedAt: string;
  finishedAt?: string;
  partialResult: string;
  error?: string;
}
