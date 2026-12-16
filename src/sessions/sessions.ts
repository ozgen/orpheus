import type { AgentPermissionOverride } from '../permissions/agentPermissions.ts';
import type { Storage } from '../storage/storage.types.ts';
import type {
  CollaborationPlan,
  PlanTask,
  Session,
  SessionHistoryEntry,
  SessionTask,
  StoredContextUsage,
} from './sessions.types.ts';

export class SessionStore {
  beforeSecurityChange?: (
    id: string,
    agentId: string | undefined,
    reason: string,
  ) => Promise<() => void>;
  private readonly storage: Storage;
  private readonly mutations = new Map<string, Promise<void>>();

  constructor(storage: Storage) {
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
      session.tasks ??= [];
      const index = session.tasks.findIndex((entry) => entry.id === task.id);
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

  async enqueue(sessionId: string, task: SessionTask): Promise<void> {
    await this.mutate(sessionId, (session) => {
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

  async reserveTask(sessionId: string, task: SessionTask, claimed = false): Promise<void> {
    await this.mutate(sessionId, (session) => {
      const tasks = (session.tasks ??= []);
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
          if (task.status !== 'queued' || !text?.trim())
            throw new Error('Only pending prompts can be edited');
          task.description = text;
        }
        if (action === 'remove') task.dismissed = true;
        if (action === 'remove' && task.status === 'queued') task.status = 'cancelled';
        if (action === 'retry') {
          task.previousAttempts = [
            ...(task.previousAttempts ?? []),
            {
              status: task.status,
              partialResult: task.partialResult,
              responseParts: task.responseParts,
              error: task.error,
              startedAt: task.startedAt,
              finishedAt: task.finishedAt,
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
      if (plan.status !== 'pending') throw new Error('Only a pending plan can be edited');
      if (plan.revision !== expectedRevision)
        throw new Error('Plan was changed since you loaded it — refresh and try again');
      if (objective !== undefined) plan.objective = objective;
      plan.tasks = tasks;
      plan.revision += 1;
    });
  }

  async decidePlan(
    sessionId: string,
    planId: string,
    expectedRevision: number,
    decision: 'approved' | 'rejected',
    reason?: string,
  ): Promise<void> {
    await this.mutate(sessionId, (session) => {
      const plan = session.plans?.find((p) => p.id === planId);
      if (!plan) throw new Error('Unknown plan');
      if (plan.status !== 'pending') throw new Error('Plan already decided');
      if (plan.revision !== expectedRevision)
        throw new Error('Plan was changed since you loaded it — refresh and try again');
      plan.status = decision;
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

  async setWorkspacePath(id: string, path: string | null | undefined): Promise<void> {
    const release =
      (await this.get(id))?.workspacePath !== path
        ? await this.beforeSecurityChange?.(id, undefined, 'Conversation workspace changed')
        : undefined;
    try {
      await this.mutate(id, (session) => {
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
