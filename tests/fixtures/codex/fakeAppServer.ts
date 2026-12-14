#!/usr/bin/env node
/**
 * Fake `codex app-server`-shaped NDJSON JSON-RPC process for integration
 * tests. Never used by src/: test-only. Responses are shaped per
 * docs/provider-capabilities.md and the live-verified shapes in
 * codexAdapter.ts's comments; thread/start+turn/start responses are the
 * documented-but-not-live-verified ones, since the real pair was
 * deliberately not exercised against a live account during development.
 */
import { createInterface } from 'node:readline';

const rl = createInterface({ input: process.stdin });
const threads = new Map<string, number>();
let nextThreadId = 1;
let experimentalApi = false;
let initialized = false;
const pendingResponses = new Map<number, { threadId: string; tool: boolean }>();
let nextServerId = -1;
let lastThreadParams: unknown;

function send(message: unknown): void {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function notify(method: string, params: unknown): void {
  send({ method, params });
}

rl.on('line', (line) => {
  if (!line.trim()) return;
  const req = JSON.parse(line) as { id: number; method: string; params?: Record<string, unknown> };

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
      send({ id: req.id, result: { threadId: req.params?.threadId } });
      break;
    case 'turn/start': {
      const threadId = req.params?.threadId as string;
      if (!Array.isArray(req.params?.input)) {
        send({ id: req.id, error: { code: -32602, message: 'input is required' } });
        break;
      }
      const input = req.params.input as { text: string }[];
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
    case 'turn/interrupt':
      if (!req.params?.turnId) {
        send({ id: req.id, error: { code: -32602, message: 'turnId is required' } });
        break;
      }
      send({ id: req.id, result: {} });
      break;
    case 'thread/compact/start':
      send({ id: req.id, result: { status: 'completed' } });
      break;
    case 'account/rateLimits/read':
      // process.env.ACCESS_TOKEN lets a test simulate the real app-server
      // returning no primary rate-limit window (e.g. a SIWC-token session),
      // without disturbing the default populated-primary behavior above.
      if (process.env.ACCESS_TOKEN === 'fake-access-token-no-primary') {
        send({ id: req.id, result: { rateLimits: { primary: null } } });
        break;
      }
      send({
        id: req.id,
        result: {
          rateLimits: {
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
