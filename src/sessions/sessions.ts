import { RepositoryGrants } from '../permissions/repositoryGrants.ts';
import { randomUUID } from 'node:crypto';
import { type Repository, validateRepositories } from '../permissions/repositories.ts';
import { hasSkillToken } from '../context/skills.ts';
import type { AgentPermissionOverride } from '../permissions/agentPermissions.ts';
import type { Storage } from '../storage/storage.types.ts';
import type {
  CollaborationPlan,
  PlanExecutionState,
  PlanTask,
  PlanTaskRun,
  Session,
  SessionHistoryEntry,
  SessionTask,
  StoredContextUsage,
} from './sessions.types.ts';
import type { AttachmentRef } from './attachments.types.ts';

// Anything missing from this set is safe to delete.
export function collectReferencedAttachmentIds(session: Session): Set<string> {
  const ids = new Set<string>();
  for (const task of session.tasks ?? []) {
    for (const attachment of task.attachments ?? []) ids.add(attachment.id);
    for (const attempt of task.previousAttempts ?? [])
      for (const attachment of attempt.attachments ?? []) ids.add(attachment.id);
  }
  for (const entry of session.history) for (const a of entry.attachments ?? []) ids.add(a.id);
  for (const drafts of Object.values(session.draftAttachments ?? {}))
    for (const attachment of drafts) ids.add(attachment.id);
  return ids;
}

export class SessionStore {
  beforeSecurityChange?: (
    id: string,
    agentId: string | undefined,
    reason: string,
  ) => Promise<() => void>;
  private readonly storage: Storage;
  private readonly mutations = new Map<string, Promise<void>>();

  readonly repositoryGrants: RepositoryGrants;
  constructor(storage: Storage, repositoryGrants = new RepositoryGrants()) {
    this.repositoryGrants = repositoryGrants;
    this.storage = storage;
  }

  async create(id: string): Promise<Session> {
    const existing = await this.storage.read<Session>(`sessions/${id}`);
    if (existing) throw new Error(`Session already exists: ${id}`);
    const session: Session = { id, participatingAgentIds: [], providerThreadRefs: {}, history: [] };
    await this.storage.write(`sessions/${id}`, session);
    return session;
  }

  async list(): Promise<Session[]> {
    const ids = await this.storage.list('sessions');
    const sessions = await Promise.all(ids.map((id) => this.get(id)));
    return sessions.filter((session): session is Session => session !== undefined);
  }

  async get(id: string): Promise<Session | undefined> {
    return this.storage.read<Session>(`sessions/${id}`);
  }

  async getThreadRef(sessionId: string, agentId: string): Promise<string | undefined> {
    const session = await this.requireSession(sessionId);
    return session.providerThreadRefs[agentId];
  }

  async setThreadRef(sessionId: string, agentId: string, threadRef: string): Promise<void> {
    await this.mutate(sessionId, (session) => {
      session.providerThreadRefs[agentId] = threadRef;
      if (!session.participatingAgentIds.includes(agentId))
        session.participatingAgentIds.push(agentId);
    });
  }

  async setContextUsage(
    sessionId: string,
    agentId: string,
    usage: StoredContextUsage,
  ): Promise<void> {
    await this.mutate(sessionId, (session) => {
      session.contextUsage = { ...session.contextUsage, [agentId]: usage };
    });
  }

  // Account reassignment must not reuse threads from the previous account.
  async clearThreadRefsForAgent(agentId: string): Promise<void> {
    for (const session of await this.list()) {
      if (agentId in session.providerThreadRefs) {
        await this.mutate(session.id, (s) => {
          delete s.providerThreadRefs[agentId];
        });
      }
    }
  }

  async addDraftAttachment(
    sessionId: string,
    agentId: string,
    attachment: AttachmentRef,
  ): Promise<void> {
    await this.mutate(sessionId, (session) => {
      session.draftAttachments ??= {};
      session.draftAttachments[agentId] = [
        ...(session.draftAttachments[agentId] ?? []),
        attachment,
      ];
    });
  }

  async removeDraftAttachment(sessionId: string, agentId: string, id: string): Promise<void> {
    await this.mutate(sessionId, (session) => {
      const drafts = session.draftAttachments?.[agentId];
      if (!drafts) return;
      session.draftAttachments![agentId] = drafts.filter((a) => a.id !== id);
    });
  }

