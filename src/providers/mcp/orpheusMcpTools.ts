import type { AgentStore } from '../../agents/agents.ts';
import type { SessionStore } from '../../sessions/sessions.ts';
import type {
  Orchestration,
  PlanTaskInput,
  TeammateLister,
} from '../../orchestration/orchestration.ts';
import type { ResponsePart } from '../provider.contract.ts';
import { applyResponseEvent, responseText } from '../../sessions/responseParts.ts';
import { resolveThreadIdentity } from './threadIdentity.ts';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

// Tool annotations inform Guardian risk review and must hold for every invocation.
export const ORPHEUS_MCP_TOOLS = [
  {
    name: 'list_teammates',
    description:
      'List the other configured Orpheus teammate agents available to delegate a task to.',
    inputSchema: { type: 'object', properties: {} },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'delegate_task',
    description:
      'Hand off a task to another configured Orpheus teammate agent and receive their response. Only use aliases returned by list_teammates.',
    inputSchema: {
      type: 'object',
      properties: {
        alias: { type: 'string', description: "The teammate agent's alias to delegate to." },
        task: { type: 'string', description: 'A concise, self-contained description of the task.' },
      },
      required: ['alias', 'task'],
    },
    annotations: {
      // Delegated turns can have side effects; other hints depend on receiver permissions.
      readOnlyHint: false,
    },
  },
  {
    name: 'propose_plan',
    description:
      'Propose a structured, multi-task collaboration plan for a complex objective, for the user to review, edit, approve or reject in the chat view. Use list_teammates first for valid aliases. Approving does not start execution or grant delegation authorization: each task is still delegated individually afterward with delegate_task. For a single simple task, call delegate_task directly instead.',
    inputSchema: {
      type: 'object',
      properties: {
        objective: { type: 'string', description: 'The overall objective this plan addresses.' },
        tasks: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: {
                type: 'string',
                description: 'A short local id, e.g. "t1". Referenced by other tasks\' dependsOn.',
              },
              description: { type: 'string' },
              acceptanceCriteria: { type: 'string' },
              suggestedAssigneeAlias: {
                type: 'string',
                description: 'A teammate alias from list_teammates. A preference, not binding.',
              },
              dependsOn: {
                type: 'array',
                items: { type: 'string' },
                description: 'ids of other tasks in this plan that must complete first.',
              },
            },
            required: ['id', 'description', 'acceptanceCriteria'],
          },
        },
      },
      required: ['objective', 'tasks'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  {
    name: 'get_plan',
    description:
      'Retrieve the current state of a collaboration plan proposed in this conversation, including any user edits and its approval status.',
    inputSchema: {
      type: 'object',
      properties: {
        planId: { type: 'string' },
      },
      required: ['planId'],
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
] as const;

export interface McpToolDeps {
  agents: AgentStore;
  sessions: SessionStore;
  orchestration: Orchestration;
  listAvailableTeammates: TeammateLister;
  refresh: () => Promise<void>;
}

export type McpToolCallResult = CallToolResult;

// accountId comes from the authenticated socket; threadId comes from Codex _meta, never arguments.
// Reject missing, unknown or ambiguous identities before delegation.
export async function handleOrpheusMcpToolCall(
  deps: McpToolDeps,
  accountId: string,
  threadId: string | undefined,
  toolName: string,
  toolArguments: unknown,
): Promise<McpToolCallResult> {
  const matches = await resolveThreadIdentity(deps.agents, deps.sessions, accountId, threadId);
  if (matches.length === 0) {
    return errorResult(
      threadId
        ? 'Could not identify the calling agent/session for this thread'
        : 'This tool call did not carry a thread identity',
    );
  }
  if (matches.length > 1) {
    return errorResult('Ambiguous calling identity for this thread; refusing to proceed');
  }
  const { agentId, agentAlias, sessionId } = matches[0];
  if (!agentAlias) return errorResult('Could not resolve the calling agent');

  if (toolName === 'list_teammates') {
    const candidates = await deps.listAvailableTeammates(agentId);
    const eligible = await Promise.all(
      candidates.map(async (teammate) => {
        const preview = await deps.orchestration.previewDelegation(
          sessionId,
          agentAlias,
          teammate.alias,
        );
        return !('error' in preview) && preview.decision !== 'deny';
      }),
    );
    const teammates = candidates.filter((_, index) => eligible[index]);
    return {
      content: [{ type: 'text', text: JSON.stringify(teammates) }],
    };
  }

  if (toolName === 'delegate_task') {
    const args = (toolArguments ?? {}) as { alias?: unknown; task?: unknown };
    const toAlias = typeof args.alias === 'string' ? args.alias : undefined;
    const task = typeof args.task === 'string' ? args.task : undefined;
    if (!toAlias || !task) return errorResult('delegate_task requires an "alias" and a "task"');

    if (!deps.orchestration.isActive(sessionId, agentId))
      return errorResult('The calling task is no longer active');

    try {
      // Orchestration.delegate enforces provider availability and delegation authorization.
      let parts: ResponsePart[] = [];
      for await (const event of deps.orchestration.delegate(sessionId, agentAlias, toAlias, task)) {
        parts = applyResponseEvent(parts, event);
        await deps.refresh();
        if (event.type === 'error') throw new Error(event.message);
      }
      await deps.refresh();
      return { content: [{ type: 'text', text: responseText(parts) || '(no response)' }] };
    } catch (error) {
      await deps.refresh();
      return errorResult((error as Error).message);
    }
  }

  if (toolName === 'propose_plan') {
    const args = (toolArguments ?? {}) as { objective?: unknown; tasks?: unknown };
    const objective = typeof args.objective === 'string' ? args.objective : undefined;
    const rawTasks = Array.isArray(args.tasks) ? args.tasks : undefined;
    if (!objective || !rawTasks)
      return errorResult('propose_plan requires an "objective" and "tasks"');
    const tasks = rawTasks.map((raw) => parsePlanTaskInput(raw));
    if (!tasks.every((task): task is PlanTaskInput => !!task))
      return errorResult(
        'Every task requires a string "id", "description" and "acceptanceCriteria"',
      );
    try {
      const plan = await deps.orchestration.proposePlan(sessionId, agentAlias, objective, tasks);
      await deps.refresh();
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              planId: plan.id,
              status: plan.status,
              taskCount: plan.tasks.length,
              note: 'Pending user review in the chat view. Approval does not start execution or grant delegation authorization.',
            }),
          },
        ],
      };
    } catch (error) {
      return errorResult((error as Error).message);
    }
  }

  if (toolName === 'get_plan') {
    const args = (toolArguments ?? {}) as { planId?: unknown };
    const planId = typeof args.planId === 'string' ? args.planId : undefined;
    if (!planId) return errorResult('get_plan requires a "planId"');
    // Session-scoped: only a plan in the calling thread's own session is ever returned.
    const plan = await deps.sessions.getPlan(sessionId, planId);
    if (!plan) return errorResult('Plan not found in this conversation');
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            id: plan.id,
            objective: plan.objective,
            status: plan.status,
            tasks: plan.tasks,
            decidedAt: plan.decidedAt,
            decisionReason: plan.decisionReason,
            cancelledAt: plan.cancelledAt,
            cancellationReason: plan.cancellationReason,
            execution: plan.execution,
            note:
              plan.status === 'approved'
                ? 'Approved — this does not start execution or grant delegation authorization.'
                : plan.status === 'cancelled'
                  ? 'Cancelled — this plan can no longer be approved or executed.'
                  : undefined,
          }),
        },
      ],
    };
  }

  return errorResult(`Unknown tool: ${toolName}`);
}

function errorResult(message: string): McpToolCallResult {
  return { content: [{ type: 'text', text: message }], isError: true };
}

function parsePlanTaskInput(raw: unknown): PlanTaskInput | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const task = raw as Record<string, unknown>;
  if (
    typeof task.id !== 'string' ||
    typeof task.description !== 'string' ||
    typeof task.acceptanceCriteria !== 'string'
  )
    return undefined;
  if (task.suggestedAssigneeAlias !== undefined && typeof task.suggestedAssigneeAlias !== 'string')
    return undefined;
  if (
    task.dependsOn !== undefined &&
    (!Array.isArray(task.dependsOn) || task.dependsOn.some((dep) => typeof dep !== 'string'))
  )
    return undefined;
  return {
    id: task.id,
    description: task.description,
    acceptanceCriteria: task.acceptanceCriteria,
    suggestedAssigneeAlias: task.suggestedAssigneeAlias as string | undefined,
    dependsOn: task.dependsOn as string[] | undefined,
  };
}
