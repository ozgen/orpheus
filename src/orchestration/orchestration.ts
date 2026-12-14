import {
  effectiveAgentPermissions,
  narrowPermissions,
  type EffectivePermissions,
} from '../permissions/agentPermissions.ts';
import { applyResponseEvent, responseText } from '../sessions/responseParts.ts';
import { randomUUID } from 'node:crypto';
import type { AgentStore } from '../agents/agents.ts';
import type { Agent } from '../agents/agents.types.ts';
import type { SessionStore } from '../sessions/sessions.ts';
import type { Session, SessionTask } from '../sessions/sessions.types.ts';
import type { ProviderAdapter, StreamEvent } from '../providers/provider.contract.ts';
import {
  buildAgentIntroduction,
  buildTaskRelevantSummary,
  type TeammateInfo,
} from '../context/context.ts';
import { evaluateDelegatedAction, type PermissionDecision } from '../permissions/permissions.ts';

export type AdapterResolver = (accountId: string) => ProviderAdapter;
export type TeammateLister = (excludingAgentId: string) => Promise<TeammateInfo[]>;
/**
 * T042 Provider layer: an actual, lazy connection attempt (reusing
 * `CodexAdapterRegistry.ensureConnected`), never a snapshot of "already
 * connected right now" — an authenticated account that simply hasn't been
 * used yet must not be reported unavailable. Distinct from: account
 * authentication (`AgentStore.validateBinding`, checked independently),
 * provider capability (trivially satisfied today — Codex is the only
 * provider and `submitPrompt`/`streamResponse` are always required core
 * operations), quota availability (no quota-based gate exists anywhere in
 * this codebase, intentionally — Phase 2/aspirational, not built here), and
 * delegationAuthorization (layer 7, a receiving-agent policy, unrelated to
 * connectivity).
 */
export type ProviderAvailabilityCheck = (
  agent: Agent,
) => Promise<{ available: true } | { available: false; reason: string }>;
/** Non-authoritative, non-connecting display hint only (e.g. for a read-only preview) — never a gate. */
export type ProviderConnectionHint = (agent: Agent) => boolean;
export type DelegationApprover = (
  fromAgent: Agent,
  toAgent: Agent,
  taskDescription: string,
  sessionId?: string,
  signal?: AbortSignal,
) => Promise<boolean>;

/**
 * Read-only preview of `evaluateDelegationDecision` plus the Task-layer
 * ceiling, for UI display before a user actually submits a delegation.
 * Never a substitute for the real checks `delegate` runs again in full.
 */
export interface DelegationPreview {
  decision: PermissionDecision;
  crossAccount: boolean;
  alreadyParticipating: boolean;
  permissionCeiling: EffectivePermissions;
  /** Informational only (from `ProviderConnectionHint`) — never gates `decision`; the real connection is lazy and happens at submit time. */
  providerConnected: boolean;
}