  async clearDraftAttachments(sessionId: string, agentId: string): Promise<void> {
    await this.mutate(sessionId, (session) => {
      if (session.draftAttachments) delete session.draftAttachments[agentId];
    });
  }

  async appendHistory(sessionId: string, entry: SessionHistoryEntry): Promise<void> {
    await this.mutate(sessionId, (session) => {
      session.history.push(entry);
    });
  }

  async getTask(sessionId: string, taskId: string): Promise<SessionTask | undefined> {
    const session = await this.requireSession(sessionId);
    return session.tasks?.find((task) => task.id === taskId);
  }

  async saveTask(sessionId: string, task: SessionTask): Promise<void> {
    await this.mutate(sessionId, (session) => {
      session.tasks ??= [];
      const index = session.tasks.findIndex((entry) => entry.id === task.id);
      if (index < 0) session.tasks.push(task);
      else session.tasks[index] = task;
    });
  }

  async finishTask(sessionId: string, task: SessionTask): Promise<void> {
    await this.mutate(sessionId, (session) => {
      if (
        task.scopedRepositoryTurn &&
        task.threadRef &&
        session.providerThreadRefs[task.agentId] === task.threadRef
      ) {
        delete session.providerThreadRefs[task.agentId];
        if (session.contextUsage) delete session.contextUsage[task.agentId];
      }
      session.tasks ??= [];
      const index = session.tasks.findIndex((entry) => entry.id === task.id);
      if (
        task.status === 'interrupted' &&
        !task.dismissed &&
        session.tasks[index]?.status !== 'interrupted'
      )
        session.queuePaused = { ...session.queuePaused, [task.agentId]: true };
      if (index < 0) session.tasks.push(task);
      else session.tasks[index] = task;
      if (
        (task.partialResult || task.responseParts?.length) &&
        !session.history.some((entry) => entry.taskId === task.id && entry.role === 'assistant')
      ) {
        session.history.push({
          taskId: task.id,
          responseParts: task.responseParts,
          agentId: task.agentId,
          agentAlias: task.agentAlias,
          role: 'assistant',
          content: task.partialResult,
          timestamp: task.finishedAt!,
        });
      }
    });
  }

  async enqueue(sessionId: string, task: SessionTask, draftIds?: string[]): Promise<void> {
    await this.mutate(sessionId, (session) => {
      task.repositoryRevision = session.repositoryRevision;
      if (draftIds?.length) {
        const drafts = session.draftAttachments?.[task.agentId] ?? [];
        const selected = drafts.filter((a) => draftIds.includes(a.id) && a.status === 'ready');
        if (selected.length !== draftIds.length)
          throw new Error(
            'Attachments changed or belong to another agent. Select the intended agent and reattach before sending.',
          );
        task.attachments = selected;
        session.draftAttachments![task.agentId] = drafts.filter((a) => !draftIds.includes(a.id));
        if (!session.draftAttachments![task.agentId].length)
          delete session.draftAttachments![task.agentId];
      }
      session.nextQueueOrder = (session.nextQueueOrder ?? 0) + 1;
      task.queueOrder = session.nextQueueOrder;
      task.status = 'queued';
      session.tasks ??= [];
      session.tasks.push(task);
    });
  }

  async claimNextQueuedTask(
    sessionId: string,
    agentId: string,
    taskId?: string,
  ): Promise<SessionTask | undefined> {
    let claimed: SessionTask | undefined;
    await this.mutate(sessionId, (session) => {
      if (
        (!taskId && session.queuePaused?.[agentId]) ||
        session.tasks?.some(
          (t) => t.agentId === agentId && ['running', 'dispatching'].includes(t.status),
        )
      )
        return;
      claimed = session.tasks
        ?.filter(
          (t) =>
            t.agentId === agentId &&
            t.status === 'queued' &&
            !t.steering &&
            !t.dismissed &&
            (!taskId || t.id === taskId),
        )
        .sort((a, b) => a.queueOrder! - b.queueOrder!)[0];
      if (claimed) claimed.status = 'dispatching';
    });
    return claimed;
  }

