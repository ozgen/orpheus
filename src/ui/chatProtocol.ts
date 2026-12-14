import type { PromptOptions } from '../providers/provider.contract.ts';
import type { ResponsePart } from '../providers/provider.contract.ts';
import type { SessionTask } from '../sessions/sessions.types.ts';
import type { SessionHistoryEntry } from '../sessions/sessions.types.ts';
import type { PendingApproval } from './approvalRegistry.ts';
import type { SessionSummary } from './historyState.ts';

export interface AccountSummary {
  id: string;
  label: string;
  connected: boolean;
}

export interface AgentSummary {
  model?: string;
  reasoningEffort?: string;
  id: string;
  alias: string;
  accountId: string;
  provider: 'codex';
  permissionMode?: PromptOptions['permissionMode'];
  permissionsOverridden?: boolean;
  networkAccess?: boolean;
  approvalPolicy?: 'untrusted' | 'on-request' | 'never';
}

export interface ChatRenderState {
  accounts: AccountSummary[];
  agents: AgentSummary[];
  history: SessionHistoryEntry[];
  tasks?: SessionTask[];
  workspacePath?: string;
  sessionId?: string;
  streaming?: { agentAlias: string; partialText: string; parts?: ResponsePart[] };
  busy?: boolean;
  activeAlias?: string;
  error?: string;
  warning?: string;
  /** Always an array, empty when none: simultaneous requests never overwrite each other. */
  pendingApprovals: PendingApproval[];
  /** 'history' shows the in-webview conversation list in place of the active chat. */
  view: 'chat' | 'history';
  /** Populated only while view === 'history': fetched on demand, not on every render. */
  sessions?: SessionSummary[];
  /** Human-readable label for the session's resolved workspace/repository context, or undefined when none. */
  workspaceLabel?: string;
  workspaceFree?: boolean;
}

/** Extension host -> webview. The webview always re-renders from a full state snapshot, never accumulates itself. */
export type HostMessage =
  | { type: 'state'; state: ChatRenderState }
  | { type: 'clipboardResult'; requestId: string; ok: boolean };

/** Webview -> extension host. */
export type WebviewMessage =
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
  | { type: 'submitPrompt'; agentAlias: string; text: string }
  | { type: 'cancel'; agentAlias: string }
  | { type: 'retryTask'; sessionId: string; taskId: string }
  | { type: 'composerAgentSelected'; agentAlias: string }
  | { type: 'requestSignIn' }
  | { type: 'configureAgent' }
  | { type: 'resolveApproval'; requestId: string; decision: string }
  | { type: 'openSession'; sessionId: string }
  | { type: 'backToChat' }
  | { type: 'renameSession'; sessionId: string }
  | { type: 'deleteSession'; sessionId: string }
  | { type: 'selectWorkspace' };
