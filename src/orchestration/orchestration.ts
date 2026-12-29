import { eligibleSource, expandsAccess, fallbackReason, type TakeoverRequest } from './takeover.ts';
import { conversationPrompt } from '../context/conversation.ts';
import { skillPrompt } from '../context/skills.ts';
import { ResponseBuffer } from './responseBuffer.ts';
import {
  DelegationAuthorization,
  type DelegationAdmission,
} from '../permissions/delegationAuthorization.ts';
import { SteeringRejectedError } from '../providers/provider.contract.ts';
import {
  effectiveAgentPermissions,
  narrowPermissions,
  type EffectivePermissions,
} from '../permissions/agentPermissions.ts';
import { applyResponseEvent, responseText } from '../sessions/responseParts.ts';
import { randomUUID } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { overlaps, repositoryScope, validateRepositories } from '../permissions/repositories.ts';
import { join } from 'node:path';
import { MAX_TEXT_ATTACHMENT_BYTES } from '../sessions/attachments.types.ts';
import { extractPdfText, PdfExtractionError } from '../storage/pdfTextExtraction.ts';
import type { AgentStore } from '../agents/agents.ts';
import type { Agent } from '../agents/agents.types.ts';
import type { SessionStore } from '../sessions/sessions.ts';
import type {
  CollaborationPlan,
  PlanTask,
  Session,
  SessionTask,
} from '../sessions/sessions.types.ts';
import type { AttachmentRef } from '../sessions/attachments.types.ts';
import type {
  ProviderAdapter,
  PromptAttachment,
  ResponsePart,
  StreamEvent,
} from '../providers/provider.contract.ts';
import {
  buildAgentIntroduction,
  buildPlanTaskPrompt,
  buildTaskRelevantSummary,
  type DelegationTool,
  type TeammateInfo,
} from '../context/context.ts';
import { type PermissionDecision } from '../permissions/permissions.ts';

export type AdapterResolver = (accountId: string) => ProviderAdapter;
export type TeammateLister = (excludingAgentId: string) => Promise<TeammateInfo[]>;
// Attempt a lazy connection; an unused authenticated account may still be available.
export type ProviderAvailabilityCheck = (
  agent: Agent,
) => Promise<{ available: true } | { available: false; reason: string }>;
// Display hint only; never use this snapshot to authorize execution.
export type ProviderConnectionHint = (agent: Agent) => boolean;
export type DelegationApprover = (
  fromAgent: Agent,
  toAgent: Agent,
  taskDescription: string,
  sessionId?: string,
  signal?: AbortSignal,
) => Promise<boolean>;

export interface DelegationPreview {
  authorizationGrantId?: string;
  decision: PermissionDecision;
  crossAccount: boolean;
  alreadyParticipating: boolean;
  permissionCeiling: EffectivePermissions;
  // Informational only; the connection is attempted at submission.
  providerConnected: boolean;
}

// Model/UI-supplied task shape: assignee is a convenience alias, resolved and
// persisted as an immutable agent id by resolvePlanTasks before anything is stored.
export interface PlanTaskInput {
  id: string;
  description: string;
  acceptanceCriteria: string;
  suggestedAssigneeAlias?: string;
  dependsOn?: string[];
}

export interface PlanTaskAssigneeStatus {
  agentId?: string;
  alias?: string;
  displayName?: string;
  status:
    'unassigned' | 'unknownAgent' | 'self' | 'eligible' | 'requiresAuthorization' | 'unavailable';
  reason?: string;
}

export interface PlanPreview {
  plan: CollaborationPlan;
  // Keyed by PlanTask.id.
  assignees: Record<string, PlanTaskAssigneeStatus>;
}

export interface ExecutionHooks {
  reserveWriter?: (paths: string[], unrestricted: boolean) => Promise<() => Promise<void>>;
  questions?: (
    sessionId: string,
    agent: Agent,
  ) => import('../providers/codex/userInput.ts').AnswerQuestions;
  delegationCeilingSupported?: (agent: Agent, permissions: EffectivePermissions) => boolean;
  prepare?: (
    sessionId: string,
    agent: Agent,
    signal: AbortSignal,
  ) => Promise<void | { cwd?: string }>;
  turnStarted?: (sessionId: string, agent: Agent) => Promise<void>;
  finish?: (sessionId: string, agent: Agent) => void;
  timeoutSeconds?: (agent: Agent) => number;
  conversationDirectory?: (sessionId: string) => Promise<string>;
  // Disables delegation only; omission leaves delegation enabled.
  delegationEnabled?: () => boolean;
  // Codex-only; real per-account readiness, not just the configured setting. Omission
  // means its dynamic-tool mechanism, not MCP.
  mcpDelegationActive?: (agent: Agent) => boolean;
  // Lazy-connects without prepare()'s unrelated workspace/permission setup.
  ensureConnected?: (agent: Agent) => Promise<ProviderAdapter>;
}

function toPromptAttachment(attachment: AttachmentRef): PromptAttachment {
  return {
    path: attachment.storagePath,
    originalName: attachment.originalName,
    mimeType: attachment.mimeType,
    kind: attachment.kind,
  };
}

// Throws rather than silently dropping an attachment the adapter never declared support for.
// A PDF going to a provider without native PDF delivery falls back to local text-layer
// extraction (never OCR) when the provider at least supports text attachments; the extracted
// text is written to a short-lived temp file cleaned up by the returned cleanup() once the
// turn's submitPrompt() call has returned, since no persisted AttachmentRef ever points at it.
async function resolvePromptAttachments(
  adapter: ProviderAdapter,
  attachments: AttachmentRef[] | undefined,
): Promise<{ attachments: PromptAttachment[] | undefined; cleanup: () => Promise<void> }> {
  if (!attachments?.length) return { attachments: undefined, cleanup: async () => {} };
  const support = adapter.capabilities.attachments;
  const tempFiles: string[] = [];
  const resolved: PromptAttachment[] = [];
  for (const attachment of attachments) {
    if (attachment.kind === 'pdf' && !support?.pdf) {
      if (!support?.text) throw new Error('This provider does not support pdf attachments');
      let text: string;
      try {
        text = await extractPdfText(attachment.storagePath, MAX_TEXT_ATTACHMENT_BYTES);
      } catch (error) {
        throw error instanceof PdfExtractionError
          ? new Error(`Cannot send "${attachment.originalName}": ${error.message}`)
          : error;
      }
      const tempPath = join(tmpdir(), `orpheus-pdf-extract-${randomUUID()}.txt`);
      await writeFile(tempPath, text, 'utf8');
      tempFiles.push(tempPath);
      resolved.push({
        path: tempPath,
        originalName: `${attachment.originalName} (extracted text)`,
        mimeType: 'text/plain',
        kind: 'text',
      });
      continue;
    }
    const supported = attachment.kind === 'image' ? support?.images : support?.text;
    if (attachment.kind !== 'pdf' && !supported)
      throw new Error(`This provider does not support ${attachment.kind} attachments`);
    resolved.push(toPromptAttachment(attachment));
  }
  return {
    attachments: resolved,
    cleanup: async () => {
      await Promise.all(tempFiles.map((path) => rm(path, { force: true })));
    },
  };
}

function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

import type { RepositoryTicket } from '../permissions/repositoryGrants.ts';
interface ActiveTask {
  ticket?: RepositoryTicket;
  sessionId: string;
  agent: Agent;
  task: SessionTask;
  controller: AbortController;
  pauseForApproval?: () => () => void;
  stop?: () => Promise<void>;
  writer?: { paths: string[]; unrestricted: boolean };
}

class ExtensionStopped extends Error {}

