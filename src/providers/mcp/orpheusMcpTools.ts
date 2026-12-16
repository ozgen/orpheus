import type { AgentStore } from '../../agents/agents.ts';
import type { SessionStore } from '../../sessions/sessions.ts';
import type { Orchestration, TeammateLister } from '../../orchestration/orchestration.ts';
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

  return errorResult(`Unknown tool: ${toolName}`);
}

function errorResult(message: string): McpToolCallResult {
  return { content: [{ type: 'text', text: message }], isError: true };
}
