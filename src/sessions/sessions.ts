import type { AgentPermissionOverride } from '../permissions/agentPermissions.ts';
import type { Storage } from '../storage/storage.types.ts';
import type {
  Session,
  SessionHistoryEntry,
  SessionTask,
  StoredContextUsage,
} from './sessions.types.ts';

export class SessionStore {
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

  async recoverInterruptedTasks(): Promise<void> {
    for (const session of await this.list()) {
      for (const task of session.tasks ?? []) {
        if (task.status !== 'running') continue;
        await this.finishTask(session.id, {
          ...task,
          status: 'interrupted',
          finishedAt: new Date().toISOString(),
          error: 'Extension stopped before task completion',
        });
      }
    }
  }

  async rename(id: string, title: string): Promise<void> {
    await this.mutate(id, (session) => {
      session.title = title;
    });
  }

  async remove(id: string): Promise<void> {
    await this.mutations.get(id);
    await this.storage.remove(`sessions/${id}`);
  }

  async setAgentPermissions(
    id: string,
    agentId: string,
    settings: AgentPermissionOverride | undefined,
  ): Promise<void> {
    await this.mutate(id, (session) => {
      session.agentPermissions ??= {};
      if (settings) session.agentPermissions[agentId] = settings;
      else delete session.agentPermissions[agentId];
    });
  }

  async setWorkspacePath(id: string, path: string | null | undefined): Promise<void> {
    await this.mutate(id, (session) => {
      session.workspacePath = path;
    });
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