  async reserveTask(
    sessionId: string,
    task: SessionTask,
    claimed = false,
    prompt?: SessionHistoryEntry,
  ): Promise<void> {
    await this.mutate(sessionId, (session) => {
      const tasks = (session.tasks ??= []);
      if (task.takeover && !task.previousAttempts?.length) {
        const source = tasks.find((t) => t.id === task.takeover!.sourceId);
        if (
          !source ||
          source.dismissed ||
          !['failed', 'interrupted', 'timedOut'].includes(source.status) ||
          source.workspacePath !== session.workspacePath ||
          source.repositoryRevision !== session.repositoryRevision ||
          tasks.some((t) => t.takeover?.sourceId === source.id)
        )
          throw new Error('The handover is stale or already running.');
      }
      if (tasks.some((t) => t.takeover?.sourceId === task.id))
        throw new Error('This task already has a continuation.');
      if (
        tasks.some((t) => t.id === task.id && t.repositoryRevision !== session.repositoryRevision)
      )
        throw new Error('Repository permissions changed. Resubmit your prompt.');
      task.repositoryRevision = session.repositoryRevision;
      if (!claimed && session.queuePaused?.[task.agentId])
        throw new Error('Prompt queue is paused');
      if (
        tasks.some(
          (t) =>
            t.agentId === task.agentId &&
            t.id !== task.id &&
            ['running', 'dispatching'].includes(t.status),
        )
      )
        throw new Error('Agent already has a reserved task');
      const index = tasks.findIndex((t) => t.id === task.id);
      if (claimed) {
        if (index < 0 || tasks[index].status !== 'dispatching')
          throw new Error('Queue claim is no longer valid');
      } else if (tasks.some((t) => t.agentId === task.agentId && t.status === 'queued'))
        throw new Error('Resume or manage the existing prompt queue first');
      if (prompt) {
        // A retry reuses the task identity. Its old output survives in previousAttempts.
        if (task.previousAttempts?.length)
          session.history = session.history.filter(
            (entry) => entry.taskId !== task.id || entry.steered,
          );
        session.history.push(prompt);
      }
      if (index < 0) tasks.push(task);
      else tasks[index] = task;
    });
  }

  async reserveQueuedSteering(
    sessionId: string,
    agentId: string,
    id: string,
    taskId: string,
    turnId: string,
  ): Promise<SessionTask> {
    let claimed!: SessionTask;
    await this.mutate(sessionId, (session) => {
      const task = session.tasks?.find((t) => t.id === id && t.agentId === agentId);
      const active = session.tasks?.find(
        (t) => t.id === taskId && t.agentId === agentId && t.status === 'running',
      );
      if (
        !task ||
        !active ||
        task.status !== 'queued' ||
        task.dismissed ||
        task.queueOrder === undefined ||
        task.steering
      )
        throw new Error('Prompt or active task is no longer eligible for steering');
      if (task.scopedRepositoryTurn)
        throw new Error('Repository permissions require a separate turn.');
      if (task.conversation) throw new Error('Shared messages require a separate turn.');
      if (task.skills?.length) throw new Error('Skills require a separate turn');
      if (task.reviewFor || task.returnThreadRef)
        throw new Error('A discussion needs a separate turn. Leave this prompt queued.');
      if (task.attachments?.length)
        throw new Error('Attachments cannot be sent while steering. Leave this prompt queued.');
      task.steering = { state: 'pending', taskId, turnId };
      claimed = task;
    });
    return claimed;
  }

  async settleQueuedSteering(
    sessionId: string,
    id: string,
    outcome: 'accepted' | 'rejected' | 'uncertain',
  ): Promise<void> {
    await this.mutate(sessionId, (session) => {
      const task = session.tasks?.find((t) => t.id === id);
      if (!task || task.steering?.state !== 'pending')
        throw new Error('Steering reservation is no longer pending');
      if (outcome === 'accepted') {
        task.steering.state = 'accepted';
        task.status = 'completed';
        task.finishedAt = new Date().toISOString();
        if (!session.history.some((h) => h.queuedTaskId === id))
          session.history.push({
            agentId: task.agentId,
            agentAlias: task.agentAlias,
            taskId: task.steering.taskId,
            queuedTaskId: id,
            steered: true,
            role: 'user',
            content: task.description,
            timestamp: task.finishedAt,
          });
      } else if (outcome === 'rejected') task.steering = undefined;
      else {
        task.steering.state = 'uncertain';
        task.status = 'interrupted';
        task.error =
          'Steering outcome unknown; the provider may have accepted it. Retry only after checking the active response.';
      }
    });
  }

