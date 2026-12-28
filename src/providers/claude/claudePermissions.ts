export interface ClaudeToolRequest {
  threadId: string;
  sessionId: string;
  cwd: string;
  tool: string;
  input: Record<string, unknown>;
  signal: AbortSignal;
}

export type ClaudeToolApproval = (request: ClaudeToolRequest) => Promise<boolean>;

// One channel per CLI process. A decision is valid for exactly one outstanding request.
export class ClaudePermissions {
  private readonly pending = new Map<string, AbortController>();
  private readonly seen = new Set<string>();
  private closed = false;
  private readonly context: Pick<ClaudeToolRequest, 'threadId' | 'sessionId' | 'cwd'>;
  private readonly approve: ClaudeToolApproval;
  private readonly send: (line: string) => void;

  constructor(
    context: Pick<ClaudeToolRequest, 'threadId' | 'sessionId' | 'cwd'>,
    approve: ClaudeToolApproval,
    send: (line: string) => void,
  ) {
    this.context = context;
    this.approve = approve;
    this.send = send;
  }

  handle(frame: Record<string, unknown>): void {
    const id = frame.request_id;
    if (this.closed || typeof id !== 'string' || !id.trim())
      throw new Error('Invalid Claude request identity');
    if (frame.type === 'control_cancel_request') {
      this.pending.get(id)?.abort();
      this.pending.delete(id);
      return;
    }
    if (this.seen.has(id)) throw new Error('Repeated Claude request');
    this.seen.add(id);
    const request = frame.request as Record<string, unknown> | undefined;
    const tool = request?.tool_name;
    const input = request?.input;
    if (
      request?.subtype !== 'can_use_tool' ||
      typeof tool !== 'string' ||
      !tool.trim() ||
      !input ||
      typeof input !== 'object' ||
      Array.isArray(input)
    )
      throw new Error('Invalid Claude permission request');
    const controller = new AbortController();
    this.pending.set(id, controller);
    const respond = (allow: boolean) => {
      if (!this.pending.delete(id) || this.closed) return;
      this.send(
        JSON.stringify({
          type: 'control_response',
          response: {
            subtype: 'success',
            request_id: id,
            response: allow
              ? { behavior: 'allow', updatedInput: input }
              : { behavior: 'deny', message: 'Tool use was not approved in Orpheus.' },
          },
        }) + '\n',
      );
    };
    if (
      frame.parent_tool_use_id != null ||
      request.agent_id != null ||
      request.parent_tool_use_id != null
    ) {
      respond(false);
      return;
    }
    void Promise.resolve()
      .then(
        () =>
          !controller.signal.aborted &&
          this.approve({
            ...this.context,
            tool,
            input: structuredClone(input) as Record<string, unknown>,
            signal: controller.signal,
          }),
      )
      .then(
        (answer) => respond(answer === true),
        () => respond(false),
      );
  }

  close(): void {
    this.closed = true;
    for (const controller of this.pending.values()) controller.abort();
    this.pending.clear();
  }
}
