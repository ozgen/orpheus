import { effectiveAgentPermissions } from '../permissions/agentPermissions.ts';
import { applyResponseEvent, responseText } from '../sessions/responseParts.ts';
import { randomUUID } from 'node:crypto';
import type { AgentStore } from '../agents/agents.ts';
import type { Agent } from '../agents/agents.types.ts';
import type { SessionStore } from '../sessions/sessions.ts';
import type { SessionTask } from '../sessions/sessions.types.ts';
import type { ProviderAdapter, StreamEvent } from '../providers/provider.contract.ts';
import {
  buildAgentIntroduction,
  buildTaskRelevantSummary,
  type TeammateInfo,
} from '../context/context.ts';
import { evaluateDelegatedAction } from '../permissions/permissions.ts';

export type AdapterResolver = (accountId: string) => ProviderAdapter;
export type TeammateLister = (excludingAgentId: string) => Promise<TeammateInfo[]>;
export type DelegationApprover = (
  fromAgent: Agent,
  toAgent: Agent,
  taskDescription: string,
  sessionId?: string,
  signal?: AbortSignal,
) => Promise<boolean>;

export interface ExecutionHooks {
  prepare?: (
    sessionId: string,
    agent: Agent,
    signal: AbortSignal,
  ) => Promise<void | { cwd?: string }>;
  finish?: (sessionId: string, agent: Agent) => void;
  timeoutSeconds?: (agent: Agent) => number;
  conversationDirectory?: (sessionId: string) => Promise<string>;
}

function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

interface ActiveTask {
  sessionId: string;
  agent: Agent;
  task: SessionTask;
  controller: AbortController;
  stop?: () => Promise<void>;
}

export class Orchestration {
  private readonly agents: AgentStore;
  private readonly sessions: SessionStore;
  private readonly getAdapter: AdapterResolver;
  private readonly listAvailableTeammates: TeammateLister;
  private readonly requestDelegationApproval: DelegationApprover;
  private readonly hooks: ExecutionHooks;
  private readonly active = new Map<string, ActiveTask>();

  constructor(
    agents: AgentStore,
    sessions: SessionStore,
    getAdapter: AdapterResolver,
    listAvailableTeammates: TeammateLister,
    requestDelegationApproval: DelegationApprover = async () => false,
    hooks: ExecutionHooks = {},
  ) {
    this.agents = agents;
    this.sessions = sessions;
    this.getAdapter = getAdapter;
    this.listAvailableTeammates = listAvailableTeammates;
    this.requestDelegationApproval = requestDelegationApproval;
    this.hooks = hooks;
  }

  async *handlePrompt(
    sessionId: string,
    agentAlias: string,
    text: string,
    cwd?: string,
  ): AsyncGenerator<StreamEvent> {
    const agent = await this.agents.resolve(agentAlias);
    yield* this.runTurn(sessionId, agent, text, cwd);
  }