  async setContextMode(sessionId: string, mode: NonNullable<Session['contextMode']>) {
    if (!['independent', 'shared', 'selected'].includes(mode))
      throw new Error('Invalid context mode');
    await this.mutate(sessionId, (session) => {
      session.contextMode = mode;
    });
  }

  async setQueuePaused(sessionId: string, agentId: string, paused: boolean): Promise<void> {
    await this.mutate(sessionId, (session) => {
      session.queuePaused = { ...session.queuePaused, [agentId]: paused };
    });
  }

  async manageQueue(
    sessionId: string,
    agentId: string,
    action: 'edit' | 'remove' | 'reorder' | 'retry',
    ids: string[],
    text?: string,
    attachments?: AttachmentRef[],
  ): Promise<void> {
    await this.mutate(sessionId, (session) => {
      const tasks = session.tasks ?? [];
      const selected = ids.map((id) =>
        tasks.find(
          (t) => t.id === id && t.agentId === agentId && t.queueOrder !== undefined && !t.dismissed,
        ),
      );
      if (
        selected.some(
          (t) =>
            !t ||
            t.steering?.state === 'pending' ||
            ['running', 'dispatching', 'completed'].includes(t.status),
        )
      )
        throw new Error('Queue item is no longer editable');
      if (action === 'reorder') {
        const queued = tasks.filter((t) => t.agentId === agentId && t.status === 'queued');
        if (
          new Set(ids).size !== queued.length ||
          ids.length !== queued.length ||
          selected.some((t) => t!.status !== 'queued')
        )
          throw new Error('Queue changed; refresh before reordering');
        const orders = queued.map((t) => t.queueOrder!).sort((a, b) => a - b);
        selected.forEach((t, i) => {
          t!.queueOrder = orders[i];
        });
      } else {
        const task = selected[0];
        if (!task || ids.length !== 1) throw new Error('Unknown queued prompt');
        if (action === 'edit') {
          if (task.scopedRepositoryTurn)
            throw new Error('Remove and resubmit to change a repository-approved prompt.');
          if (task.status !== 'queued' || !text?.trim())
            throw new Error('Only pending prompts can be edited');
          if (text !== task.description) delete task.reviewFor;
          if (task.skills)
            task.skills = task.skills.filter((skill) => hasSkillToken(text, skill.name));
          task.description = text;
          if (attachments !== undefined) task.attachments = attachments;
        }
        if (action === 'remove') task.dismissed = true;
        if (action === 'remove' && task.status === 'queued') task.status = 'cancelled';
        if (action === 'retry') {
          if (session.tasks?.some((t) => t.takeover?.sourceId === task.id))
            throw new Error('Retry the latest continuation instead.');
          if (task.scopedRepositoryTurn)
            throw new Error('Resubmit the prompt to renew repository access.');
          if (task.repositoryRevision !== session.repositoryRevision)
            throw new Error('Repository permissions changed. Resubmit your prompt.');
          task.previousAttempts = [
            ...(task.previousAttempts ?? []),
            {
              status: task.status,
              partialResult: task.partialResult,
              responseParts: task.responseParts,
              error: task.error,
              startedAt: task.startedAt,
              finishedAt: task.finishedAt,
              attachments: task.attachments,
            },
          ];
          task.status = 'queued';
          task.steering = undefined;
          task.error = undefined;
        }
      }
    });
  }