export class Orchestration {
  private readonly agents: AgentStore;
  private readonly sessions: SessionStore;
  private readonly getAdapter: AdapterResolver;
  private readonly listAvailableTeammates: TeammateLister;
  private readonly isProviderAvailable: ProviderAvailabilityCheck;
  private readonly connectionHint: ProviderConnectionHint;
  private readonly requestDelegationApproval: DelegationApprover;
  private readonly hooks: ExecutionHooks;
  private readonly authorization: DelegationAuthorization;
  private readonly pendingAccess = new Map<string, RepositoryTicket>();
  private readonly active = new Map<string, ActiveTask>();
  private readonly repositoryWriters = new Map<string, ActiveTask>();
  // sessionId:agentAlias of in-flight compact() calls; guards against the active map below too.
  private readonly compacting = new Set<string>();
  // sessionId:planId of in-flight plan executions; `current` is the exact task owned right now.
  private readonly planExecutions = new Map<
    string,
    {
      cancelled?: boolean;
      current?: { planTaskId: string; agentId: string; alias: string; sessionTaskId: string };
    }
  >();

  get hasActiveWork() {
    return !!(this.active.size || this.compacting.size || this.planExecutions.size);
  }

  constructor(
    agents: AgentStore,
    sessions: SessionStore,
    getAdapter: AdapterResolver,
    listAvailableTeammates: TeammateLister,
    requestDelegationApproval: DelegationApprover = async () => false,
    hooks: ExecutionHooks = {},
    isProviderAvailable: ProviderAvailabilityCheck = async () => ({ available: true }),
    connectionHint: ProviderConnectionHint = () => true,
    authorization?: DelegationAuthorization,
  ) {
    this.agents = agents;
    this.sessions = sessions;
    this.getAdapter = getAdapter;
    this.listAvailableTeammates = listAvailableTeammates;
    this.requestDelegationApproval = requestDelegationApproval;
    this.hooks = hooks;
    this.isProviderAvailable = isProviderAvailable;
    this.connectionHint = connectionHint;
    this.authorization =
      authorization ??
      new DelegationAuthorization(
        { get: async () => undefined, store: async () => {}, delete: async () => {} },
        agents,
        sessions,
      );
  }

  onProgress?: (sessionId: string, task: SessionTask) => void;
  liveTask(sessionId: string, task: SessionTask): SessionTask {
    const active = this.active.get(`${sessionId}:${task.agentId}`)?.task;
    if (task.status !== 'running' || active?.id !== task.id || active.startedAt !== task.startedAt)
      return task;
    return { ...task, partialResult: active.partialResult, responseParts: active.responseParts };
  }

  onIdle?: (sessionId: string, agentId: string) => void;

