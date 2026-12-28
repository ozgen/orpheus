import type { PromptSkill } from '../context/skills.ts';
import type {
  AgentPermissionOverride,
  EffectivePermissions,
} from '../permissions/agentPermissions.ts';
import type { ResponsePart, ContextUsage } from '../providers/provider.contract.ts';
import type { AttachmentRef } from './attachments.types.ts';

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
  // What was actually sent; 'user' entries only.
  attachments?: AttachmentRef[];
}

export interface Session {
  contextMode?: import('../context/conversation.ts').ContextMode;
  repositories?: import('../permissions/repositories.ts').Repository[];
  repositoryRevision?: string;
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
  plans?: CollaborationPlan[];
  // agentId -> attachments staged in the composer but not yet submitted. Host-persisted (not
  // webview-local) so cleanup always knows what's still referenced, across windows/restarts.
  draftAttachments?: Record<string, AttachmentRef[]>;
}

// dependsOn and the assignee drive startPlanExecution's dispatch order and delegation target.
export interface PlanTask {
  id: string; // local to the plan, e.g. "t1"; referenced by other tasks' dependsOn
  description: string;
  acceptanceCriteria: string;
  suggestedAssigneeAgentId?: string; // resolved from alias at propose/edit time; a suggestion only
  suggestedAssigneeAlias?: string; // display snapshot, never re-resolved for authority
  dependsOn?: string[]; // ids of other PlanTask entries in the same plan
}

export interface CollaborationPlan {
  id: string;
  objective: string;
  proposedByAgentId: string;
  proposedByAlias?: string;
  approvedAccounts?: Record<string, string>; // agent id to account at approval
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  tasks: PlanTask[];
  createdAt: string;
  revision: number; // bumped on every edit/decision; callers must pass the last-seen value
  decidedAt?: string;
  decisionReason?: string;
  dismissed?: boolean; // UI visibility only; a pending plan cannot be dismissed
  cancelledAt?: string; // kept separate from decidedAt/decisionReason, which stay as approved
  cancellationReason?: string;
  execution?: PlanExecutionState;
}

// Snapshot of a PlanTaskRun before a retry resets it, mirroring TaskAttempt.
export interface PlanTaskAttempt {
  status: PlanTaskRun['status'];
  sessionTaskId?: string;
  resultSummary?: string;
  startedAt?: string;
  finishedAt?: string;
}

export interface PlanTaskRun {
  status:
    'pending' | 'dispatching' | 'running' | 'completed' | 'failed' | 'interrupted' | 'cancelled';
  sessionTaskId?: string;
  resultSummary?: string;
  startedAt?: string;
  finishedAt?: string;
  previousAttempts?: PlanTaskAttempt[];
}

export interface PlanExecutionState {
  status: 'running' | 'pausing' | 'paused' | 'cancelling' | 'cancelled' | 'completed' | 'failed';
  taskRuns: Record<string, PlanTaskRun>; // keyed by PlanTask.id, one entry per task once started
  currentTaskId?: string;
  startedAt: string;
  finishedAt?: string;
}

// Preserved on retry so recovery data is not overwritten.
export interface TaskAttempt {
  status: SessionTask['status'];
  partialResult: string;
  responseParts?: ResponsePart[];
  error?: string;
  startedAt: string;
  finishedAt?: string;
  attachments?: AttachmentRef[];
}

export interface SessionTask {
  conversation?: import('../context/conversation.ts').ConversationSnapshot;
  takeover?: import('../orchestration/takeover.ts').TakeoverLink;
  failureReason?: import('../orchestration/takeover.ts').FailureReason;
  scopedRepositoryTurn?: boolean;
  repositoryRevision?: string;
  recipientAccountId?: string;
  reviewFor?: { agentId: string; accountId: string; threadRef: string };
  returnThreadRef?: string;
  skills?: PromptSkill[];
  delegationGrantId?: string;
  agentAlias?: string;
  responseParts?: ResponsePart[];
  id: string;
  agentId: string;
  parentTaskId?: string;
  // Delegating agent id, retained for retry authorization.
  delegatedBy?: string;
  description: string;
  // Never forwarded through delegation; carried forward unchanged on retry.
  attachments?: AttachmentRef[];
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
