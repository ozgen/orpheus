import { unifiedChangeCounts, contentLineCount } from '../changeCounts.ts';
import type { ProviderFileChange, ExecutionActivity } from '../provider.contract.ts';

function activityDescription(item: Record<string, unknown>, fallback: string): string {
  if (item.type === 'commandExecution' && Array.isArray(item.commandActions)) {
    const action = item.commandActions[0] as
      { type?: string; name?: string; query?: string; path?: string } | undefined;
    if (action?.type === 'read' && action.name) return `Read ${action.name.split(/[\\/]/).at(-1)}`;
    if (action?.type === 'listFiles')
      return action.path
        ? `List ${action.path.split(/[\\/]/).filter(Boolean).at(-1)}`
        : 'List files';
    if (action?.type === 'search') return action.query ? `Search: ${action.query}` : 'Search files';
  }
  if (item.type === 'fileChange' && Array.isArray(item.changes) && item.changes.length === 1) {
    const change = item.changes[0] as { path?: string };
    if (change.path) return `Change ${change.path.split(/[\\/]/).at(-1)}`;
  }
  if (item.type === 'dynamicToolCall' && item.tool === 'delegate_to_agent') {
    const args = item.arguments as { alias?: unknown } | null;
    if (typeof args?.alias === 'string') return `Delegate to @${args.alias}`;
  }
  return typeof item.tool === 'string' ? `${fallback}: ${item.tool}` : fallback;
}

export function codexActivity(
  item: Record<string, unknown>,
  startedAt?: number,
  completedAt?: number,
): ExecutionActivity | undefined {
  if (typeof item.id !== 'string' || typeof item.type !== 'string') return undefined;
  const title = (
    {
      commandExecution: 'Command',
      fileChange: 'File changes',
      mcpToolCall: 'Tool',
      dynamicToolCall: 'Orpheus tool',
      collabAgentToolCall: 'Native Codex agent activity',
      // No client-correlation field exists for compaction; manual vs automatic is
      // never distinguished (would require guessing).
      contextCompaction: 'Context compaction',
    } as Record<string, string>
  )[item.type];
  if (!title) return undefined;
  const activity: ExecutionActivity = {
    type: 'activity',
    id: item.id,
    kind: item.type,
    title: activityDescription(item, title),
    status:
      typeof item.status === 'string'
        ? item.status
        : completedAt !== undefined
          ? 'completed'
          : 'inProgress',
  };
  if (item.type === 'fileChange' && Array.isArray(item.changes)) {
    activity.changes = item.changes.flatMap((entry: unknown): ProviderFileChange[] => {
      if (!entry || typeof entry !== 'object') return [];
      const change = entry as {
        path?: unknown;
        diff?: unknown;
        kind?: { type?: unknown; move_path?: unknown };
      };
      if (
        typeof change.path !== 'string' ||
        typeof change.diff !== 'string' ||
        !['add', 'delete', 'update'].includes(String(change.kind?.type))
      )
        return [];
      const kind = change.kind!.type as ProviderFileChange['kind'];
      const counts =
        kind === 'update'
          ? unifiedChangeCounts(change.diff)
          : {
              additions: kind === 'add' ? contentLineCount(change.diff) : 0,
              deletions: kind === 'delete' ? contentLineCount(change.diff) : 0,
            };
      return [
        {
          path: change.path,
          diff: change.diff,
          kind,
          ...(typeof change.kind?.move_path === 'string'
            ? { movePath: change.kind.move_path }
            : {}),
          ...counts,
        },
      ];
    });
  }
  if (typeof item.command === 'string') activity.command = item.command;
  if (typeof item.cwd === 'string') activity.cwd = item.cwd;
  if (typeof item.aggregatedOutput === 'string') activity.output = item.aggregatedOutput;
  const detail = Object.fromEntries(
    ['arguments', 'server', 'environmentId', 'exitCode', 'error', 'result', 'contentItems']
      .filter((key) => item[key] != null)
      .map((key) => [key, item[key]]),
  );
  if (Object.keys(detail).length) activity.detail = JSON.stringify(detail, null, 2);
  if (typeof item.startedAtMs === 'number' || startedAt !== undefined)
    activity.startedAt = typeof item.startedAtMs === 'number' ? item.startedAtMs : startedAt;
  if (typeof item.completedAtMs === 'number' || completedAt !== undefined)
    activity.completedAt =
      typeof item.completedAtMs === 'number' ? item.completedAtMs : completedAt;
  if (typeof item.durationMs === 'number') activity.durationMs = item.durationMs;
  return activity;
}
