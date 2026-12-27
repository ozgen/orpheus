import type { SessionTask } from '../sessions/sessions.types.ts';
import type { StreamEvent } from '../providers/provider.contract.ts';
import { applyResponseEvent, responseText } from '../sessions/responseParts.ts';

// One buffer per attempt. Provider events still reach delegation and plan consumers in order.
export class ResponseBuffer {
  private readonly task: SessionTask;
  private readonly save: (snapshot: SessionTask) => Promise<void>;
  private readonly publish: (task: SessionTask) => void;
  private readonly fail: (error: unknown) => void;
  private frame?: ReturnType<typeof setTimeout>;
  private checkpoint?: ReturnType<typeof setTimeout>;
  private writing?: Promise<void>;
  private dirty = false;
  private closed = false;
  private first = true;

  constructor(
    task: SessionTask,
    save: (snapshot: SessionTask) => Promise<void>,
    publish: (task: SessionTask) => void,
    fail: (error: unknown) => void,
  ) {
    this.task = task;
    this.save = save;
    this.publish = publish;
    this.fail = fail;
  }

  async push(event: StreamEvent): Promise<void> {
    if (event.type === 'error' || event.type === 'done') return;
    this.task.responseParts = applyResponseEvent(this.task.responseParts ?? [], event);
    this.task.partialResult = responseText(this.task.responseParts);
    if (this.first) {
      this.first = false;
      await this.save({ ...this.task });
    } else {
      this.dirty = true;
      this.scheduleCheckpoint();
    }
    this.frame ??= setTimeout(() => {
      this.frame = undefined;
      this.publish(this.task);
    }, 40);
  }

  private scheduleCheckpoint() {
    if (this.closed || this.checkpoint || this.writing || !this.dirty) return;
    this.checkpoint = setTimeout(() => {
      this.checkpoint = undefined;
      this.dirty = false;
      // Snapshot before yielding. A late write must never resurrect a finished task.
      this.writing = this.save({ ...this.task })
        .catch(this.fail)
        .finally(() => {
          this.writing = undefined;
          this.scheduleCheckpoint();
        });
    }, 750);
  }

  async close() {
    this.closed = true;
    clearTimeout(this.frame);
    clearTimeout(this.checkpoint);
    await this.writing;
    // The caller commits the final response and terminal status together.
  }
}