  async *delegate(
    sessionId: string,
    fromAlias: string,
    toAlias: string,
    taskDescription: string,
    cwd?: string,
  ): AsyncGenerator<StreamEvent> {
    const fromAgent = await this.agents.resolve(fromAlias);
    const toAgent = await this.agents.resolve(toAlias);
    if (fromAgent.id === toAgent.id) throw new Error('An agent cannot delegate to itself');
    if (!taskDescription.trim()) throw new Error('A delegated task cannot be empty');
    await this.agents.validateBinding(fromAgent);
    await this.agents.validateBinding(toAgent);
    if (fromAgent.provider !== toAgent.provider)
      throw new Error('Cross-provider delegation is not supported');
    const parent = this.active.get(`${sessionId}:${fromAgent.id}`);
    // Synchronous handoffs must not call an ancestor that is waiting for their result.
    if (this.active.has(`${sessionId}:${toAgent.id}`))
      throw new Error('Circular or concurrent delegation to an active agent is not permitted');
    const decision = evaluateDelegatedAction(toAgent);
    if (decision === 'deny')
      throw new Error(`Delegation to @${toAlias} is not permitted by its delegation authorization`);
    if (decision === 'ask') {
      const approval = this.requestDelegationApproval(
        fromAgent,
        toAgent,
        taskDescription,
        sessionId,
        parent?.controller.signal,
      );
      const approved = parent
        ? await untilAborted(approval, parent.controller.signal)
        : await approval;
      if (!approved) throw new Error(`Delegation to @${toAlias} was denied`);
    }
    parent?.controller.signal.throwIfAborted();
    const session = await this.sessions.get(sessionId);
    if (!session) throw new Error('Delegation session no longer exists');
    if (cwd && session.workspacePath && cwd !== session.workspacePath)
      throw new Error('Delegation workspace does not match the session');
    yield* this.runTurn(
      sessionId,
      toAgent,
      buildTaskRelevantSummary(fromAgent, taskDescription),
      session.workspacePath ?? cwd,
      fromAgent.id,
      parent,
    );
  }

  private async *runTurn(
    sessionId: string,
    agent: Agent,
    text: string,
    cwd?: string,
    delegatedBy?: string,
    parent?: ActiveTask,
  ): AsyncGenerator<StreamEvent> {
    const key = `${sessionId}:${agent.id}`;
    if (this.active.has(key))
      throw new Error('This agent already has an active task in this session');
    const controller = new AbortController();
    const task: SessionTask = {
      id: randomUUID(),
      agentId: agent.id,
      agentAlias: agent.alias,
      parentTaskId: parent?.task.id,
      description: text,
      status: 'running',
      startedAt: new Date().toISOString(),
      partialResult: '',
    };
    const active: ActiveTask = { sessionId, agent, task, controller };
    this.active.set(key, active);
    const abortFromParent = () => controller.abort(parent!.controller.signal.reason);
    parent?.controller.signal.addEventListener('abort', abortFromParent, { once: true });
    if (parent?.controller.signal.aborted) abortFromParent();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let fullText = '';
    let failed = false;
    let cancelled = false;
    let executionTimedOut = false;
    try {
      await this.sessions.appendHistory(sessionId, {
        agentId: agent.id,
        agentAlias: agent.alias,
        role: 'user',
        content: text,
        timestamp: task.startedAt,
        delegatedBy,
        taskId: task.id,
      });
      await this.sessions.saveTask(sessionId, task);
      await this.agents.validateBinding(agent);
      if (this.hooks.prepare) {
        const prepared = await untilAborted(
          this.hooks.prepare(sessionId, agent, controller.signal),
          controller.signal,
        );
        if (prepared) cwd = prepared.cwd;
      }
      controller.signal.throwIfAborted();
      const adapter = this.getAdapter(agent.accountId);
      const existingThreadRef = await this.sessions.getThreadRef(sessionId, agent.id);
      const teammates = await this.listAvailableTeammates(agent.id);
      const introduction = buildAgentIntroduction(agent, teammates);
      const instructions = existingThreadRef
        ? agent.instructions
        : agent.instructions
          ? `${introduction}\n\n${agent.instructions}`
          : introduction;
      const conversationDirectory = await this.hooks.conversationDirectory?.(sessionId);
      const effectiveCwd = cwd ?? conversationDirectory;
      const seconds = this.hooks.timeoutSeconds?.(agent) ?? agent.executionTimeoutSeconds ?? 0;
      if (seconds > 0)
        timer = setTimeout(() => {
          executionTimedOut = true;
          controller.abort(new Error('Task execution timeout'));
        }, seconds * 1000);
      const sessionPermissions = (await this.sessions.get(sessionId))?.agentPermissions?.[agent.id];
      const permissions = effectiveAgentPermissions(agent, sessionPermissions, !cwd);
      const { threadRef } = await untilAborted(
        adapter.submitPrompt(existingThreadRef, text, {
          ...agent,
          ...permissions,
          cwd: effectiveCwd,
          workspaceFree: !cwd,
          conversationDirectory,
          instructions,
          teammatesContext: introduction,
          signal: controller.signal,
          onThreadReady: async (ref) => {
            active.stop = async () => {
              await adapter.cancel?.(ref);
            };
            await this.sessions.setThreadRef(sessionId, agent.id, ref);
          },
        }),
        controller.signal,
      );
      await this.sessions.setThreadRef(sessionId, agent.id, threadRef);
      active.stop = async () => {
        await adapter.cancel?.(threadRef);
      };
      controller.signal.throwIfAborted();
      const iterator = adapter.streamResponse(threadRef)[Symbol.asyncIterator]();
      try {
        for (;;) {
          const next = await untilAborted(iterator.next(), controller.signal);
          if (next.done) break;
          const event = next.value;
          if (['delta', 'message', 'activity', 'activityOutput'].includes(event.type)) {
            task.responseParts = applyResponseEvent(task.responseParts ?? [], event);
            fullText = responseText(task.responseParts);
            task.partialResult = fullText;
            await this.sessions.saveTask(sessionId, task);
          }
          if (event.type === 'error') {
            failed = true;
            cancelled = event.cancelled ?? false;
            task.error = event.message;
          }
          yield event;
        }
      } finally {
        void iterator.return?.().catch(() => {});
      }
      task.status = cancelled ? 'cancelled' : failed ? 'failed' : 'completed';
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') controller.abort(error);
      task.error = error instanceof Error ? error.message : String(error);
      task.status = controller.signal.aborted
        ? executionTimedOut
          ? 'timedOut'
          : 'cancelled'
        : 'failed';
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
      parent?.controller.signal.removeEventListener('abort', abortFromParent);
      // Termination invalidates outstanding child handoffs, approvals and native tool calls.
      if (!controller.signal.aborted) controller.abort(new Error('Parent task finished'));
      this.hooks.finish?.(sessionId, agent);
      if (task.status !== 'completed') void active.stop?.().catch(() => {});
      task.partialResult = fullText;
      task.finishedAt = new Date().toISOString();
      if (task.status === 'running') task.status = 'cancelled';
      try {
        await this.sessions.finishTask(sessionId, task);
      } finally {
        this.active.delete(key);
      }
    }
  }

