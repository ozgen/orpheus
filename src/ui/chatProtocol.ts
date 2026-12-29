import type { SkillChoice, SkillSummary } from '../context/skills.ts';
import type { DiscussionQuote } from '../context/discussion.ts';
import type { PromptOptions } from '../providers/provider.contract.ts';
import type { ResponsePart, ContextUsage } from '../providers/provider.contract.ts';
import type { ProviderId } from '../accounts/accounts.types.ts';
import type { SessionTask, CollaborationPlan } from '../sessions/sessions.types.ts';
import type { SessionHistoryEntry } from '../sessions/sessions.types.ts';
import type { AttachmentRef } from '../sessions/attachments.types.ts';
import type { PendingApproval } from './approvalRegistry.ts';
import type { SessionSummary } from './historyState.ts';
import type { PlanPreview, PlanTaskInput } from '../orchestration/orchestration.ts';

export interface AccountSummary {
  id: string;
  label: string;
  connected: boolean;
}

export interface AgentSummary {
  repositoryAccess?: string;
  checkingAccount?: boolean;
  executionBlockedReason?: string;
  model?: string;
  reasoningEffort?: string;
  id: string;
  alias: string;
  accountId: string;
  provider: ProviderId;
  permissionMode?: PromptOptions['permissionMode'];
  permissionsOverridden?: boolean;
  networkAccess?: boolean;
  approvalPolicy?: 'untrusted' | 'on-request' | 'never';
  attachmentSupport?: { images: boolean; text: boolean };
}

export interface ChatRenderState {
  contextMode?: import('../context/conversation.ts').ContextMode;
  contextMessages?: import('../context/conversation.ts').ContextMessage[];
  recentCount?: number;
  contextLimit?: number;
  handover?: import('./takeovers.ts').HandoverDraft;
  takeoverTasks?: string[];
  claudeAvailable?: boolean;
  antigravityAvailable?: boolean;
  accounts: AccountSummary[];
  agents: AgentSummary[];
  history: SessionHistoryEntry[];
  tasks?: SessionTask[];
  queuePaused?: Record<string, boolean>;
  defaultSubmitMode?: 'queue' | 'steer';
  agentExecution?: Record<string, { taskId: string; turnId?: string; canSteer: boolean }>;
  activeAgentId?: string;
  activeTaskId?: string;
  activeTurnId?: string;
  canSteer?: boolean;
  // agentId -> current context usage; absent means unavailable or stale, never fabricated.
  contextUsage?: Record<string, ContextUsage>;
  workspacePath?: string;
  sessionId?: string;
  streaming?: { agentAlias: string; partialText: string; parts?: ResponsePart[] };
  busy?: boolean;
  activeAlias?: string;
  error?: string;
  warning?: string;
  questions?: import('./questions.ts').QuestionCard[];
  pendingApprovals: PendingApproval[];
  plans?: CollaborationPlan[];
  // Fetched on demand when a pending plan card is opened.
  planPreview?: PlanPreview | { error: string };
  planPreviewToken?: number;
  view: 'chat' | 'history';
  // Fetched on demand while viewing history.
  sessions?: SessionSummary[];
  repositoryCount?: number;
  workspaceLabel?: string;
  workspaceFree?: boolean;
  // agentId -> attachments staged in the composer but not yet submitted (host-persisted).
  draftAttachments?: Record<string, AttachmentRef[]>;
}

// Full snapshots establish a baseline. Each sequenced update replaces one running response.
export type HostMessage =
  | { type: 'historyPreview'; previewId: string; messages: { speaker: string; text: string }[] }
  | { type: 'skillList'; skills: SkillSummary[] }
  | { type: 'skillPreview'; name: string; digest: string; instructions: string }
  | { type: 'state'; state: ChatRenderState; sequence?: number }
  | {
      type: 'responseUpdate';
      sequence: number;
      sessionId: string;
      taskId: string;
      startedAt: string;
      parts: ResponsePart[];
    }
  | { type: 'promptAccepted'; requestId: string }
  | { type: 'clipboardResult'; requestId: string; ok: boolean }
  | { type: 'attachmentAdded'; requestId?: string; attachment: AttachmentRef }
  | { type: 'attachmentRejected'; requestId?: string; name: string; reason: string };

