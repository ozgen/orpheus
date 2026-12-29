interface Lane {
  sessionId: string;
  agentId: string;
}
type Worker = (sessionId: string, agentId: string, taskId?: string) => Promise<string | undefined>;

// One worker per session and agent. A wakeup during an active turn remains pending
// until its owner releases the lane. Other agents never hold up that handoff.
export class QueueScheduler {
  private readonly active = new Map<string, Lane>();
  private readonly pending = new Map<string, Lane>();
  private readonly blocked: (lane: Lane) => boolean;
  private readonly run: Worker;
  private readonly settled: (error?: string) => Promise<void>;
  constructor(
    blocked: (lane: Lane) => boolean,
    run: Worker,
    settled: (error?: string) => Promise<void>,
  ) {
    this.blocked = blocked;
    this.run = run;
    this.settled = settled;
  }
  get hasPending() {
    return this.pending.size > 0;
  }
  get size() {
    return this.active.size;
  }
  has(key: string) {
    return this.active.has(key);
  }
  dispose() {
    const lanes = new Map([...this.active, ...this.pending]);
    this.pending.clear();
    return lanes.values();
  }
  schedule(sessionId: string, agentId: string) {
    const key = `${sessionId}:${agentId}`;
    this.pending.set(key, { sessionId, agentId });
    return this.wake(sessionId, agentId);
  }
  async wake(sessionId: string, agentId: string) {
    const key = `${sessionId}:${agentId}`;
    const lane = this.pending.get(key);
    if (!lane || this.active.has(key) || this.blocked(lane)) return;
    this.pending.delete(key);
    await this.start(lane);
  }
  async pump() {
    await Promise.all(
      [...this.pending.values()].map((lane) => this.wake(lane.sessionId, lane.agentId)),
    );
  }
  async start(lane: Lane, taskId?: string) {
    const { sessionId, agentId } = lane;
    const key = `${sessionId}:${agentId}`;
    if (this.active.has(key) || this.blocked(lane))
      throw new Error(
        'This agent is executing or dispatching a turn. Move this prompt to the front instead.',
      );
    this.active.set(key, lane);
    let error: string | undefined;
    try {
      error = await this.run(sessionId, agentId, taskId);
    } finally {
      this.active.delete(key);
      try {
        await this.settled(error);
      } finally {
        await this.wake(sessionId, agentId);
      }
    }
  }
}
