import type { Storage } from '../storage/storage.types.ts';
import type { Session, SessionHistoryEntry } from './sessions.types.ts';

export class SessionStore {
  private readonly storage: Storage;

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

  async get(id: string): Promise<Session | undefined> {
    return this.storage.read<Session>(`sessions/${id}`);
  }

  async getThreadRef(sessionId: string, agentId: string): Promise<string | undefined> {
    const session = await this.requireSession(sessionId);
    return session.providerThreadRefs[agentId];
  }

  async setThreadRef(sessionId: string, agentId: string, threadRef: string): Promise<void> {
    const session = await this.requireSession(sessionId);
    session.providerThreadRefs[agentId] = threadRef;
    if (!session.participatingAgentIds.includes(agentId)) {
      session.participatingAgentIds.push(agentId);
    }
    await this.storage.write(`sessions/${sessionId}`, session);
  }

  async appendHistory(sessionId: string, entry: SessionHistoryEntry): Promise<void> {
    const session = await this.requireSession(sessionId);
    session.history.push(entry);
    await this.storage.write(`sessions/${sessionId}`, session);
  }

  private async requireSession(id: string): Promise<Session> {
    const session = await this.get(id);
    if (!session) throw new Error(`Unknown session: ${id}`);
    return session;
  }
}
