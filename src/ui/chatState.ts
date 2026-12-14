import { applyResponseEvent, responseText } from '../sessions/responseParts.ts';
import type { StreamEvent } from '../providers/provider.contract.ts';
import type { ChatRenderState } from './chatProtocol.ts';

export function applyStreamEvent(
  state: ChatRenderState,
  agentAlias: string,
  event: StreamEvent,
): ChatRenderState {
  if (
    event.type === 'delta' ||
    event.type === 'message' ||
    event.type === 'activity' ||
    event.type === 'activityOutput'
  ) {
    const prior = state.streaming?.agentAlias === agentAlias ? state.streaming : undefined;
    const parts = applyResponseEvent(prior?.parts ?? [], event);
    return {
      ...state,
      streaming: { agentAlias, partialText: responseText(parts), parts },
      error: undefined,
    };
  }
  if (event.type === 'done') {
    return { ...state, streaming: undefined };
  }
  return { ...state, streaming: undefined, error: event.message };
}

// The next full state snapshot replaces this optimistic echo to prevent duplicates.
export function appendOptimisticUserMessage(
  state: ChatRenderState,
  agentId: string,
  text: string,
): ChatRenderState {
  return {
    ...state,
    busy: true,
    history: [
      ...state.history,
      { agentId, role: 'user', content: text, timestamp: new Date().toISOString() },
    ],
  };
}