export interface ExecutionHooks {
  prepare?: (
    sessionId: string,
    agent: Agent,
    signal: AbortSignal,
  ) => Promise<void | { cwd?: string }>;
  finish?: (sessionId: string, agent: Agent) => void;
  timeoutSeconds?: (agent: Agent) => number;
  conversationDirectory?: (sessionId: string) => Promise<string>;
  /** T042 Global layer: when it returns false, all delegation (manual and agent-initiated) is rejected; direct turns are unaffected. Undefined/omitted means enabled. */
  delegationEnabled?: () => boolean;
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
  private readonly isProviderAvailable: ProviderAvailabilityCheck;
  private readonly connectionHint: ProviderConnectionHint;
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
    isProviderAvailable: ProviderAvailabilityCheck = async () => ({ available: true }),
    connectionHint: ProviderConnectionHint = () => true,
  ) {
    this.agents = agents;
    this.sessions = sessions;
    this.getAdapter = getAdapter;
    this.listAvailableTeammates = listAvailableTeammates;
    this.requestDelegationApproval = requestDelegationApproval;
    this.hooks = hooks;
    this.isProviderAvailable = isProviderAvailable;
    this.connectionHint = connectionHint;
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

  /**
   * T042 layers evaluated together, Session/Account (4/3), given the
   * receiving agent's own layer-7 policy as a starting point. Global (1),
   * Workspace (2) and Task (6) are checked/applied by `delegate`/`retry`
   * themselves around this call; Provider (5) is checked separately via
   * `isProviderAvailable`, as an actual lazy-connect attempt made only at
   * execution time (not here), never as a precondition for computing this
   * decision — see permissions.ts's design comment for the full
   * layer-to-enforcement-point map. Every step here only narrows:
   * `evaluateDelegatedAction`'s `deny` short-circuits first, then a
   * non-participating receiving agent floors to `ask`, then a cross-account
   * hop floors an `allow` to `ask`.
   */
  private evaluateDelegationDecision(
    fromAgent: Agent,
    toAgent: Agent,
    session: Session,
  ): PermissionDecision {
    let decision = evaluateDelegatedAction(toAgent);
    if (decision !== 'deny' && !session.participatingAgentIds.includes(toAgent.id))
      decision = 'ask';
    if (decision === 'allow' && fromAgent.accountId !== toAgent.accountId) decision = 'ask';
    return decision;
  }

  /**
   * T042 Task layer: the receiving task's effective permission can never
   * exceed either the delegating task's own ceiling (propagated through a
   * chain via `parentCeiling`, not just the immediate parent) or the
   * receiving agent's own configuration. Shared by `delegate` and the
   * read-only `previewDelegation`, never duplicated between them.
   */
  private computeDelegationCeiling(
    fromAgent: Agent,
    toAgent: Agent,
    session: Session,
    parentCeiling?: EffectivePermissions,
  ): EffectivePermissions {
    const workspaceFree = !session.workspacePath;
    const fromCeiling =
      parentCeiling ??
      effectiveAgentPermissions(fromAgent, session.agentPermissions?.[fromAgent.id], workspaceFree);
    const toEffective = effectiveAgentPermissions(
      toAgent,
      session.agentPermissions?.[toAgent.id],
      workspaceFree,
    );
    return narrowPermissions(fromCeiling, toEffective);
  }

  /**
   * Read-only preview for UI display (the management page's Delegation tab):
   * resolves/validates both agents and computes the same decision/ceiling
   * `delegate` would, but registers no active task, requests no approval,
   * and calls no adapter beyond the side-effect-free provider-availability
   * check. Never throws; errors come back as `{ error }` since this is
   * purely informational. `delegate` re-runs every check in full when the
   * user actually submits — this preview can never substitute for that.
   */
  async previewDelegation(
    sessionId: string,
    fromAlias: string,
    toAlias: string,
  ): Promise<DelegationPreview | { error: string }> {
    try {
      const fromAgent = await this.agents.resolve(fromAlias);
      const toAgent = await this.agents.resolve(toAlias);
      if (fromAgent.id === toAgent.id) return { error: 'An agent cannot delegate to itself' };
      await this.agents.validateBinding(fromAgent);
      await this.agents.validateBinding(toAgent);
      if (fromAgent.provider !== toAgent.provider)
        return { error: 'Cross-provider delegation is not supported' };
      const session = await this.sessions.get(sessionId);
      if (!session) return { error: 'Delegation session no longer exists' };
      const parent = this.active.get(`${sessionId}:${fromAgent.id}`);
      const decision = this.evaluateDelegationDecision(fromAgent, toAgent, session);
      const permissionCeiling = this.computeDelegationCeiling(
        fromAgent,
        toAgent,
        session,
        parent?.task.permissionCeiling,
      );
      return {
        decision,
        crossAccount: fromAgent.accountId !== toAgent.accountId,
        alreadyParticipating: session.participatingAgentIds.includes(toAgent.id),
        permissionCeiling,
        providerConnected: this.connectionHint(toAgent),
      };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }

  async *delegate(
    sessionId: string,
    fromAlias: string,
    toAlias: string,
    taskDescription: string,
    cwd?: string,
  ): AsyncGenerator<StreamEvent> {
    if (this.hooks.delegationEnabled && !this.hooks.delegationEnabled())
      throw new Error('Agent-to-agent delegation is disabled in Orpheus settings');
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
    const session = await this.sessions.get(sessionId);
    if (!session) throw new Error('Delegation session no longer exists');
    if (cwd && session.workspacePath && cwd !== session.workspacePath)
      throw new Error('Delegation workspace does not match the session');

    const decision = this.evaluateDelegationDecision(fromAgent, toAgent, session);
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

    // T042 Provider layer: an actual lazy-connect attempt, checked only now
    // (after authorization is resolved, so a doomed-anyway request never
    // pays for a connection) — never a snapshot of "already connected."
    const availability = await this.isProviderAvailable(toAgent);
    if (!availability.available)
      throw new Error(`@${toAlias}'s provider could not be connected: ${availability.reason}`);

    const permissionCeiling = this.computeDelegationCeiling(
      fromAgent,
      toAgent,
      session,
      parent?.task.permissionCeiling,
    );

    yield* this.runTurn(
      sessionId,
      toAgent,
      buildTaskRelevantSummary(fromAgent, taskDescription),
      session.workspacePath ?? cwd,
      fromAgent.id,
      parent,
      permissionCeiling,
    );
  }

  /**
   * T059: explicit, user-triggered retry only. Automatic retry is not
   * implemented: Codex's protocol has no signal that positively distinguishes
   * "never dispatched" from "dispatched, outcome unknown," so no automatic
   * retry can be proven side-effect-free. This is retry (a fresh turn,
   * reusing the session's existing provider thread for continuity), never
   * resumption of the interrupted turn itself, which the protocol does not
   * expose. Re-validates every applicable T042 layer against CURRENT state
   * (not just what was true originally) and, for a delegated task, clamps
   * the retried permission to no more than the more restrictive of the
   * original ceiling and the current configuration.
   */
  async *retry(sessionId: string, taskId: string): AsyncGenerator<StreamEvent> {
    const session = await this.sessions.get(sessionId);
    if (!session) throw new Error('Retry session no longer exists');
    const task = await this.sessions.getTask(sessionId, taskId);
    if (!task) throw new Error(`Unknown task: ${taskId}`);
    if (task.status !== 'failed' && task.status !== 'interrupted' && task.status !== 'timedOut')
      throw new Error(`Task is not retryable in its current status: ${task.status}`);
    const agent = await this.agents.get(task.agentId);
    if (!agent) throw new Error('The agent for this task no longer exists');
    await this.agents.validateBinding(agent);

    let permissionCeiling = task.permissionCeiling;
    if (task.delegatedBy) {
      if (this.hooks.delegationEnabled && !this.hooks.delegationEnabled())
        throw new Error('Agent-to-agent delegation is disabled in Orpheus settings');
      const fromAgent = await this.agents.get(task.delegatedBy);
      if (!fromAgent) throw new Error('The delegating agent for this task no longer exists');
      await this.agents.validateBinding(fromAgent);
      const decision = this.evaluateDelegationDecision(fromAgent, agent, session);
      if (decision === 'deny')
        throw new Error(`Retry denied: delegation to @${agent.alias} is no longer permitted`);
      if (decision === 'ask') {
        const approved = await this.requestDelegationApproval(
          fromAgent,
          agent,
          task.description,
          sessionId,
        );
        if (!approved) throw new Error('Retry was denied');
      }
      const availability = await this.isProviderAvailable(agent);
      if (!availability.available)
        throw new Error(
          `@${agent.alias}'s provider could not be connected: ${availability.reason}`,
        );
      const workspaceFree = !session.workspacePath;
      const currentEffective = effectiveAgentPermissions(
        agent,
        session.agentPermissions?.[agent.id],
        workspaceFree,
      );
      permissionCeiling = narrowPermissions(
        task.permissionCeiling ?? currentEffective,
        currentEffective,
      );
    }

    yield* this.runTurn(
      sessionId,
      agent,
      task.description,
      task.workspacePath,
      task.delegatedBy,
      undefined,
      permissionCeiling,
      task,
    );
  }

  private async *runTurn(
    sessionId: string,
    agent: Agent,
    text: string,
    cwd?: string,
    delegatedBy?: string,
    parent?: ActiveTask,
    permissionCeiling?: EffectivePermissions,
    existingTask?: SessionTask,
  ): AsyncGenerator<StreamEvent> {
    const key = `${sessionId}:${agent.id}`;
    if (this.active.has(key))
      throw new Error('This agent already has an active task in this session');
    const controller = new AbortController();
    // T059: a retried task's prior attempt is preserved, never overwritten.
    const previousAttempts = existingTask
      ? [
          ...(existingTask.previousAttempts ?? []),
          {
            status: existingTask.status,
            partialResult: existingTask.partialResult,
            responseParts: existingTask.responseParts,
            error: existingTask.error,
            startedAt: existingTask.startedAt,
            finishedAt: existingTask.finishedAt,
          },
        ]
      : existingTask;
    const task: SessionTask = {
      id: existingTask?.id ?? randomUUID(),
      agentId: agent.id,
      agentAlias: agent.alias,
      parentTaskId: existingTask?.parentTaskId ?? parent?.task.id,
      delegatedBy: existingTask?.delegatedBy ?? delegatedBy,
      description: text,
      status: 'running',
      startedAt: new Date().toISOString(),
      partialResult: '',
      permissionCeiling: permissionCeiling ?? existingTask?.permissionCeiling,
      previousAttempts,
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
      task.workspacePath = effectiveCwd;
      const seconds = this.hooks.timeoutSeconds?.(agent) ?? agent.executionTimeoutSeconds ?? 0;
      if (seconds > 0)
        timer = setTimeout(() => {
          executionTimedOut = true;
          controller.abort(new Error('Task execution timeout'));
        }, seconds * 1000);
      const sessionPermissions = (await this.sessions.get(sessionId))?.agentPermissions?.[agent.id];
      const basePermissions = effectiveAgentPermissions(agent, sessionPermissions, !cwd);
      const permissions = task.permissionCeiling
        ? narrowPermissions(basePermissions, task.permissionCeiling)
        : basePermissions;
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
            task.threadRef = ref;
            await this.sessions.setThreadRef(sessionId, agent.id, ref);
          },
        }),
        controller.signal,
      );
      task.threadRef = threadRef;
      await this.sessions.setThreadRef(sessionId, agent.id, threadRef);
      active.stop = async () => {
        await adapter.cancel?.(threadRef);
      };
      controller.signal.throwIfAborted();
      // Meaningful lifecycle transition (connection established): persist
      // the checkpoint fields now, not only once streaming produces events.
      await this.sessions.saveTask(sessionId, task);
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
