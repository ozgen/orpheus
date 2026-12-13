export interface SessionHistoryEntry {
  agentId: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

export interface Session {
  id: string;
  participatingAgentIds: string[];
  /** agentId -> provider-native thread reference */
  providerThreadRefs: Record<string, string>;
  history: SessionHistoryEntry[];
}