  async recoverInterruptedTasks(): Promise<void> {
    for (const session of await this.list()) {
      await this.mutate(session.id, (current) => {
        for (const task of current.tasks ?? []) {
          if (task.scopedRepositoryTurn && ['running', 'dispatching'].includes(task.status)) {
            delete current.providerThreadRefs[task.agentId];
            if (current.contextUsage) delete current.contextUsage[task.agentId];
          }
          const abandoned =
            task.steering?.state === 'pending' || ['running', 'dispatching'].includes(task.status);
          if (task.steering?.state === 'pending') {
            task.steering.state = 'uncertain';
            task.status = 'interrupted';
            task.error =
              'Extension stopped before steering acceptance was recorded; it may have been accepted';
          }
          if (['running', 'dispatching'].includes(task.status)) {
            task.status = 'interrupted';
            task.finishedAt = new Date().toISOString();
            task.error = 'Extension stopped before task completion';
          }
          if (!task.dismissed && (abandoned || task.status === 'queued'))
            current.queuePaused = { ...current.queuePaused, [task.agentId]: true };
        }
        // Reconcile plan-owned dispatches against the same restart: never auto-resume.
        for (const plan of current.plans ?? []) {
          const execution = plan.execution;
          if (!execution || !['running', 'pausing', 'cancelling'].includes(execution.status))
            continue;
          for (const run of Object.values(execution.taskRuns)) {
            if (run.status === 'dispatching' || run.status === 'running') {
              run.status = 'interrupted';
              run.finishedAt = new Date().toISOString();
            }
          }
          execution.status = 'paused';
        }
      });
      for (const task of (await this.get(session.id))?.tasks ?? []) {
        if (task.status === 'interrupted') await this.finishTask(session.id, task);
      }
    }
  }

  async rename(id: string, title: string): Promise<void> {
    await this.mutate(id, (session) => {
      session.title = title;
    });
  }

  async remove(id: string): Promise<void> {
    const release = await this.beforeSecurityChange?.(id, undefined, 'Conversation removed');
    try {
      await this.mutations.get(id);
      await this.storage.remove(`sessions/${id}`);
    } finally {
      release?.();
    }
  }

  async setAgentPermissions(
    id: string,
    agentId: string,
    settings: AgentPermissionOverride | undefined,
  ): Promise<void> {
    const previous = await this.get(id);
    const release =
      JSON.stringify(previous?.agentPermissions?.[agentId]) !== JSON.stringify(settings)
        ? await this.beforeSecurityChange?.(id, agentId, 'Conversation permissions changed')
        : undefined;
    try {
      await this.mutate(id, (session) => {
        session.agentPermissions ??= {};
        if (settings) session.agentPermissions[agentId] = settings;
        else delete session.agentPermissions[agentId];
      });
    } finally {
      release?.();
    }
  }

  async proposePlan(sessionId: string, plan: CollaborationPlan): Promise<void> {
    await this.mutate(sessionId, (session) => {
      session.plans ??= [];
      session.plans.push(plan);
    });
  }

  async getPlan(sessionId: string, planId: string): Promise<CollaborationPlan | undefined> {
    const session = await this.requireSession(sessionId);
    return session.plans?.find((plan) => plan.id === planId);
  }

  async updatePlan(
    sessionId: string,
    planId: string,
    expectedRevision: number,
    objective: string | undefined,
    tasks: PlanTask[],
  ): Promise<void> {
    await this.mutate(sessionId, (session) => {
      const plan = session.plans?.find((p) => p.id === planId);
      if (!plan) throw new Error('Unknown plan');
      if (plan.status !== 'pending' && !(plan.status === 'approved' && !plan.execution))
        throw new Error('Only a pending plan, or an approved plan not yet executed, can be edited');
      if (plan.revision !== expectedRevision)
        throw new Error('Plan was changed since you loaded it — refresh and try again');
      if (objective !== undefined) plan.objective = objective;
      plan.tasks = tasks;
      // Editing is a material change: require re-approval before it can run again.
      if (plan.status === 'approved') {
        plan.status = 'pending';
        delete plan.approvedAccounts;
        plan.execution = undefined;
      }
      plan.revision += 1;
    });
  }

  async decidePlan(
    sessionId: string,
    planId: string,
    expectedRevision: number,
    decision: 'approved' | 'rejected',
    reason?: string,
    approvedAccounts?: Record<string, string>,
  ): Promise<void> {
    await this.mutate(sessionId, (session) => {
      const plan = session.plans?.find((p) => p.id === planId);
      if (!plan) throw new Error('Unknown plan');
      if (plan.status !== 'pending') throw new Error('Plan already decided');
      if (plan.revision !== expectedRevision)
        throw new Error('Plan was changed since you loaded it — refresh and try again');
      plan.status = decision;
      plan.approvedAccounts = approvedAccounts;
      plan.decidedAt = new Date().toISOString();
      plan.decisionReason = reason;
      plan.revision += 1;
    });
  }