export type WebviewMessage =
  | { type: 'configureFallback'; sessionId: string }
  | { type: 'takeoverTask'; sessionId: string; taskId: string }
  | { type: 'sendHandover'; sessionId: string; id: string; text?: string }
  | import('./questions.ts').QuestionAction
  | {
      type: 'setContextMode';
      sessionId: string;
      mode: import('../context/conversation.ts').ContextMode;
    }
  | { type: 'listSkills' }
  | { type: 'previewSkill'; choice: SkillChoice }
  | { type: 'ready' }
  | {
      type: 'openChangeDiff';
      sessionId: string;
      taskId: string;
      activityId: string;
      fileIndex: number;
    }
  | { type: 'openFile'; sessionId: string; reference: string }
  | { type: 'openExternal'; url: string }
  | { type: 'copyCode' | 'copyResponse'; text: string; requestId?: string }
  | { type: 'configurePermissions'; agentAlias: string; sessionId: string }
  | { type: 'configureModel'; agentAlias: string; control: 'model' | 'reasoning' }
  | { type: 'newChat' }
  | { type: 'history' }
  | { type: 'settings' }
  | {
      type: 'submitPrompt';
      agentAlias: string;
      text: string;
      sessionId?: string;
      agentId?: string;
      mode?: 'queue' | 'steer';
      taskId?: string;
      turnId?: string;
      requestId?: string;
      attachmentIds?: string[];
      skills?: SkillChoice[];
      skillAccountId?: string;
      discussion?: DiscussionQuote;
      contextSelection?: import('../context/conversation.ts').ContextSelection;
    }
  | {
      type: 'queueAction';
      sessionId: string;
      agentId: string;
      action: 'edit' | 'remove' | 'reorder' | 'pause' | 'resume' | 'steer' | 'run';
      taskId?: string;
      turnId?: string;
      ids?: string[];
      text?: string;
      attachments?: AttachmentRef[];
    }
  | { type: 'attachFiles'; sessionId: string; agentId: string }
  | {
      type: 'addAttachment';
      requestId: string;
      sessionId: string;
      agentId: string;
      name: string;
      mimeType: string;
      sizeBytes: number;
      dataBase64: string;
    }
  | { type: 'removeDraftAttachment'; sessionId: string; agentId: string; id: string }
  | { type: 'cancel'; agentAlias: string; sessionId?: string; agentId?: string; taskId?: string }
  | { type: 'retryTask'; sessionId: string; taskId: string }
  | { type: 'composerAgentSelected'; agentAlias: string }
  | { type: 'requestSignIn' }
  | { type: 'configureAgent' }
  | { type: 'resolveApproval'; requestId: string; decision: string }
  | {
      type: 'previewSession' | 'continuePreview' | 'renamePreview' | 'deletePreview';
      previewId: string;
    }
  | { type: 'openSession'; sessionId: string }
  | { type: 'backToChat' }
  | { type: 'renameSession'; sessionId: string }
  | { type: 'deleteSession'; sessionId: string }
  | { type: 'manageRepositories'; sessionId: string }
  | { type: 'selectWorkspace' }
  | { type: 'showContextUsageDetail'; agentAlias: string }
  | { type: 'previewPlan'; sessionId: string; planId: string; token: number }
  | {
      type: 'decidePlan';
      sessionId: string;
      planId: string;
      revision: number;
      decision: 'approved' | 'rejected';
      reason?: string;
    }
  | {
      type: 'editPlan';
      sessionId: string;
      planId: string;
      revision: number;
      objective?: string;
      tasks: PlanTaskInput[];
    }
  | { type: 'dismissPlan'; sessionId: string; planId: string; dismissed: boolean }
  | { type: 'cancelPlan'; sessionId: string; planId: string; revision: number }
  | {
      type: 'startPlanExecution';
      sessionId: string;
      planId: string;
      retryInterruptedTaskId?: string;
    }
  | { type: 'pausePlanExecution'; sessionId: string; planId: string }
  | { type: 'cancelPlanExecution'; sessionId: string; planId: string };