  cancelAll(): void {
    for (const active of this.active.values())
      active.controller.abort(new Error('Extension stopped'));
  }

  activeTaskId(sessionId: string, agentId: string): string | undefined {
    return this.active.get(`${sessionId}:${agentId}`)?.task.id;
  }

  isActive(sessionId: string, agentId: string): boolean {
    const active = this.active.get(`${sessionId}:${agentId}`);
    return !!active && !active.controller.signal.aborted;
  }

  isAliasActive(sessionId: string, alias: string): boolean {
    return [...this.active.values()].some(
      (active) => active.sessionId === sessionId && active.agent.alias === alias,
    );
  }

  async cancel(sessionId: string, agentAlias: string): Promise<void> {
    const active = [...this.active.values()].find(
      (task) => task.sessionId === sessionId && task.agent.alias === agentAlias,
    );
    if (active) {
      active.controller.abort(new Error('Task cancelled by user'));
      this.hooks.finish?.(sessionId, active.agent);
      return;
    }
    const agent = await this.agents.resolve(agentAlias);
    const adapter: ProviderAdapter = this.getAdapter(agent.accountId);
    if (!adapter.capabilities.cancel || !adapter.cancel)
      throw new Error(`Provider for agent "${agentAlias}" does not support cancellation`);
    const threadRef = await this.sessions.getThreadRef(sessionId, agent.id);
    if (!threadRef)
      throw new Error(
        `No active thread to cancel for agent "${agentAlias}" in session ${sessionId}`,
      );
    await adapter.cancel(threadRef);
  }
}