  // User-only; no MCP/agent path reaches this. Doesn't touch grants or tasks.
  async cancelPlan(
    sessionId: string,
    planId: string,
    expectedRevision: number,
    reason?: string,
  ): Promise<void> {
    await this.mutate(sessionId, (session) => {
      const plan = session.plans?.find((p) => p.id === planId);
      if (!plan) throw new Error('Unknown plan');
      if (plan.status !== 'approved') throw new Error('Only an approved plan can be cancelled');
      if (plan.execution && ['running', 'pausing', 'cancelling'].includes(plan.execution.status))
        throw new Error('Stop execution before cancelling the plan');
      if (plan.revision !== expectedRevision)
        throw new Error('Plan was changed since you loaded it — refresh and try again');
      plan.status = 'cancelled';
      plan.cancelledAt = new Date().toISOString();
      plan.cancellationReason = reason;
      plan.revision += 1;
    });
  }

  // UI visibility only; never touches revision/status/authority.
  async setPlanDismissed(sessionId: string, planId: string, dismissed: boolean): Promise<void> {
    await this.mutate(sessionId, (session) => {
      const plan = session.plans?.find((p) => p.id === planId);
      if (!plan) throw new Error('Unknown plan');
      if (dismissed && plan.status === 'pending')
        throw new Error('A pending plan cannot be dismissed; decide it first');
      plan.dismissed = dismissed;
    });
  }

  // Starts fresh or resumes; an interrupted task needs explicit retry confirmation.
  async startPlanExecution(
    sessionId: string,
    planId: string,
    retryInterruptedTaskId?: string,
  ): Promise<void> {
    await this.mutate(sessionId, (session) => {
      const plan = session.plans?.find((p) => p.id === planId);
      if (!plan) throw new Error('Unknown plan');
      if (plan.status !== 'approved') throw new Error('Only an approved plan can be executed');
      if (!plan.execution) {
        const taskRuns: Record<string, PlanTaskRun> = Object.create(null);
        for (const task of plan.tasks) taskRuns[task.id] = { status: 'pending' };
        plan.execution = { status: 'running', taskRuns, startedAt: new Date().toISOString() };
        return;
      }
      const execution = plan.execution;
      if (execution.status !== 'paused' && execution.status !== 'failed')
        throw new Error(`Execution cannot be started from its current status: ${execution.status}`);
      const retryStep = Object.entries(execution.taskRuns).find(
        ([, run]) => run.status === 'interrupted' || run.status === 'cancelled',
      );
      if (retryStep && retryStep[0] !== retryInterruptedTaskId)
        throw new Error(
          `Task "${retryStep[0]}" was ${retryStep[1].status === 'cancelled' ? 'cancelled' : 'interrupted by a restart'}; explicit retry confirmation is required`,
        );
      for (const [taskId, run] of Object.entries(execution.taskRuns)) {
        if (run.status === 'failed' || run.status === 'interrupted' || run.status === 'cancelled') {
          const { previousAttempts = [], ...attempt } = run;
          execution.taskRuns[taskId] = {
            status: 'pending',
            previousAttempts: [...previousAttempts, attempt],
          };
        }
      }
      execution.status = 'running';
      execution.finishedAt = undefined;
    });
  }

  async pausePlanExecution(sessionId: string, planId: string): Promise<void> {
    await this.mutate(sessionId, (session) => {
      const execution = session.plans?.find((p) => p.id === planId)?.execution;
      if (execution?.status !== 'running') throw new Error('Execution is not running');
      execution.status = 'pausing';
    });
  }

  async requestCancelPlanExecution(sessionId: string, planId: string): Promise<void> {
    await this.mutate(sessionId, (session) => {
      const execution = session.plans?.find((p) => p.id === planId)?.execution;
      if (execution?.status !== 'running' && execution?.status !== 'pausing')
        throw new Error('Execution is not running');
      execution.status = 'cancelling';
    });
  }

  // Only the execution loop itself calls this, once it has safely stopped.
  async finishPlanExecutionTransition(
    sessionId: string,
    planId: string,
    status: PlanExecutionState['status'],
  ): Promise<void> {
    await this.mutate(sessionId, (session) => {
      const execution = session.plans?.find((p) => p.id === planId)?.execution;
      if (!execution) throw new Error('Plan is not executing');
      if (!['running', 'pausing', 'cancelling'].includes(execution.status))
        throw new Error(`Execution already finished: ${execution.status}`);
      execution.status = status;
      execution.finishedAt = new Date().toISOString();
    });
  }

