import { applyResponseEvent, responseText } from '../sessions/responseParts.ts';
import type { StreamEvent } from '../providers/provider.contract.ts';
import type { ChatRenderState } from './chatProtocol.ts';

/**
 * Pure reducer applying one StreamEvent from Orchestration.handlePrompt to
 * the render state the webview will re-render from. No vscode import, no
 * DOM — the webview itself only ever renders a full ChatRenderState it's
 * handed, it never accumulates deltas on its own.
 */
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

/**
 * Appends a not-yet-persisted echo of the just-submitted user message to a
 * freshly-built state, so the webview can show it immediately — before the
 * (slow) provider round trip — without a second source of truth. The next
 * authoritative `buildBaseState()` always fully replaces this (chat.js
 * replaces its whole rendered list every state post), so it can never
 * coexist as a duplicate.
 */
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