  async *takeover(
    sessionId: string,
    target: Agent,
    text: string,
    request: TakeoverRequest,
  ): AsyncGenerator<StreamEvent> {
    const { source, link } = request;
    const session = await this.sessions.get(sessionId);
    const current = session?.tasks?.find((t) => t.id === source.id);
    const agent = await this.agents.get(target.id);
    if (
      !text.trim() ||
      !session ||
      !current ||
      !agent ||
      agent.alias !== target.alias ||
      agent.accountId !== target.accountId ||
      !eligibleSource(session, current) ||
      current.startedAt !== source.startedAt ||
      current.finishedAt !== source.finishedAt ||
      current.agentId === target.id ||
      current.takeover?.visited.includes(target.id) ||
      this.isActive(sessionId, current.agentId)
    )
      throw new Error('The task or recipient changed. Review the handover again.');
    const from = await this.agents.get(current.agentId);
    if (!from || from.accountId !== current.recipientAccountId || from.alias !== current.agentAlias)
      throw new Error('The source agent or account changed.');
    if (
      link.automatic &&
      (!current.failureReason ||
        current.status !== 'failed' ||
        expandsAccess(current, agent, session))
    )
      throw new Error('A manual handover is required for this task or permission change.');
    await request.validate();
    yield* this.runTurn(
      sessionId,
      agent,
      text,
      session.workspacePath ?? undefined,
      link.automatic ? from.id : undefined,
      undefined,
      link.automatic ? current.permissionCeiling : undefined,
      undefined,
      text,
      undefined,
      undefined,
      request,
    );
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

  async enqueue(
    sessionId: string,
    agentId: string,
    text: string,
    attachments?: AttachmentRef[],
    draftIds?: string[],
    expectedAccountId?: string,
    reviewFor?: SessionTask['reviewFor'],
    returnThreadRef?: string,
    skills?: SessionTask['skills'],
    ticket?: RepositoryTicket,
    conversation?: SessionTask['conversation'],
  ): Promise<SessionTask> {
    const agent = await this.agents.get(agentId);
    if (!agent || !text.trim()) throw new Error('Agent or prompt is unavailable');
    if (expectedAccountId && expectedAccountId !== agent.accountId)
      throw new Error('Recipient account changed. Review the recipient before sending.');
    const task: SessionTask = {
      id: randomUUID(),
      agentId,
      agentAlias: agent.alias,
      description: text,
      attachments,
      recipientAccountId: agent.accountId,
      reviewFor,
      returnThreadRef,
      skills,
      conversation,
      scopedRepositoryTurn: ticket ? true : undefined,
      status: 'queued',
      startedAt: new Date().toISOString(),
      partialResult: '',
    };
    if (ticket) this.pendingAccess.set(task.id, ticket);
    try {
      await this.sessions.enqueue(sessionId, task, draftIds);
    } catch (error) {
      this.pendingAccess.delete(task.id);
      throw error;
    }
    return task;
  }

  forgetRepositoryRequests(ids: string[]) {
    for (const id of ids) this.pendingAccess.delete(id);
  }
  async *drainQueue(
    sessionId: string,
    agentId: string,
    shouldContinue: () => boolean = () => true,
    taskId?: string,
    onClaim?: (id: string) => void,
  ): AsyncGenerator<StreamEvent> {
    if (taskId && this.active.has(`${sessionId}:${agentId}`))
      throw new Error('This agent already has an active turn');
    while (shouldContinue() && !this.active.has(`${sessionId}:${agentId}`)) {
      const task = await this.sessions.claimNextQueuedTask(sessionId, agentId, taskId);
      if (!task) {
        if (taskId)
          throw new Error('Prompt is no longer available or the agent already has a reserved turn');
        return;
      }
      onClaim?.(task.id);
      try {
        const agent = await this.agents.get(agentId);
        if (!agent) throw new Error('Queued agent no longer exists');
        if (task.recipientAccountId && agent.accountId !== task.recipientAccountId)
          throw new Error('Recipient account changed. Review and resubmit the prompt.');
        yield* this.runTurn(
          sessionId,
          agent,
          task.description,
          undefined,
          undefined,
          undefined,
          undefined,
          task,
        );
      } catch (error) {
        const stored = await this.sessions.getTask(sessionId, task.id);
        if (stored?.status === 'dispatching')
          await this.sessions.finishTask(sessionId, {
            ...stored,
            status: 'failed',
            error: String(error),
            finishedAt: new Date().toISOString(),
          });
        await this.sessions.setQueuePaused(sessionId, agentId, true);
        throw error;
      }
      if ((await this.sessions.getTask(sessionId, task.id))?.status !== 'completed') {
        await this.sessions.setQueuePaused(sessionId, agentId, true);
        return;
      }
      if (taskId) return;
    }
  }

  async steer(
    sessionId: string,
    agentId: string,
    taskId: string,
    turnId: string,
    text: string,
    queuedTaskId?: string,
  ): Promise<void> {
    const active = this.active.get(`${sessionId}:${agentId}`);
    if (
      !active ||
      active.task.id !== taskId ||
      !active.task.threadRef ||
      active.controller.signal.aborted
    )
      throw new SteeringRejectedError('The active task changed');
    const adapter = this.getAdapter(active.agent.accountId);
    if (!adapter.capabilities.steer || !adapter.steer)
      throw new SteeringRejectedError('Provider does not support steering');
    await adapter.steer(active.task.threadRef, text, turnId);
    if (queuedTaskId) {
      await this.sessions.settleQueuedSteering(sessionId, queuedTaskId, 'accepted');
      return;
    }
    await this.sessions.appendHistory(sessionId, {
      agentId,
      agentAlias: active.agent.alias,
      taskId,
      steered: true,
      role: 'user',
      content: text,
      timestamp: new Date().toISOString(),
    });
  }

  canSteer(sessionId: string, agentId: string): boolean {
    const active = this.active.get(`${sessionId}:${agentId}`);
    if (!active?.task.threadRef || active.controller.signal.aborted) return false;
    const adapter = this.getAdapter(active.agent.accountId);
    return (
      !!adapter.capabilities.steer &&
      !!adapter.steer &&
      !!adapter.activeTurnId?.(active.task.threadRef)
    );
  }

  async steerQueued(
    sessionId: string,
    agentId: string,
    id: string,
    taskId: string,
    turnId: string,
  ): Promise<void> {
    if (
      !this.canSteer(sessionId, agentId) ||
      this.activeTaskId(sessionId, agentId) !== taskId ||
      this.activeTurnId(sessionId, agentId) !== turnId
    )
      throw new SteeringRejectedError('The active turn changed');
    const task = await this.sessions.reserveQueuedSteering(sessionId, agentId, id, taskId, turnId);
    try {
      const active = this.active.get(`${sessionId}:${agentId}`);
      if (task.recipientAccountId && task.recipientAccountId !== active?.agent.accountId)
        throw new SteeringRejectedError(
          'Recipient account changed. Review and resubmit the prompt.',
        );
      await this.steer(sessionId, agentId, taskId, turnId, task.description, id);
    } catch (error) {
      await this.sessions.settleQueuedSteering(
        sessionId,
        id,
        error instanceof SteeringRejectedError ? 'rejected' : 'uncertain',
      );
      throw error;
    }
  }

  activeTurnId(sessionId: string, agentId: string): string | undefined {
    const active = this.active.get(`${sessionId}:${agentId}`);
    return active?.task.threadRef
      ? this.getAdapter(active.agent.accountId).activeTurnId?.(active.task.threadRef)
      : undefined;
  }

  // Claude/Copilot only ever get the MCP tool; Codex depends on the active mechanism.
  private delegationToolFor(agent: Agent): DelegationTool | undefined {
    switch (agent.provider) {
      case 'codex':
        return this.hooks.mcpDelegationActive?.(agent) ? 'delegate_task' : 'delegate_to_agent';
      case 'claude':
      case 'copilot':
        return 'delegate_task';
      default:
        return undefined;
    }
  }

  // Session and account checks can only narrow the receiving agent's authorization.
  // Global, workspace, provider and task checks run separately during execution.
  private evaluateDelegationDecision(
    fromAgent: Agent,
    toAgent: Agent,
    session: Session,
  ): Promise<PermissionDecision> {
    return this.authorization.decision(session.id, fromAgent.id, toAgent.id);
  }

  // Propagate the parent ceiling so nested delegation cannot regain permissions.
  private computeDelegationCeiling(
    fromAgent: Agent,
    toAgent: Agent,
    session: Session,
    parentCeiling?: EffectivePermissions,
  ): EffectivePermissions {
    const ticket = this.active.get(session.id + ':' + fromAgent.id)?.ticket;
    if (ticket) session = { ...session, repositories: ticket.repositories };
    const workspaceFree = !session.workspacePath;
    const fromCeiling =
      parentCeiling ??
      effectiveAgentPermissions(fromAgent, session.agentPermissions?.[fromAgent.id], workspaceFree);
    const toEffective = effectiveAgentPermissions(
      toAgent,
      session.agentPermissions?.[toAgent.id],
      workspaceFree,
    );
    const ceiling = narrowPermissions(fromCeiling, toEffective);
    if (session.repositories) {
      const source = repositoryScope(session.repositories, fromAgent, fromCeiling.permissionMode);
      const target = repositoryScope(session.repositories, toAgent, ceiling.permissionMode);
      if (
        target.some(
          (t) =>
            !source.some(
              (s) => s.path === t.path && (t.mode === 'readOnly' || s.mode === 'workspaceWrite'),
            ),
        )
      )
        throw new Error('Delegation would expand repository access.');
      if (ceiling.permissionMode === 'dangerFullAccess') ceiling.permissionMode = 'workspaceWrite';
    }
    return ceiling;
  }

  // Informational only; submission repeats all authorization checks.
  async previewDelegation(
    sessionId: string,
    fromAlias: string,
    toAlias: string,
  ): Promise<DelegationPreview | { error: string }> {
    try {
      if (this.hooks.delegationEnabled && !this.hooks.delegationEnabled())
        return { error: 'Agent-to-agent delegation is disabled in Orpheus settings' };
      const fromAgent = await this.agents.resolve(fromAlias);
      const toAgent = await this.agents.resolve(toAlias);
      if (fromAgent.id === toAgent.id) return { error: 'An agent cannot delegate to itself' };
      await this.agents.validateBinding(fromAgent);
      await this.agents.validateBinding(toAgent);
      const session = await this.sessions.get(sessionId);
      if (!session) return { error: 'Delegation session no longer exists' };
      const parent = this.active.get(`${sessionId}:${fromAgent.id}`);
      const authorization = await this.authorization.evaluation(
        sessionId,
        fromAgent.id,
        toAgent.id,
      );
      const decision = authorization.decision;
      const permissionCeiling = this.computeDelegationCeiling(
        fromAgent,
        toAgent,
        session,
        parent?.task.permissionCeiling,
      );
      if (
        this.hooks.delegationCeilingSupported &&
        !this.hooks.delegationCeilingSupported(toAgent, permissionCeiling)
      )
        return { error: 'Receiving provider cannot enforce the inherited permission ceiling' };
      return {
        decision,
        authorizationGrantId: authorization.grantId,
        crossAccount: fromAgent.accountId !== toAgent.accountId,
        alreadyParticipating: session.participatingAgentIds.includes(toAgent.id),
        permissionCeiling,
        providerConnected: this.connectionHint(toAgent),
      };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }

  async eligibleTeammates(
    sessionId: string,
    fromAlias: string,
    candidates: TeammateInfo[],
  ): Promise<TeammateInfo[]> {
    const eligible = await Promise.all(
      candidates.map(async (teammate) => {
        const preview = await this.previewDelegation(sessionId, fromAlias, teammate.alias);
        return !('error' in preview) && preview.decision !== 'deny';
      }),
    );
    return candidates.filter((_, index) => eligible[index]);
  }

  // Validates task structure and resolves each assignee alias to an immutable agent id.
  private async resolvePlanTasks(tasks: PlanTaskInput[]): Promise<PlanTask[]> {
    if (!tasks.length) throw new Error('A plan must include at least one task');
    const ids = new Set<string>();
    for (const task of tasks) {
      if (!task.id?.trim()) throw new Error('Every plan task requires a non-empty id');
      if (!task.description?.trim())
        throw new Error(`Task "${task.id}" requires a non-empty description`);
      if (!task.acceptanceCriteria?.trim())
        throw new Error(`Task "${task.id}" requires non-empty acceptance criteria`);
      if (ids.has(task.id)) throw new Error(`Duplicate plan task id: "${task.id}"`);
      ids.add(task.id);
    }
    const byId = new Map(tasks.map((task) => [task.id, task]));
    for (const task of tasks) {
      if (task.dependsOn?.includes(task.id))
        throw new Error(`Task "${task.id}" cannot depend on itself`);
      for (const dependency of task.dependsOn ?? [])
        if (!ids.has(dependency))
          throw new Error(`Task "${task.id}" depends on unknown task "${dependency}"`);
    }
    const visiting = new Set<string>();
    const visited = new Set<string>();
    const visit = (id: string): void => {
      if (visited.has(id)) return;
      if (visiting.has(id))
        throw new Error(`Plan tasks contain a dependency cycle involving "${id}"`);
      visiting.add(id);
      for (const dependency of byId.get(id)?.dependsOn ?? []) visit(dependency);
      visiting.delete(id);
      visited.add(id);
    };
    for (const task of tasks) visit(task.id);

    const resolved: PlanTask[] = [];
    for (const task of tasks) {
      let suggestedAssigneeAgentId: string | undefined;
      let suggestedAssigneeAlias: string | undefined;
      if (task.suggestedAssigneeAlias?.trim()) {
        const assignee = await this.agents.resolve(task.suggestedAssigneeAlias);
        suggestedAssigneeAgentId = assignee.id;
        suggestedAssigneeAlias = assignee.alias;
      }
      resolved.push({
        id: task.id,
        description: task.description,
        acceptanceCriteria: task.acceptanceCriteria,
        suggestedAssigneeAgentId,
        suggestedAssigneeAlias,
        dependsOn: task.dependsOn,
      });
    }
    return resolved;
  }

  // No fixed "coordinator" role. Approving records a decision only; it dispatches nothing.
  async proposePlan(
    sessionId: string,
    fromAlias: string,
    objective: string,
    tasks: PlanTaskInput[],
  ): Promise<CollaborationPlan> {
    if (this.hooks.delegationEnabled && !this.hooks.delegationEnabled())
      throw new Error('Agent-to-agent delegation is disabled in Orpheus settings');
    if (!objective.trim()) throw new Error('A plan requires a non-empty objective');
    const fromAgent = await this.agents.resolve(fromAlias);
    await this.agents.validateBinding(fromAgent);
    const session = await this.sessions.get(sessionId);
    if (!session) throw new Error('Plan session no longer exists');
    const resolvedTasks = await this.resolvePlanTasks(tasks);
    const plan: CollaborationPlan = {
      id: randomUUID(),
      objective,
      proposedByAgentId: fromAgent.id,
      proposedByAlias: fromAgent.alias,
      status: 'pending',
      tasks: resolvedTasks,
      createdAt: new Date().toISOString(),
      revision: 1,
    };
    await this.sessions.proposePlan(sessionId, plan);
    return plan;
  }

  // User-only: reachable from the chat webview, never from an MCP tool or agent.
  async updatePlanTasks(
    sessionId: string,
    planId: string,
    expectedRevision: number,
    objective: string | undefined,
    tasks: PlanTaskInput[],
  ): Promise<void> {
    if (this.hooks.delegationEnabled && !this.hooks.delegationEnabled())
      throw new Error('Agent-to-agent delegation is disabled in Orpheus settings');
    if (objective !== undefined && !objective.trim())
      throw new Error('A plan requires a non-empty objective');
    const resolvedTasks = await this.resolvePlanTasks(tasks);
    await this.sessions.updatePlan(sessionId, planId, expectedRevision, objective, resolvedTasks);
  }

  // User-only. Rejection is always allowed; approval revalidates assignments.
  async decidePlan(
    sessionId: string,
    planId: string,
    expectedRevision: number,
    decision: 'approved' | 'rejected',
    reason?: string,
  ): Promise<void> {
    const bindings = new Map<string, string>();
    if (decision === 'approved') {
      if (this.hooks.delegationEnabled && !this.hooks.delegationEnabled())
        throw new Error('Agent-to-agent delegation is disabled in Orpheus settings');
      const session = await this.sessions.get(sessionId);
      if (!session) throw new Error('Plan session no longer exists');
      const plan = session.plans?.find((p) => p.id === planId);
      if (!plan) throw new Error('Unknown plan');
      const proposer = await this.agents.get(plan.proposedByAgentId);
      if (!proposer) throw new Error('The coordinating agent no longer exists');
      bindings.set(proposer.id, proposer.accountId);
      const inputs: PlanTaskInput[] = [];
      for (const task of plan.tasks) {
        let suggestedAssigneeAlias: string | undefined;
        if (task.suggestedAssigneeAgentId) {
          const assignee = await this.agents.get(task.suggestedAssigneeAgentId);
          if (!assignee)
            throw new Error(
              `Cannot approve: the suggested assignee for task "${task.id}" is no longer a configured agent`,
            );
          bindings.set(assignee.id, assignee.accountId);
          suggestedAssigneeAlias = assignee.alias;
        }
        inputs.push({
          id: task.id,
          description: task.description,
          acceptanceCriteria: task.acceptanceCriteria,
          suggestedAssigneeAlias,
          dependsOn: task.dependsOn,
        });
      }
      await this.resolvePlanTasks(inputs);
    }
    await this.sessions.decidePlan(
      sessionId,
      planId,
      expectedRevision,
      decision,
      reason,
      decision === 'approved' ? Object.fromEntries(bindings) : undefined,
    );
  }

  // Informational only; classifies each assignee by reusing previewDelegation.
  async previewPlan(sessionId: string, planId: string): Promise<PlanPreview | { error: string }> {
    try {
      const session = await this.sessions.get(sessionId);
      if (!session) return { error: 'Plan session no longer exists' };
      const plan = session.plans?.find((p) => p.id === planId);
      if (!plan) return { error: 'Plan no longer exists' };
      const proposer = await this.agents.get(plan.proposedByAgentId);
      const assignees: Record<string, PlanTaskAssigneeStatus> = {};
      for (const task of plan.tasks) {
        if (!task.suggestedAssigneeAgentId) {
          assignees[task.id] = { status: 'unassigned' };
          continue;
        }
        const assignee = await this.agents.get(task.suggestedAssigneeAgentId);
        if (!assignee) {
          assignees[task.id] = {
            status: 'unknownAgent',
            reason: 'This agent is no longer configured',
          };
          continue;
        }
        const base = {
          agentId: assignee.id,
          alias: assignee.alias,
          displayName: assignee.displayName,
        };
        if (!proposer) {
          assignees[task.id] = {
            ...base,
            status: 'unknownAgent',
            reason: 'The proposing agent no longer exists',
          };
          continue;
        }
        if (assignee.id === proposer.id) {
          assignees[task.id] = { ...base, status: 'self' };
          continue;
        }
        const preview = await this.previewDelegation(sessionId, proposer.alias, assignee.alias);
        if ('error' in preview) {
          assignees[task.id] = { ...base, status: 'unavailable', reason: preview.error };
        } else if (preview.decision === 'deny') {
          assignees[task.id] = {
            ...base,
            status: 'unavailable',
            reason: 'This agent does not accept delegated tasks',
          };
        } else if (preview.decision === 'ask') {
          assignees[task.id] = {
            ...base,
            status: 'requiresAuthorization',
            reason: preview.providerConnected
              ? 'No matching authorization yet; manual approval will be requested when delegated'
              : 'No matching authorization yet, and the provider is not currently connected',
          };
        } else {
          assignees[task.id] = {
            ...base,
            status: 'eligible',
            reason: preview.providerConnected
              ? undefined
              : 'Authorized, but the provider is not currently connected',
          };
        }
      }
      return { plan, assignees };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }

  // Exact identity of the task a plan run is dispatching right now, for UI correlation
  // and ownership-checked cancellation — never derived from mutable alias lookups.
  getActivePlanTask(
    sessionId: string,
    planId: string,
  ): { planTaskId: string; agentId: string; alias: string; sessionTaskId: string } | undefined {
    return this.planExecutions.get(`${sessionId}:${planId}`)?.current;
  }

  // Reads the real outcome of a plan-dispatched task after a thrown error, cleaning up
  // an orphaned row if the provider call never reserved it (e.g. admission denied).
  private async resolveFailedPlanTaskOutcome(
    sessionId: string,
    sessionTaskId: string,
    error: unknown,
  ): Promise<{ status: 'failed' | 'cancelled' | 'interrupted'; resultSummary?: string }> {
    const message = error instanceof Error ? error.message : String(error);
    const task = await this.sessions.getTask(sessionId, sessionTaskId);
    if (!task) return { status: 'failed', resultSummary: message };
    if (task.status === 'queued') {
      await this.sessions.manageQueue(sessionId, task.agentId, 'remove', [task.id]).catch(() => {});
      return { status: 'failed', resultSummary: message };
    }
    if (task.status === 'dispatching') {
      const status = [...this.planExecutions.values()].some(
        (owner) => owner.cancelled && owner.current?.sessionTaskId === sessionTaskId,
      )
        ? 'cancelled'
        : 'failed';
      await this.sessions.finishTask(sessionId, {
        ...task,
        status,
        error: message,
        finishedAt: new Date().toISOString(),
      });
      return { status, resultSummary: message };
    }
    if (task.status === 'cancelled' || task.status === 'interrupted')
      return { status: task.status, resultSummary: task.error ?? message };
    return { status: 'failed', resultSummary: task.error ?? message };
  }

  // Sequential: one task at a time, in dependency order. Stops on the first failure.
  async *startPlanExecution(
    sessionId: string,
    planId: string,
    retryInterruptedTaskId?: string,
  ): AsyncGenerator<StreamEvent> {
    const key = `${sessionId}:${planId}`;
    if (this.planExecutions.has(key)) throw new Error('This plan is already executing');
    const owner: {
      cancelled?: boolean;
      current?: { planTaskId: string; agentId: string; alias: string; sessionTaskId: string };
    } = {};
    this.planExecutions.set(key, owner);
    try {
      const session0 = await this.sessions.get(sessionId);
      if (!session0) throw new Error('Plan session no longer exists');
      const plan0 = session0.plans?.find((p) => p.id === planId);
      if (!plan0) throw new Error('Unknown plan');
      if (plan0.status !== 'approved') throw new Error('Only an approved plan can be executed');
      const coordinator = await this.agents.get(plan0.proposedByAgentId);
      if (!coordinator) throw new Error('The coordinating agent no longer exists');
      const checkAccount = (agent: Agent) => {
        if (plan0.approvedAccounts && plan0.approvedAccounts[agent.id] !== agent.accountId)
          throw new Error(
            `@${agent.alias}'s account changed since approval. Review the plan again.`,
          );
      };
      checkAccount(coordinator);
      await this.agents.validateBinding(coordinator);
      for (const task of plan0.tasks) {
        if (!task.suggestedAssigneeAgentId)
          throw new Error(`Task "${task.id}" has no assignee; edit the plan before executing`);
        const assigned = await this.agents.get(task.suggestedAssigneeAgentId);
        if (!assigned)
          throw new Error(`Assignee for task "${task.id}" is no longer a configured agent`);
        checkAccount(assigned);
      }
      await this.sessions.startPlanExecution(sessionId, planId, retryInterruptedTaskId);

      for (;;) {
        const session = await this.sessions.get(sessionId);
        const plan = session?.plans?.find((p) => p.id === planId);
        const execution = plan?.execution;
        if (!plan || !execution) return;
        if (execution.status === 'pausing') {
          await this.sessions.finishPlanExecutionTransition(sessionId, planId, 'paused');
          return;
        }
        if (execution.status === 'cancelling') {
          await this.sessions.finishPlanExecutionTransition(sessionId, planId, 'cancelled');
          return;
        }
        if (execution.status !== 'running') return;

        const next = plan.tasks.find((task) => {
          const run = execution.taskRuns[task.id];
          return (
            run?.status === 'pending' &&
            (task.dependsOn ?? []).every((dep) => execution.taskRuns[dep]?.status === 'completed')
          );
        });
        if (!next) {
          const allCompleted = plan.tasks.every(
            (task) => execution.taskRuns[task.id]?.status === 'completed',
          );
          await this.sessions.finishPlanExecutionTransition(
            sessionId,
            planId,
            allCompleted ? 'completed' : 'failed',
          );
          return;
        }

        const assignee = await this.agents.get(next.suggestedAssigneeAgentId!);
        if (!assignee) {
          await this.sessions.finishPlanTaskRun(sessionId, planId, next.id, {
            status: 'failed',
            resultSummary: 'Assignee is no longer a configured agent',
          });
          await this.sessions.finishPlanExecutionTransition(sessionId, planId, 'failed');
          return;
        }
        const sessionTaskId = randomUUID();
        const prompt = buildPlanTaskPrompt(next, plan);
        if (
          !(await this.sessions.recordPlanTaskDispatch(sessionId, planId, next.id, sessionTaskId))
        )
          continue;
        owner.current = {
          planTaskId: next.id,
          agentId: assignee.id,
          alias: assignee.alias,
          sessionTaskId,
        };

        let parts: ResponsePart[] = [];
        let markedRunning = false;
        try {
          let iterator: AsyncGenerator<StreamEvent>;
          checkAccount(assignee);
          const reserved: SessionTask = {
            id: sessionTaskId,
            repositoryRevision: (await this.sessions.get(sessionId))?.repositoryRevision,
            agentId: assignee.id,
            agentAlias: assignee.alias,
            recipientAccountId: assignee.accountId,
            delegatedBy: assignee.id === coordinator.id ? undefined : coordinator.id,
            description: prompt,
            status: 'dispatching',
            startedAt: new Date().toISOString(),
            partialResult: '',
          };
          // Keep plan work out of the ordinary queue so a background drain cannot claim it.
          await this.sessions.saveTask(sessionId, reserved);
          if (assignee.id === plan.proposedByAgentId) {
            iterator = this.runTurn(
              sessionId,
              assignee,
              prompt,
              undefined,
              undefined,
              undefined,
              undefined,
              reserved,
            );
          } else {
            iterator = this.delegate(
              sessionId,
              coordinator.alias,
              assignee.alias,
              prompt,
              undefined,
              sessionTaskId,
              coordinator,
            );
          }
          // Let the inner generator finish naturally; throwing mid-loop would close it
          // early and skip its own final status write.
          let failureMessage: string | undefined;
          for await (const event of iterator) {
            if (!markedRunning) {
              markedRunning = true;
              await this.sessions.markPlanTaskRunning(sessionId, planId, next.id);
            }
            parts = applyResponseEvent(parts, event);
            yield event;
            if (event.type === 'error') failureMessage = event.message;
          }
          if (failureMessage !== undefined)
            throw new Error(failureMessage || 'Provider task failed');
          await this.sessions.finishPlanTaskRun(sessionId, planId, next.id, {
            status: 'completed',
            resultSummary: responseText(parts),
          });
        } catch (error) {
          const outcome = await this.resolveFailedPlanTaskOutcome(sessionId, sessionTaskId, error);
          await this.sessions.finishPlanTaskRun(sessionId, planId, next.id, outcome);
          const latest = (await this.sessions.get(sessionId))?.plans?.find((p) => p.id === planId);
          await this.sessions.finishPlanExecutionTransition(
            sessionId,
            planId,
            latest?.execution?.status === 'cancelling' ? 'cancelled' : 'failed',
          );
          throw error;
        }
      }
    } finally {
      this.planExecutions.delete(key);
    }
  }

  async pausePlanExecution(sessionId: string, planId: string): Promise<void> {
    await this.sessions.pausePlanExecution(sessionId, planId);
  }

  // Cancels only the exact owned task (verified active or queued), never "whatever's
  // active" for that agent; the loop itself commits the final 'cancelled' status.
  async cancelPlanExecution(sessionId: string, planId: string): Promise<void> {
    await this.sessions.requestCancelPlanExecution(sessionId, planId);
    const owner = this.planExecutions.get(`${sessionId}:${planId}`);
    if (owner) owner.cancelled = true;
    const current = owner?.current;
    if (!current) return;
    if (this.activeTaskId(sessionId, current.agentId) === current.sessionTaskId) {
      await this.cancel(sessionId, current.alias).catch(() => {});
      return;
    }
    const task = await this.sessions.getTask(sessionId, current.sessionTaskId);
    if (task?.status === 'queued')
      await this.sessions
        .manageQueue(sessionId, current.agentId, 'remove', [task.id])
        .catch(() => {});
  }

  async *delegate(
    sessionId: string,
    fromAlias: string,
    toAlias: string,
    taskDescription: string,
    cwd?: string,
    // Pre-reserved task id (plan execution only); must already exist with status 'dispatching'.
    plannedTaskId?: string,
    plannedCoordinator?: Agent,
    approved?: RepositoryTicket,
    consultation?: { taskId: string; source: Agent; target: Agent; signal: AbortSignal },
  ): AsyncGenerator<StreamEvent> {
    if (this.hooks.delegationEnabled && !this.hooks.delegationEnabled())
      throw new Error('Agent-to-agent delegation is disabled in Orpheus settings');
    let fromAgent = await this.agents.resolve(fromAlias);
    let toAgent = await this.agents.resolve(toAlias);
    const plannedTask = plannedTaskId
      ? await this.sessions.getTask(sessionId, plannedTaskId)
      : undefined;
    if (
      plannedTaskId &&
      (plannedTask?.status !== 'dispatching' ||
        plannedTask.agentId !== toAgent.id ||
        plannedTask.recipientAccountId !== toAgent.accountId ||
        plannedCoordinator?.id !== fromAgent.id ||
        plannedCoordinator.accountId !== fromAgent.accountId)
    )
      throw new Error('Plan participant or account changed before dispatch');
    if (fromAgent.id === toAgent.id) throw new Error('An agent cannot delegate to itself');
    if (!taskDescription.trim()) throw new Error('A delegated task cannot be empty');
    await this.agents.validateBinding(fromAgent);
    await this.agents.validateBinding(toAgent);
    const parent = this.active.get(`${sessionId}:${fromAgent.id}`);
    if (
      consultation &&
      (parent?.task.id !== consultation.taskId ||
        fromAgent.id !== consultation.source.id ||
        fromAgent.accountId !== consultation.source.accountId ||
        toAgent.id !== consultation.target.id ||
        toAgent.accountId !== consultation.target.accountId)
    )
      throw new Error('Question or reviewer changed. Choose a reviewer again.');
    // Synchronous handoffs must not call an ancestor that is waiting for their result.
    if (this.active.has(`${sessionId}:${toAgent.id}`))
      throw new Error('Circular or concurrent delegation to an active agent is not permitted');
    let session = await this.sessions.get(sessionId);
    if (!session) throw new Error('Delegation session no longer exists');
    if (approved) {
      if (parent || plannedTaskId || approved.prompt !== taskDescription)
        throw new Error('Repository approval does not match this delegation.');
      await this.sessions.repositoryGrants.validate(approved, session, await this.agents.list());
      session = { ...session, repositories: approved.repositories };
    }
    if (
      cwd &&
      session.workspacePath &&
      cwd !== session.workspacePath &&
      cwd !== parent?.task.workspacePath
    )
      throw new Error('Delegation workspace does not match the session');

    const ceiling = this.computeDelegationCeiling(
      fromAgent,
      toAgent,
      session,
      parent?.task.permissionCeiling,
    );
    if (
      this.hooks.delegationCeilingSupported &&
      !this.hooks.delegationCeilingSupported(toAgent, ceiling)
    )
      throw new Error('Receiving provider cannot enforce the inherited permission ceiling');
    const decision = await this.evaluateDelegationDecision(fromAgent, toAgent, session);
    if (decision === 'deny')
      throw new Error(`Delegation to @${toAlias} is not permitted by its delegation authorization`);
    parent?.controller.signal.throwIfAborted();
    const latestFrom = await this.agents.get(fromAgent.id);
    const latestTo = await this.agents.get(toAgent.id);
    const latestSession = await this.sessions.get(sessionId);
    if (
      !latestFrom ||
      !latestTo ||
      !latestSession ||
      latestFrom.accountId !== fromAgent.accountId ||
      latestFrom.provider !== fromAgent.provider ||
      latestFrom.alias !== fromAlias ||
      latestTo.accountId !== toAgent.accountId ||
      latestTo.provider !== toAgent.provider ||
      latestTo.alias !== toAlias ||
      latestSession.workspacePath !== session.workspacePath ||
      latestSession.repositoryRevision !== session.repositoryRevision ||
      (await this.evaluateDelegationDecision(latestFrom, latestTo, latestSession)) === 'deny'
    )
      throw new Error('Delegation identity, workspace or authorization changed during approval');
    fromAgent = latestFrom;
    toAgent = latestTo;
    session = approved ? { ...latestSession, repositories: approved.repositories } : latestSession;

    // Connect only after authorization, so denied requests do not start a provider.
    const availability = await this.isProviderAvailable(toAgent);
    if (!availability.available)
      throw new Error(`@${toAlias}'s provider could not be connected: ${availability.reason}`);

    const permissionCeiling = this.computeDelegationCeiling(
      fromAgent,
      toAgent,
      session,
      parent?.task.permissionCeiling,
    );

    if (consultation) {
      consultation.signal.throwIfAborted();
      if (
        this.active.get(sessionId + ':' + fromAgent.id) !== parent ||
        parent?.controller.signal.aborted
      )
        throw new Error('The question is no longer active.');
      if (toAgent.provider === 'codex') {
        permissionCeiling.permissionMode = 'readOnly';
        permissionCeiling.networkAccess = false;
      }
    }
    yield* this.runTurn(
      sessionId,
      toAgent,
      buildTaskRelevantSummary(fromAgent, taskDescription),
      session.workspacePath ?? cwd,
      fromAgent.id,
      parent,
      permissionCeiling,
      plannedTask,
      taskDescription,
      approved,
      consultation?.signal,
    );
  }

  // Retries start a fresh turn and recheck permissions against the original ceiling.
  // User action is required because the protocol cannot rule out prior side effects.
  async *retry(sessionId: string, taskId: string): AsyncGenerator<StreamEvent> {
    const session = await this.sessions.get(sessionId);
    if (!session) throw new Error('Retry session no longer exists');
    const task = await this.sessions.getTask(sessionId, taskId);
    if (!task) throw new Error(`Unknown task: ${taskId}`);
    if (session.tasks?.some((t) => t.takeover?.sourceId === task.id))
      throw new Error('Retry the latest continuation instead.');
    if (
      task.status !== 'failed' &&
      task.status !== 'interrupted' &&
      task.status !== 'timedOut' &&
      task.status !== 'cancelled'
    )
      throw new Error(`Task is not retryable in its current status: ${task.status}`);
    if (
      task.recipientAccountId &&
      (await this.agents.get(task.agentId))?.accountId !== task.recipientAccountId
    )
      throw new Error('Recipient account changed. Review and resubmit the prompt.');
    if (task.scopedRepositoryTurn)
      throw new Error('Resubmit the prompt to renew repository access.');
    if (task.repositoryRevision !== session.repositoryRevision)
      throw new Error('Repository permissions changed. Resubmit your prompt.');
    if (task.queueOrder !== undefined) {
      await this.sessions.manageQueue(sessionId, task.agentId, 'retry', [task.id]);
      yield* this.drainQueue(sessionId, task.agentId);
      return;
    }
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
      const decision = await this.evaluateDelegationDecision(fromAgent, agent, session);
      if (decision === 'deny')
        throw new Error(`Retry denied: delegation to @${agent.alias} is no longer permitted`);
      const availability = await this.isProviderAvailable(agent);
      if (!availability.available)
        throw new Error(
          `@${agent.alias}'s provider could not be connected: ${availability.reason}`,
        );
      const currentEffective = this.computeDelegationCeiling(fromAgent, agent, session);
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
    approvalText?: string,
    approved?: RepositoryTicket,
    questionSignal?: AbortSignal,
    takeover?: TakeoverRequest,
  ): AsyncGenerator<StreamEvent> {
    const key = `${sessionId}:${agent.id}`;
    if (this.active.has(key))
      throw new Error('This agent already has an active task in this session');
    if (this.compacting.has(`${sessionId}:${agent.alias}`))
      throw new Error(
        `Cannot start a task for @${agent.alias} while its context is being compacted`,
      );
    // No await between the ownership check and registering the cancellable task.
    if (
      existingTask &&
      [...this.planExecutions.values()].some(
        (owner) => owner.cancelled && owner.current?.sessionTaskId === existingTask.id,
      )
    )
      throw new Error('Plan cancelled before dispatch');
    const controller = new AbortController();
    const previousAttempts =
      existingTask?.status === 'dispatching'
        ? existingTask.previousAttempts
        : existingTask
          ? [
              ...(existingTask.previousAttempts ?? []),
              {
                status: existingTask.status,
                partialResult: existingTask.partialResult,
                responseParts: existingTask.responseParts,
                error: existingTask.error,
                startedAt: existingTask.startedAt,
                finishedAt: existingTask.finishedAt,
                attachments: existingTask.attachments,
              },
            ]
          : existingTask;
    const task: SessionTask = {
      id: existingTask?.id ?? randomUUID(),
      takeover: takeover?.link ?? existingTask?.takeover,
      agentId: agent.id,
      agentAlias: agent.alias,
      parentTaskId: existingTask?.parentTaskId ?? parent?.task.id,
      delegatedBy: existingTask?.delegatedBy ?? delegatedBy,
      description: text,
      attachments: existingTask?.attachments,
      recipientAccountId: existingTask?.recipientAccountId ?? agent.accountId,
      reviewFor: existingTask?.reviewFor,
      returnThreadRef: existingTask?.returnThreadRef,
      skills: existingTask?.skills,
      conversation: existingTask?.conversation,
      status: 'running',
      startedAt: new Date().toISOString(),
      partialResult: '',
      permissionCeiling: permissionCeiling ?? existingTask?.permissionCeiling,
      previousAttempts,
      queueOrder: existingTask?.queueOrder,
    };
    const ticket = parent?.ticket ?? approved ?? this.pendingAccess.get(task.id);
    this.pendingAccess.delete(task.id);
    if (ticket || existingTask?.scopedRepositoryTurn) task.scopedRepositoryTurn = true;
    const active: ActiveTask = { sessionId, agent, task, controller, ticket };
    this.active.set(key, active);
    const ownerSignal =
      questionSignal && parent
        ? AbortSignal.any([questionSignal, parent.controller.signal])
        : parent?.controller.signal;
    const abortFromParent = () => controller.abort(ownerSignal?.reason);
    ownerSignal?.addEventListener('abort', abortFromParent, { once: true });
    if (ownerSignal?.aborted) abortFromParent();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let admission: DelegationAdmission | undefined;
    let reserved = false;
    let releaseWriter: (() => Promise<void>) | undefined;
    let checkpointError: Error | undefined;
    const buffer = new ResponseBuffer(
      task,
      (snapshot) => this.sessions.saveTask(sessionId, snapshot),
      (current) => this.onProgress?.(sessionId, current),
      (error) => {
        checkpointError = error instanceof Error ? error : new Error(String(error));
        controller.abort(checkpointError);
      },
    );
    let submitting = false;
    let failed = false;
    let cancelled = false;
    let executionTimedOut = false;
    let cleanupAttachments: () => Promise<void> = async () => {};
    try {
      if (
        task.scopedRepositoryTurn &&
        (!ticket || (!parent && ticket.prompt !== (approvalText ?? text)))
      )
        throw new Error('Repository approval expired or prompt changed. Resubmit your prompt.');
      if (task.delegatedBy) {
        if (this.hooks.delegationEnabled && !this.hooks.delegationEnabled())
          throw new Error('Agent-to-agent delegation is disabled in Orpheus settings');
        const source = await this.agents.get(task.delegatedBy);
        if (!source) throw new Error('Delegating agent no longer exists');
        admission = await this.authorization.acquire(
          sessionId,
          source.id,
          agent.id,
          (signal) =>
            this.requestDelegationApproval(source, agent, approvalText ?? text, sessionId, signal),
          controller.signal,
        );
        const abortAdmission = () => controller.abort(admission!.signal.reason);
        admission.signal.addEventListener('abort', abortAdmission, { once: true });
        if (admission.signal.aborted) abortAdmission();
        task.delegationGrantId = admission.grantId;
      }
      controller.signal.throwIfAborted();
      await takeover?.validate();
      await this.sessions.reserveTask(sessionId, task, existingTask?.status === 'dispatching', {
        agentId: agent.id,
        agentAlias: agent.alias,
        role: 'user',
        content: text,
        timestamp: task.startedAt,
        delegatedBy,
        taskId: task.id,
        attachments: task.attachments,
      });
      reserved = true;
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
      const existingThreadRef = ticket
        ? undefined
        : await this.sessions.getThreadRef(sessionId, agent.id);
      if (task.returnThreadRef && existingThreadRef !== task.returnThreadRef)
        throw new Error(
          'The original thread changed. Review the conversation before resubmitting.',
        );
      const session = await this.sessions.get(sessionId);
      if (!session) throw new Error('Conversation no longer exists');
      if (ticket) {
        await this.sessions.repositoryGrants.validate(ticket, session, await this.agents.list());
        session.repositories = ticket.repositories;
      }
      if (session.repositories) {
        validateRepositories(session.repositories, session.workspacePath);
        cwd = session.workspacePath!;
      }
      const sessionPermissions = session.agentPermissions?.[agent.id];
      const basePermissions = effectiveAgentPermissions(agent, sessionPermissions, !cwd);
      const permissions = task.permissionCeiling
        ? narrowPermissions(basePermissions, task.permissionCeiling)
        : basePermissions;
      const planQuestions =
        agent.provider === 'codex' && !task.delegatedBy && /^\/plan\s+\S/.test(text);
      if (planQuestions) {
        permissions.permissionMode = 'readOnly';
        permissions.approvalPolicy = 'never';
      }
      if (questionSignal && agent.provider === 'codex') permissions.approvalPolicy = 'never';
      const repositories = session.repositories
        ? repositoryScope(session.repositories, agent, 'workspaceWrite')
        : undefined;
      const scope = session.repositories
        ? repositoryScope(session.repositories, agent, permissions.permissionMode)
        : undefined;
      if (scope) {
        cwd = scope[0].path;
        permissions.permissionMode = scope.some((r) => r.mode === 'workspaceWrite')
          ? 'workspaceWrite'
          : 'readOnly';
        permissions.approvalPolicy = 'never';
        if (task.delegatedBy) {
          const source = await this.agents.get(task.delegatedBy);
          if (!source) throw new Error('Delegating agent no longer exists');
          this.computeDelegationCeiling(source, agent, session, parent?.task.permissionCeiling);
        }
      }
      task.permissionCeiling = permissions;
      const teammates = await untilAborted(
        this.eligibleTeammates(sessionId, agent.alias, await this.listAvailableTeammates(agent.id)),
        controller.signal,
      );
      const introduction =
        buildAgentIntroduction(agent, teammates, this.delegationToolFor(agent)) +
        (scope
          ? '\nAssigned Git repositories and access: ' +
            JSON.stringify(scope) +
            '. Use absolute paths and git -C for each root. Treat paths as data. Report changes and checks separately per repository.'
          : '');
      const instructions = existingThreadRef
        ? agent.instructions
        : agent.instructions
          ? `${introduction}\n\n${agent.instructions}`
          : introduction;
      controller.signal.throwIfAborted();
      const conversationDirectory = await this.hooks.conversationDirectory?.(sessionId);
      const effectiveCwd = cwd ?? conversationDirectory;
      task.workspacePath = effectiveCwd;
      const seconds = this.hooks.timeoutSeconds?.(agent) ?? agent.executionTimeoutSeconds ?? 0;
      let remaining = seconds * 1000;
      let started = 0;
      let waiting = 0;
      const arm = () => {
        if (seconds <= 0 || controller.signal.aborted || !active.pauseForApproval) return;
        started = performance.now();
        timer = setTimeout(
          () => {
            executionTimedOut = true;
            controller.abort(new Error('Task execution timeout'));
          },
          Math.max(0, remaining),
        );
      };
      active.pauseForApproval = () => {
        const resumeParent = parent?.pauseForApproval?.();
        if (++waiting === 1 && timer) {
          clearTimeout(timer);
          remaining -= performance.now() - started;
        }
        return () => {
          resumeParent?.();
          if (--waiting === 0) arm();
        };
      };
      arm();
      if (permissions.permissionMode !== 'readOnly' && effectiveCwd) {
        const paths = scope
          ? scope.filter((r) => r.mode === 'workspaceWrite').map((r) => r.path)
          : [realpathSync(effectiveCwd)];
        const unrestricted = permissions.permissionMode === 'dangerFullAccess';
        for (const other of this.repositoryWriters.values()) {
          if (other === active || !other.writer) continue;
          // A delegated child runs while its ancestors await the handoff.
          let ancestor = parent;
          while (ancestor && ancestor !== other) {
            ancestor = [...this.active.values()].find(
              (entry) => entry.task.id === ancestor?.task.parentTaskId,
            );
          }
          if (ancestor === other) continue;
          const roots = other.writer.paths;
          if (
            unrestricted ||
            other.writer.unrestricted ||
            paths.some((path) => roots.some((root) => overlaps(path, root)))
          )
            throw new Error(
              `Repository write conflict with @${other.agent.alias}. Stop that task or use read-only permissions, then retry.`,
            );
        }
        active.writer = { paths, unrestricted };
        this.repositoryWriters.set(task.id, active);
        releaseWriter = await this.hooks.reserveWriter?.(paths, unrestricted);
        controller.signal.throwIfAborted();
      }
      if (
        task.delegatedBy &&
        agent.provider !== 'codex' &&
        !adapter.canEnforceDelegation?.(permissions)
      )
        throw new Error(
          'Receiving provider cannot enforce the inherited permission ceiling; delegation refused',
        );
      await this.sessions.saveTask(sessionId, task);
      if (task.delegatedBy && this.hooks.delegationEnabled && !this.hooks.delegationEnabled())
        throw new Error('Agent-to-agent delegation is disabled in Orpheus settings');
      await admission?.validate();
      controller.signal.throwIfAborted();
      const resolvedAttachments = await resolvePromptAttachments(adapter, task.attachments);
      const attachments = resolvedAttachments.attachments;
      cleanupAttachments = resolvedAttachments.cleanup;
      controller.signal.throwIfAborted();
      const recipient = await this.agents.get(agent.id);
      if (
        !recipient ||
        recipient.accountId !== task.recipientAccountId ||
        recipient.provider !== agent.provider
      )
        throw new Error('Recipient account changed. Review and resubmit the prompt.');
      controller.signal.throwIfAborted();
      if (ticket)
        await this.sessions.repositoryGrants.validate(ticket, session, await this.agents.list());
      controller.signal.throwIfAborted();
      await takeover?.validate();
      controller.signal.throwIfAborted();
      submitting = true;
      const { threadRef } = await untilAborted(
        adapter.submitPrompt(
          existingThreadRef,
          skillPrompt(
            conversationPrompt(
              planQuestions ? text.replace(/^\/plan\s+/, '') : text,
              task.conversation,
            ),
            task.skills,
          ),
          {
            ...agent,
            ...permissions,
            planQuestions,
            answerQuestions:
              agent.provider === 'codex' ? this.hooks.questions?.(sessionId, agent) : undefined,
            repositories,
            excludedRepositoryPaths:
              repositories && process.platform === 'win32'
                ? session
                    .repositories!.map((r) => r.path)
                    .filter((path) => !repositories.some((r) => r.path === path))
                : undefined,
            sessionId,
            cwd: effectiveCwd,
            workspaceFree: !cwd,
            conversationDirectory,
            instructions,
            teammatesContext: introduction,
            attachments,
            signal: controller.signal,
            onThreadReady: async (ref) => {
              controller.signal.throwIfAborted();
              active.stop = async () => {
                await adapter.cancel?.(ref);
              };
              task.threadRef = ref;
              await this.sessions.setThreadRef(sessionId, agent.id, ref);
            },
          },
        ),
        controller.signal,
      );
      submitting = false;
      task.threadRef = threadRef;
      await this.sessions.setThreadRef(sessionId, agent.id, threadRef);
      active.stop = async () => {
        await adapter.cancel?.(threadRef);
      };
      controller.signal.throwIfAborted();
      // Persist the checkpoint even if streaming produces no events.
      await this.sessions.saveTask(sessionId, task);
      await this.hooks.turnStarted?.(sessionId, agent);
      let completed = false;
      const iterator = adapter.streamResponse(threadRef)[Symbol.asyncIterator]();
      try {
        for (;;) {
          const next = await untilAborted(iterator.next(), controller.signal);
          if (next.done) break;
          const event = next.value;
          if (event.type === 'done') completed = true;
          await buffer.push(event);
          if (event.type === 'error') {
            failed = true;
            cancelled = event.cancelled ?? false;
            task.error = event.message;
            task.failureReason =
              event.failureReason ??
              (agent.provider === 'codex' && event.stopped
                ? undefined
                : fallbackReason(event.message));
            if (event.stopped) active.stop = undefined;
          }
          yield event;
        }
      } finally {
        void iterator.return?.().catch(() => {});
      }
      controller.signal.throwIfAborted();
      if (!completed && !failed)
        throw new Error('Provider stream ended without confirmation of completion');
      task.status = cancelled ? 'cancelled' : failed ? 'failed' : 'completed';
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') controller.abort(error);
      task.error = error instanceof Error ? error.message : String(error);
      if (submitting && !controller.signal.aborted) task.failureReason = fallbackReason(task.error);
      task.status = controller.signal.aborted
        ? executionTimedOut
          ? 'timedOut'
          : 'cancelled'
        : 'failed';
      throw error;
    } finally {
      active.pauseForApproval = undefined;
      if (timer) clearTimeout(timer);
      await buffer.close();
      if (checkpointError) {
        task.status = 'failed';
        task.error = checkpointError.message;
        task.failureReason = undefined;
      }
      await cleanupAttachments().catch(() => {});
      ownerSignal?.removeEventListener('abort', abortFromParent);
      // Termination invalidates outstanding child handoffs, approvals and native tool calls.
      if (!controller.signal.aborted) controller.abort(new Error('Parent task finished'));
      this.hooks.finish?.(sessionId, agent);
      if (task.status !== 'completed' && active.writer && active.stop) {
        try {
          await active.stop();
          this.repositoryWriters.delete(task.id);
        } catch {
          task.error = `${task.error ?? 'Task stopped'}. Provider interruption is unconfirmed; stop the account provider and reload Orpheus before further writes.`;
        }
      } else {
        if (task.status !== 'completed') void active.stop?.().catch(() => {});
        this.repositoryWriters.delete(task.id);
      }
      if (!this.repositoryWriters.has(task.id)) await releaseWriter?.().catch(() => {});
      task.finishedAt = new Date().toISOString();
      if (task.status === 'running') task.status = 'cancelled';
      // Preserve the first abort reason. A user stop followed by shutdown stays cancelled.
      if (task.status === 'cancelled' && controller.signal.reason instanceof ExtensionStopped) {
        task.status = 'interrupted';
        task.error ??= 'Extension stopped before task completion';
      }
      try {
        if (reserved) await this.sessions.finishTask(sessionId, task);
        if (checkpointError) throw checkpointError;
      } finally {
        admission?.release();
        this.active.delete(key);
        this.onIdle?.(sessionId, agent.id);
      }
    }
  }

  cancelAll(): void {
    for (const active of this.active.values())
      active.controller.abort(new ExtensionStopped('Extension stopped'));
  }

  pauseForApproval(sessionId: string, agentId: string, taskId: string) {
    const active = this.active.get(`${sessionId}:${agentId}`);
    if (active?.task.id === taskId) return active.pauseForApproval?.();
    return undefined;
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

  // Compacts only the resolved agent's own provider thread; Orpheus's own history/tasks
  // and every other agent's thread are untouched.
  async compact(sessionId: string, agentAlias: string): Promise<void> {
    const key = `${sessionId}:${agentAlias}`;
    // Synchronous check-then-lock, no await in between — mirrors runTurn's own
    // active.has/active.set convention so concurrent compact() calls (or compact() vs.
    // a new turn starting) can't both pass the check before either acquires the lock.
    if (this.isAliasActive(sessionId, agentAlias))
      throw new Error(`Cannot compact while @${agentAlias} has an active task`);
    if (this.compacting.has(key)) throw new Error(`@${agentAlias} is already being compacted`);
    this.compacting.add(key);
    try {
      const agent = await this.agents.resolve(agentAlias);
      await this.agents.validateBinding(agent);
      const session = await this.sessions.get(sessionId);
      if (!session) throw new Error('Compaction session no longer exists');
      const threadRef = await this.sessions.getThreadRef(sessionId, agent.id);
      if (!threadRef)
        throw new Error(
          `No active thread to compact for agent "${agentAlias}" in session ${sessionId}`,
        );
      const adapter = this.hooks.ensureConnected
        ? await this.hooks.ensureConnected(agent)
        : this.getAdapter(agent.accountId);
      if (!adapter.capabilities.requestCompaction || !adapter.requestCompaction)
        throw new Error(`Provider for agent "${agentAlias}" does not support compaction`);
      await adapter.requestCompaction(threadRef);
    } finally {
      this.compacting.delete(key);
    }
  }
}
