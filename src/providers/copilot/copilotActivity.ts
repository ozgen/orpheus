import type { ExecutionActivity } from '../provider.contract.ts';

// Maps Copilot SDK tool events to Orpheus's shared activity shape.
// Mirrors codexActivity.ts's role for the Codex adapter.
export function copilotActivity(
  kind: 'start' | 'complete',
  data: {
    toolCallId?: string;
    toolName?: string;
    toolTitle?: string;
    arguments?: unknown;
    error?: { message: string };
  },
  startedAtMs?: number,
  completedAtMs?: number,
): ExecutionActivity | undefined {
  const id = data.toolCallId;
  if (!id) return undefined;
  return {
    type: 'activity',
    id,
    kind: data.toolName ?? 'tool',
    title: data.toolTitle ?? data.toolName ?? 'Tool call',
    status: kind === 'complete' ? (data.error ? 'failed' : 'completed') : 'inProgress',
    detail: data.error?.message,
    startedAt: startedAtMs,
    completedAt: completedAtMs,
  };
}
