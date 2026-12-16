import type {
  AgentPermissionOverride,
  EffectivePermissions,
} from '../permissions/agentPermissions.ts';
import type { ResponsePart, ContextUsage } from '../providers/provider.contract.ts';

// Identity-stamped so stale telemetry (thread replaced, model changed) is never shown.
export interface StoredContextUsage extends ContextUsage {
  threadRef: string;
  model?: string;
}

export interface SessionHistoryEntry {
  agentAlias?: string;
  responseParts?: ResponsePart[];
  taskId?: string;
  queuedTaskId?: string;
  steered?: boolean;
  agentId: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  // Delegating agent id, when this turn is a handoff.
  delegatedBy?: string;
}

export interface Session {
  agentPermissions?: Record<string, AgentPermissionOverride>;
  id: string;
  // Falls back to the first user message when absent.
  title?: string;
  workspacePath?: string | null;
  participatingAgentIds: string[];
  /** agentId -> provider-native thread reference */
  providerThreadRefs: Record<string, string>;
  history: SessionHistoryEntry[];
  tasks?: SessionTask[];
  queuePaused?: Record<string, boolean>;
  nextQueueOrder?: number;
  /** agentId -> last known context usage for that agent's own thread */
  contextUsage?: Record<string, StoredContextUsage>;
}

// Preserved on retry so recovery data is not overwritten.
export interface TaskAttempt {
  status: SessionTask['status'];
  partialResult: string;
  responseParts?: ResponsePart[];
  error?: string;
  startedAt: string;
  finishedAt?: string;
}

export interface SessionTask {
  delegationGrantId?: string;
  agentAlias?: string;
  responseParts?: ResponsePart[];
  id: string;
  agentId: string;
  parentTaskId?: string;
  // Delegating agent id, retained for retry authorization.
  delegatedBy?: string;
  description: string;
  queueOrder?: number;
  steering?: { state: 'pending' | 'uncertain' | 'accepted'; taskId: string; turnId: string };
  dismissed?: boolean;
  status:
    | 'queued'
    | 'dispatching'
    | 'running'
    | 'completed'
    | 'failed'
    | 'cancelled'
    | 'timedOut'
    | 'interrupted';
  startedAt: string;
  finishedAt?: string;
  partialResult: string;
  error?: string;
  // Snapshot for task recovery.
  threadRef?: string;
  // Snapshot for task recovery.
  workspacePath?: string;
  // Inherited permission ceiling; nested delegation may only narrow it.
  permissionCeiling?: EffectivePermissions;
  // Terminal states preserved before a retry resets the live fields.
  previousAttempts?: TaskAttempt[];
}
