import type { ContextUsage } from '../providers/provider.contract.ts';
import type { Session } from './sessions.types.ts';

// Stale telemetry (thread replaced, model changed) is excluded, never shown as current.
export function liveContextUsage(
  session: Session,
  agentId: string,
  currentModel: string | undefined,
): ContextUsage | undefined {
  const stored = session.contextUsage?.[agentId];
  if (!stored) return undefined;
  if (stored.threadRef !== session.providerThreadRefs[agentId]) return undefined;
  if (stored.model !== currentModel) return undefined;
  const { totalTokens, modelContextWindow, observedAt } = stored;
  return { totalTokens, modelContextWindow, observedAt };
}