  // Establishes ownership before any provider dispatch; never discovered reactively.
  async recordPlanTaskDispatch(
    sessionId: string,
    planId: string,
    planTaskId: string,
    sessionTaskId: string,
  ): Promise<boolean> {
    let recorded = false;
    await this.mutate(sessionId, (session) => {
      const execution = session.plans?.find((p) => p.id === planId)?.execution;
      if (!execution) throw new Error('Plan is not executing');
      if (execution.status !== 'running') return;
      recorded = true;
      execution.taskRuns[planTaskId] = {
        status: 'dispatching',
        sessionTaskId,
        startedAt: new Date().toISOString(),
        previousAttempts: execution.taskRuns[planTaskId]?.previousAttempts,
      };
      execution.currentTaskId = planTaskId;
    });
    return recorded;
  }

  async markPlanTaskRunning(sessionId: string, planId: string, planTaskId: string): Promise<void> {
    await this.mutate(sessionId, (session) => {
      const run = session.plans?.find((p) => p.id === planId)?.execution?.taskRuns[planTaskId];
      if (run?.status === 'dispatching') run.status = 'running';
    });
  }

  async finishPlanTaskRun(
    sessionId: string,
    planId: string,
    planTaskId: string,
    outcome: {
      status: 'completed' | 'failed' | 'interrupted' | 'cancelled';
      resultSummary?: string;
    },
  ): Promise<void> {
    await this.mutate(sessionId, (session) => {
      const execution = session.plans?.find((p) => p.id === planId)?.execution;
      const run = execution?.taskRuns[planTaskId];
      if (!execution || !run) throw new Error('Plan task run is not in progress');
      execution.taskRuns[planTaskId] = {
        ...run,
        ...outcome,
        finishedAt: new Date().toISOString(),
      };
      if (execution.currentTaskId === planTaskId) execution.currentTaskId = undefined;
    });
  }

  async setRepositories(
    id: string,
    primary: string,
    revision: string | undefined,
    repos: Repository[] | undefined,
  ): Promise<void> {
    const release = await this.beforeSecurityChange?.(
      id,
      undefined,
      'Conversation repositories changed',
    );
    try {
      await this.mutate(id, (session) => {
        if (session.repositoryRevision !== revision || session.workspacePath !== primary)
          throw new Error('Conversation changed. Reopen Repositories.');
        if (
          session.tasks?.some((t) => ['queued', 'dispatching', 'running'].includes(t.status)) ||
          session.plans?.some(
            (p) =>
              p.execution &&
              ['running', 'pausing', 'paused', 'cancelling'].includes(p.execution.status),
          )
        )
          throw new Error('Finish active plans and queued tasks before changing repositories.');
        if (repos) validateRepositories(repos, primary);
        session.repositories = structuredClone(repos);
        session.repositoryRevision = randomUUID();
        session.providerThreadRefs = {};
        session.contextUsage = {};
      });
    } finally {
      release?.();
    }
  }

  async setWorkspacePath(id: string, path: string | null | undefined): Promise<void> {
    const release =
      (await this.get(id))?.workspacePath !== path
        ? await this.beforeSecurityChange?.(id, undefined, 'Conversation workspace changed')
        : undefined;
    try {
      await this.mutate(id, (session) => {
        if (session.repositories && session.workspacePath !== path)
          throw new Error('Disconnect additional repositories in Repositories first.');
        session.workspacePath = path;
      });
    } finally {
      release?.();
    }
  }

  private async mutate(id: string, update: (session: Session) => void): Promise<void> {
    const pending = (this.mutations.get(id) ?? Promise.resolve())
      .catch(() => {})
      .then(async () => {
        const session = await this.requireSession(id);
        update(session);
        await this.storage.write(`sessions/${id}`, session);
      });
    this.mutations.set(id, pending);
    try {
      await pending;
    } finally {
      if (this.mutations.get(id) === pending) this.mutations.delete(id);
    }
  }

  private async requireSession(id: string): Promise<Session> {
    const session = await this.get(id);
    if (!session) throw new Error(`Unknown session: ${id}`);
    return session;
  }
}
