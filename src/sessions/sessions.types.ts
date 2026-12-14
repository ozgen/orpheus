import type {
  AgentPermissionOverride,
  EffectivePermissions,
} from '../permissions/agentPermissions.ts';
import type { ResponsePart } from '../providers/provider.contract.ts';
export interface SessionHistoryEntry {
  agentAlias?: string;
  responseParts?: ResponsePart[];
  taskId?: string;
  agentId: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  /** Set when this turn was delegated by another agent: the delegating agent's id. */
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

/** A prior attempt's terminal state, preserved verbatim when a task is retried so recovery data is never overwritten (T059). */
export interface TaskAttempt {
  status: SessionTask['status'];
  partialResult: string;
  responseParts?: ResponsePart[];
  error?: string;
  startedAt: string;
  finishedAt?: string;
}

export interface SessionTask {
  agentAlias?: string;
  responseParts?: ResponsePart[];
  id: string;
  agentId: string;
  parentTaskId?: string;
  /** Set when this task was delegated by another agent: the delegating agent's id (T059 retry provenance). */
  delegatedBy?: string;
  description: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled' | 'timedOut' | 'interrupted';
  startedAt: string;
  finishedAt?: string;
  partialResult: string;
  error?: string;
  /** Provider thread reference in use for this task, snapshotted for checkpoint purposes (T059). */
  threadRef?: string;
  /** Workspace this task actually ran against, snapshotted for checkpoint purposes (T059). */
  workspacePath?: string;
  /** Set only for a delegated task: the most restrictive effective permission this task may ever use, propagated through nested delegation (T042 Task layer). */
  permissionCeiling?: EffectivePermissions;
  /** Prior attempts' terminal state, pushed here before a retry resets the live fields (T059). */
  previousAttempts?: TaskAttempt[];
}
