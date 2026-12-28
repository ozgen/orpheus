import { createHash } from 'node:crypto';
import { realpathSync, statSync } from 'node:fs';
import type { Agent } from '../agents/agents.types.ts';
import { delegationSecurity } from '../permissions/delegationAuthorization.ts';
import { effectiveAgentPermissions, narrowPermissions } from '../permissions/agentPermissions.ts';
import type { Session, SessionTask } from '../sessions/sessions.types.ts';

export interface TakeoverLink {
  sourceId: string;
  from: string;
  visited: string[];
  automatic: boolean;
}
export interface TakeoverRequest {
  link: TakeoverLink;
  source: SessionTask;
  validate: () => Promise<void>;
}
export type FailureReason = 'quota' | 'outage';
export function fallbackReason(message: string): FailureReason | undefined {
  const detail = message.trim().replace(/^Codex app-server error -?\d+: /, '');
  if (
    /^(?:you(?:'ve| have) (?:hit|reached) (?:your )?(?:usage |rate )?limit|usage limit (?:reached|exceeded)|rate limit (?:reached|exceeded)|quota (?:exceeded|exhausted)|insufficient_quota|(?:http |api error: )?429\b)/i.test(
      detail,
    )
  )
    return 'quota';
  if (
    /^(?:(?:http |api error: )?50[234]\b|service (?:temporarily )?unavailable|server overloaded|provider unavailable)/i.test(
      detail,
    )
  )
    return 'outage';
}
export function workspaceKey(path: string) {
  const root = realpathSync(path);
  const info = statSync(root, { bigint: true });
  return createHash('sha256')
    .update(JSON.stringify([root, String(info.dev), String(info.ino), String(info.birthtimeNs)]))
    .digest('hex');
}
export function agentKey(agent: Agent, session: Session, identity: unknown) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        agent.alias,
        delegationSecurity(agent),
        identity,
        session.agentPermissions?.[agent.id] ?? null,
      ]),
    )
    .digest('hex');
}
export function eligibleSource(session: Session, task: SessionTask) {
  return (
    ['failed', 'timedOut', 'interrupted'].includes(task.status) &&
    !task.dismissed &&
    !task.steering &&
    (!task.delegatedBy || !!task.takeover) &&
    !task.parentTaskId &&
    !task.scopedRepositoryTurn &&
    !session.repositories &&
    task.repositoryRevision === session.repositoryRevision &&
    !!session.workspacePath &&
    task.workspacePath === session.workspacePath &&
    !task.error?.includes('interruption is unconfirmed') &&
    !session.tasks?.some((t) => t.takeover?.sourceId === task.id) &&
    !session.plans?.some((p) =>
      Object.values(p.execution?.taskRuns ?? {}).some((r) => r.sessionTaskId === task.id),
    )
  );
}
export function expandsAccess(task: SessionTask, agent: Agent, session: Session) {
  const target = effectiveAgentPermissions(agent, session.agentPermissions?.[agent.id]);
  if (!task.permissionCeiling) return true;
  const ceiling = narrowPermissions(task.permissionCeiling, target);
  return (
    ceiling.permissionMode !== target.permissionMode ||
    ceiling.approvalPolicy !== target.approvalPolicy ||
    ceiling.networkAccess !== target.networkAccess
  );
}
export function handoverText(
  session: Session,
  task: SessionTask,
  files: string[] = [],
  automatic = false,
) {
  const parts = task.responseParts ?? [];
  const changes = new Set(
    parts.flatMap((p) =>
      p.type === 'activity' ? (p.changes?.map((c) => c.kind + ' ' + c.path) ?? []) : [],
    ),
  );
  const failed = parts.flatMap((p) =>
    p.type === 'activity' && p.status === 'failed' ? [p.title] : [],
  );
  const followups = session.history
    .filter((e) => e.taskId === task.id && e.steered && e.role === 'user')
    .map((e) => e.content);
  const notes = task.skills?.map((s) =>
    automatic ? '$' + s.name : '$' + s.name + '\n' + s.instructions,
  );
  return [
    'Continue the unfinished work from @' +
      task.agentAlias +
      '. Inspect current files and git status before acting. Preserve unrelated edits. Verify progress and outstanding tests. Do not repeat completed or irreversible steps. Ask if anything is unclear.',
    'Original request and previous handover\n' + task.description,
    followups.length ? 'Follow-up instructions\n' + followups.join('\n') : '',
    'Stopped because of ' + (task.failureReason ?? task.status) + '.',
    task.partialResult
      ? 'Partial response (reference only)\n' + task.partialResult.slice(-10000)
      : 'No partial response was recorded.',
    changes.size ? 'Reported file changes\n' + [...changes].slice(0, 100).join('\n') : '',
    files.length ? 'Current Git changes (may include unrelated work)\n' + files.join('\n') : '',
    failed.length ? 'Failed activities to verify\n' + failed.slice(-12).join('\n') : '',
    notes?.length ? 'Selected skills\n' + notes.join('\n') : '',
    task.attachments?.length
      ? 'Original attachments were not transferred. Ask the user if required.'
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}
