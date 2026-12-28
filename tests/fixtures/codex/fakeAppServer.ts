#!/usr/bin/env node
// Fake NDJSON app-server for integration tests; no live provider calls.
import { createInterface } from 'node:readline';
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const rl = createInterface({ input: process.stdin });
const threads = new Map<string, number>();
let nextThreadId = 1;
let experimentalApi = false;
let initialized = false;
const pendingResponses = new Map<number | string, { threadId: string; tool: boolean }>();
let nextServerId = -1;
let lastThreadParams: unknown;
let quotaReadCount = 0;
const nativeAuthFile = process.env.CODEX_HOME
  ? join(process.env.CODEX_HOME, 'auth.json')
  : undefined;
const nativeUser =
  process.argv.find((arg) => arg.startsWith('--native-user='))?.split('=')[1] ?? 'native-user';

function send(message: unknown): void {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function notify(method: string, params: unknown): void {
  send({ method, params });
}

rl.on('line', (line) => {
  if (!line.trim()) return;
  const req = JSON.parse(line) as {
    id: number | string;
    method: string;
    params?: Record<string, unknown>;
  };

  if (!req.method) {
    const pending = pendingResponses.get(req.id);
    if (!pending) return;
    pendingResponses.delete(req.id);
    const response = JSON.parse(line) as {
      result?: { contentItems?: unknown[]; success?: boolean };
      error?: unknown;
    };
    if (
      pending.tool &&
      (!Array.isArray(response.result?.contentItems) ||
        typeof response.result?.success !== 'boolean')
    )
      throw new Error('Invalid DynamicToolCallResponse');
    notify('item/agentMessage/delta', {
      threadId: pending.threadId,
      delta: JSON.stringify(response.result ?? response.error),
    });
    notify('turn/completed', { threadId: pending.threadId, turn: { status: 'completed' } });
    return;
  }
  if (['thread/start', 'thread/resume', 'turn/start'].includes(req.method) && !initialized) {
    send({ id: req.id, error: { code: -32002, message: 'Not initialized' } });
    return;
  }
  if (req.method === 'thread/start' && req.params?.dynamicTools && !experimentalApi) {
    send({
      id: req.id,
      error: {
        code: -32600,
        message: 'thread/start.dynamicTools requires experimentalApi capability',
      },
    });
    return;
  }
  if (req.method === 'turn/start' && req.params?.additionalContext && !experimentalApi) {
    send({
      id: req.id,
      error: {
        code: -32600,
        message: 'turn/start.additionalContext requires experimentalApi capability',
      },
    });
    return;
  }
  switch (req.method) {
    case 'account/login/start': {
      if (!nativeAuthFile) throw new Error('Missing isolated home');
      writeFileSync(
        nativeAuthFile,
        JSON.stringify({ userId: nativeUser, accountId: `workspace-${nativeUser}`, revision: 1 }),
        { mode: 0o600 },
      );
      const completed = () =>
        notify('account/login/completed', { loginId: 'native-login', success: true });
      if (process.argv.includes('--login-before-response')) completed();
      send({
        id: req.id,
        result: {
          type: 'chatgpt',
          loginId: 'native-login',
          authUrl: 'https://auth.openai.com/test-native-login',
        },
      });
      if (
        !process.argv.includes('--native-login-waits') &&
        !process.argv.includes('--login-before-response')
      )
        setTimeout(completed, 5);
      break;
    }
    case 'account/login/cancel':
      notify('account/login/completed', { loginId: 'native-login', success: false });
      send({ id: req.id, result: { status: 'canceled' } });
      break;
    case 'account/read': {
      const stored =
        nativeAuthFile && existsSync(nativeAuthFile)
          ? JSON.parse(readFileSync(nativeAuthFile, 'utf8'))
          : undefined;
      if (stored && req.params?.refreshToken) {
        stored.revision++;
        writeFileSync(nativeAuthFile!, JSON.stringify(stored), { mode: 0o600 });
      }
      send({
        id: req.id,
        result: {
          account: stored ? { type: 'chatgpt', planType: 'plus' } : null,
          userId: stored?.userId ?? null,
          workspaceRouting: stored ? { chatgptAccountId: stored.accountId } : null,
          requiresOpenaiAuth: true,
        },
      });
      break;
    }
    case 'account/logout':
      if (nativeAuthFile) rmSync(nativeAuthFile, { force: true });
      send({ id: req.id, result: {} });
      break;
    case 'test/inspect':
      send({ id: req.id, result: { lastThreadParams, cwd: process.cwd() } });
      break;
    case 'model/list':
      send({
        id: req.id,
        result: {
          data: [
            {
              model: 'fake-model',
              displayName: 'Fake model',
              isDefault: true,
              defaultReasoningEffort: 'medium',
              supportedReasoningEfforts: [{ reasoningEffort: 'medium', description: 'Medium' }],
              // Real shape observed in the vendored catalog: the Fast tier's id is
              // "priority", displayed under the catalog's own "Fast" label.
              serviceTiers: [{ id: 'priority', name: 'Fast', description: '2x speed' }],
            },
            {
              model: 'fake-model-no-fast',
              displayName: 'Fake model (no Fast)',
              isDefault: false,
              defaultReasoningEffort: 'medium',
              supportedReasoningEfforts: [{ reasoningEffort: 'medium', description: 'Medium' }],
              serviceTiers: [],
            },
            {
              model: 'fake-model-fast-default',
              displayName: 'Fake model (Fast is the catalog default)',
              isDefault: false,
              defaultReasoningEffort: 'medium',
              supportedReasoningEfforts: [{ reasoningEffort: 'medium', description: 'Medium' }],
              // The catalog's own default can legitimately be the Fast tier; Orpheus
              // must never treat defaultServiceTier as meaning "Standard".
              defaultServiceTier: 'priority',
              serviceTiers: [{ id: 'priority', name: 'Fast', description: '1.5x speed' }],
            },
            {
              model: 'fake-model-bad-tier-id',
              displayName: 'Fake model (tier name matches, id does not)',
              isDefault: false,
              defaultReasoningEffort: 'medium',
              supportedReasoningEfforts: [{ reasoningEffort: 'medium', description: 'Medium' }],
              serviceTiers: [{ id: 'not-priority', name: 'Fast', description: 'decoy' }],
            },
            {
              model: 'fake-model-bad-tier-name',
              displayName: 'Fake model (tier id matches, name does not)',
              isDefault: false,
              defaultReasoningEffort: 'medium',
              supportedReasoningEfforts: [{ reasoningEffort: 'medium', description: 'Medium' }],
              serviceTiers: [{ id: 'priority', name: 'Not Fast', description: 'decoy' }],
            },
          ],
          nextCursor: null,
        },
      });
      break;
    case 'initialized':
      initialized = true;
      break;
    case 'initialize':
      experimentalApi =
        (req.params?.capabilities as { experimentalApi?: boolean })?.experimentalApi === true;
      if (experimentalApi && process.argv.includes('--reject-experimental')) {
        experimentalApi = false;
        send({
          id: req.id,
          error: { code: -32602, message: 'Unsupported experimentalApi capability' },
        });
        break;
      }
      send({ id: req.id, result: { userAgent: 'fake/0.0.0', codexHome: '/fake/.codex' } });
      break;
    case 'thread/start': {
      lastThreadParams = req.params;
      const threadId = `fake-thread-${nextThreadId++}`;
      threads.set(threadId, 0);
      send({ id: req.id, result: { thread: { id: threadId } } });
      break;
    }
    case 'thread/resume':
      lastThreadParams = req.params;
      send({ id: req.id, result: { threadId: req.params?.threadId } });
      break;
    case 'turn/start': {
      const threadId = req.params?.threadId as string;
      if (!Array.isArray(req.params?.input)) {
        send({ id: req.id, error: { code: -32602, message: 'input is required' } });
        break;
      }
      const input = req.params.input as { text: string }[];
      if (input[0].text.startsWith('limit-fixture:')) {
        send({ id: req.id, result: { turn: { id: 'fixture-turn' } } });
        notify('turn/completed', {
          threadId,
          turn: {
            status: 'failed',
            error: { message: 'Usage limit reached', codexErrorInfo: input[0].text.split(':')[1] },
          },
        });
        break;
      }
      if (input[0].text === 'retry-error' || input[0].text === 'terminal-error') {
        const failed = input[0].text === 'terminal-error';
        send({ id: req.id, result: { turn: { id: `fake-turn-${threadId}` } } });
        notify('error', {
          threadId,
          error: { message: 'Fixture provider error' },
          willRetry: !failed,
        });
        if (!failed) notify('item/agentMessage/delta', { threadId, delta: 'Recovered' });
        notify('turn/completed', {
          threadId,
          turn: {
            status: failed ? 'failed' : 'completed',
            error: failed ? { message: 'Fixture provider error' } : null,
          },
        });
        break;
      }
      if (input[0].text === 'presentation') {
        send({ id: req.id, result: { turn: { id: `fake-turn-${threadId}` } } });
        notify('item/agentMessage/delta', {
          threadId,
          itemId: 'message-1',
          delta: 'First paragraph.',
        });
        notify('item/started', {
          threadId,
          startedAtMs: 1000,
          item: {
            type: 'commandExecution',
            id: 'command-1',
            command: 'npm test',
            cwd: '/repo',
            status: 'inProgress',
          },
        });
        notify('item/commandExecution/outputDelta', {
          threadId,
          itemId: 'command-1',
          delta: 'Tests passed',
        });
        notify('item/completed', {
          threadId,
          completedAtMs: 1400,
          item: {
            type: 'commandExecution',
            id: 'command-1',
            command: 'npm test',
            cwd: '/repo',
            status: 'completed',
            durationMs: 400,
            exitCode: 0,
          },
        });
        for (const status of ['inProgress', 'completed']) {
          notify(status === 'inProgress' ? 'item/started' : 'item/completed', {
            threadId,
            item: {
              type: 'fileChange',
              id: 'change-1',
              status,
              changes: [
                {
                  path: '/repo/app.ts',
                  kind: { type: 'update', move_path: null },
                  diff: '@@ -1 +1 @@\n-old\n+new\n',
                },
              ],
            },
          });
        }
        notify('item/agentMessage/delta', {
          threadId,
          itemId: 'message-2',
          delta: 'Second paragraph.',
        });
        notify('item/completed', {
          threadId,
          item: { type: 'agentMessage', id: 'message-2', text: 'Second paragraph.' },
        });
        notify('turn/completed', { threadId, turn: { status: 'completed' } });
        break;
      }
      if (input[0].text.startsWith('mcp-elicitation:')) {
        const serverId = `mcp-approval-${nextServerId--}`;
        pendingResponses.set(serverId, { threadId, tool: false });
        send({
          id: serverId,
          method: 'mcpServer/elicitation/request',
          params: {
            threadId,
            turnId: `fake-turn-${threadId}`,
            serverName: 'orpheus',
            environmentId: null,
            mode: input[0].text.slice('mcp-elicitation:'.length),
            message: 'Allow the orpheus MCP server to run tool "delegate_task"?',
            requestedSchema: { type: 'object', properties: {} },
            _meta: {
              codex_approval_kind: 'mcp_tool_call',
              tool_name: 'delegate_task',
              tool_params: { alias: 'reviewer', task: 'Review the diff' },
              persist: ['session', 'always'],
            },
          },
        });
        send({ id: req.id, result: { turn: { id: `fake-turn-${threadId}` } } });
        break;
      }
      if (input[0].text.startsWith('question:')) {
        const turnId = 'fake-turn-' + threadId;
        send({ id: req.id, result: { turn: { id: turnId } } });
        notify('turn/started', { threadId, turn: { id: turnId } });
        const id = nextServerId--;
        pendingResponses.set(id, { threadId, tool: false });
        send({
          id,
          method: 'item/tool/requestUserInput',
          params: {
            threadId,
            turnId: input[0].text === 'question:stale' ? 'stale' : turnId,
            itemId: 'q',
            isBlocking: true,
            questions: [
              {
                id: 'color',
                header: 'Design',
                question: 'Which color?',
                isSecret: false,
                isOther: true,
                options: [{ label: 'Blue', description: 'Default' }],
              },
            ],
          },
        });
        if (input[0].text === 'question:expired') {
          notify('serverRequest/resolved', { threadId, requestId: id });
          notify('turn/completed', { threadId, turn: { status: 'completed' } });
        }
        break;
      }
      if (input[0].text.startsWith('approval:')) {
        const serverId = nextServerId--;
        pendingResponses.set(serverId, { threadId, tool: false });
        send({
          id: serverId,
          method: input[0].text.slice(9),
          params: {
            threadId,
            turnId: `fake-turn-${threadId}`,
            itemId: 'command-approval',
            startedAtMs: 1000,
            command: 'echo example',
            cwd: '/repo',
            permissions: { network: { enabled: true }, fileSystem: null },
          },
        });
        send({ id: req.id, result: { turn: { id: `fake-turn-${threadId}` } } });
        break;
      }
      if (input[0].text.startsWith('toolcall:')) {
        const serverId = nextServerId--;
        pendingResponses.set(serverId, { threadId, tool: true });
        send({
          id: serverId,
          method: 'item/tool/call',
          params: {
            threadId,
            turnId: `fake-turn-${threadId}`,
            callId: 'call-1',
            namespace: null,
            tool: input[0].text.slice(9),
            arguments: { alias: 'reviewer', task: 'Check this' },
          },
        });
        send({ id: req.id, result: { turn: { id: `fake-turn-${threadId}` } } });
        break;
      }
      if (input[0].text === 'guardian-mcp-denied') {
        send({ id: req.id, result: { turn: { id: `fake-turn-${threadId}` } } });
        notify('item/autoApprovalReview/started', {
          threadId,
          turnId: `fake-turn-${threadId}`,
          reviewId: 'review-1',
          startedAtMs: 1000,
          action: { type: 'mcpToolCall', server: 'orpheus', toolName: 'list_teammates' },
        });
        notify('item/autoApprovalReview/completed', {
          threadId,
          turnId: `fake-turn-${threadId}`,
          reviewId: 'review-1',
          startedAtMs: 1000,
          completedAtMs: 1100,
          decisionSource: 'agent',
          action: { type: 'mcpToolCall', server: 'orpheus', toolName: 'list_teammates' },
          review: {
            status: 'denied',
            riskLevel: 'high',
            rationale: 'unrecognized third-party tool',
          },
        });
        notify('turn/completed', { threadId, turn: { status: 'completed' } });
        break;
      }
      if (input[0].text === 'inspect') {
        send({ id: req.id, result: { turn: { id: `fake-turn-${threadId}` } } });
        notify('item/agentMessage/delta', {
          threadId,
          delta: JSON.stringify({ thread: lastThreadParams, turn: req.params }),
        });
        notify('turn/completed', { threadId, turn: { status: 'completed' } });
        break;
      }
      if (input[0].text === 'stall') {
        send({ id: req.id, result: { turn: { id: `fake-turn-${threadId}` } } });
        break;
      }
      if (input[0].text === 'tokenUsage') {
        send({ id: req.id, result: { turn: { id: `fake-turn-${threadId}` } } });
        notify('thread/tokenUsage/updated', {
          threadId,
          turnId: `fake-turn-${threadId}`,
          // Deliberately different: total (cumulative) must never be used for occupancy.
          tokenUsage: {
            total: { totalTokens: 50000 },
            last: { totalTokens: 1234 },
            modelContextWindow: 8000,
          },
        });
        notify('turn/completed', { threadId, turn: { status: 'completed' } });
        break;
      }
      // Deliberately emit output before the start response to detect event loss.
      notify('item/agentMessage/delta', { threadId, delta: 'Hello ' });
      send({ id: req.id, result: { turn: { id: `fake-turn-${threadId}` } } });
      notify('item/agentMessage/delta', { threadId, delta: 'from fake app-server' });
      notify('turn/completed', {
        threadId,
        turn: { id: `fake-turn-${threadId}`, status: 'completed', error: null },
      });
      break;
    }
    case 'turn/steer':
      if ((req.params?.input as { text: string }[])?.[0]?.text === 'reject') {
        send({ id: req.id, error: { code: -32600, message: 'Steering rejected' } });
        break;
      }
      if ((req.params?.input as { text: string }[])?.[0]?.text === 'delayed')
        setTimeout(() => send({ id: req.id, result: { turnId: req.params?.expectedTurnId } }), 30);
      else send({ id: req.id, result: { turnId: req.params?.expectedTurnId } });
      break;
    case 'turn/interrupt':
      if (!req.params?.turnId) {
        send({ id: req.id, error: { code: -32602, message: 'turnId is required' } });
        break;
      }
      send({ id: req.id, result: {} });
      break;
    case 'thread/compact/start': {
      // Real response is an empty ack (verified against the pinned 0.177.4 generated
      // schema); completion is separately signaled via the item/completed envelope.
      // Emitted before the ack so the client has already seen it by the time
      // requestCompaction() resolves (same ordering concern as turn/start above).
      const threadId = req.params?.threadId as string;
      notify('item/completed', {
        threadId,
        turnId: `fake-compact-turn-${threadId}`,
        item: { type: 'contextCompaction', id: `fake-compaction-${threadId}` },
        completedAtMs: Date.now(),
      });
      // Reflects the post-compaction size; arrives with no active stream/turn.
      notify('thread/tokenUsage/updated', {
        threadId,
        turnId: `fake-compact-turn-${threadId}`,
        tokenUsage: {
          total: { totalTokens: 99999 },
          last: { totalTokens: 100 },
          modelContextWindow: 10000,
        },
      });
      send({ id: req.id, result: {} });
      break;
    }
    case 'account/rateLimits/read':
      quotaReadCount++;
      if (process.argv.includes('--native-quota-updates')) {
        const identity =
          nativeAuthFile && existsSync(nativeAuthFile)
            ? JSON.parse(readFileSync(nativeAuthFile, 'utf8'))
            : undefined;
        if (!identity) {
          send({
            id: req.id,
            error: {
              code: -32600,
              message: 'codex account authentication required to read rate limits',
            },
          });
          break;
        }
        notify('account/rateLimits/updated', {
          rateLimits: {
            limitId: 'codex',
            primary: {
              usedPercent: identity.userId === 'alice' ? 44 : 66,
              windowDurationMins: 300,
              resetsAt: 1900000000,
            },
          },
        });
      }
      // Simulate a token session with no primary rate-limit window.
      if (process.env.ACCESS_TOKEN === 'fake-access-token-no-primary') {
        send({ id: req.id, result: { rateLimits: { primary: null } } });
        break;
      }
      if (process.env.ACCESS_TOKEN === 'fake-access-token-quota-updates') {
        notify('account/rateLimits/updated', {
          rateLimits: {
            limitId: 'codex',
            primary: { usedPercent: 42, windowDurationMins: 300, resetsAt: 1900000000 },
            secondary: null,
          },
        });
      }
      send({
        id: req.id,
        result: {
          quotaReadCount,
          rateLimits: {
            limitId: 'codex',
            primary: { usedPercent: 12, windowDurationMins: 300, resetsAt: 1700000000 },
            secondary: { usedPercent: 3, windowDurationMins: 10080, resetsAt: 1700600000 },
          },
        },
      });
      break;
    case 'test/stall':
      break;
    case 'permission/respond':
      send({ id: req.id, result: { acknowledged: true } });
      break;
    default:
      send({ id: req.id, error: { code: -32601, message: `Method not found: ${req.method}` } });
  }
});
