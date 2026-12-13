#!/usr/bin/env node
/**
 * Fake `codex app-server`-shaped NDJSON JSON-RPC process for integration
 * tests. Never used by src/ — test-only. Responses are shaped per
 * docs/provider-capabilities.md and the live-verified shapes in
 * codexAdapter.ts's comments; thread/start+turn/start responses are the
 * documented-but-not-live-verified ones, since the real pair was
 * deliberately not exercised against a live account during development.
 */
import { createInterface } from 'node:readline';

const rl = createInterface({ input: process.stdin });
const threads = new Map<string, number>();
let nextThreadId = 1;

function send(message: unknown): void {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function notify(method: string, params: unknown): void {
  send({ method, params });
}

rl.on('line', (line) => {
  if (!line.trim()) return;
  const req = JSON.parse(line) as { id: number; method: string; params?: Record<string, unknown> };

  switch (req.method) {
    case 'initialize':
      send({ id: req.id, result: { userAgent: 'fake/0.0.0', codexHome: '/fake/.codex' } });
      break;
    case 'thread/start': {
      const threadId = `fake-thread-${nextThreadId++}`;
      threads.set(threadId, 0);
      send({ id: req.id, result: { threadId } });
      break;
    }
    case 'thread/resume':
      send({ id: req.id, result: { threadId: req.params?.threadId } });
      break;
    case 'turn/start': {
      const threadId = req.params?.threadId as string;
      send({ id: req.id, result: { turnId: `fake-turn-${threadId}` } });
      notify('turn/output_delta', { threadId, delta: 'Hello ' });
      notify('turn/output_delta', { threadId, delta: 'from fake app-server' });
      notify('turn/completed', { threadId });
      break;
    }
    case 'turn/interrupt':
      send({ id: req.id, result: {} });
      break;
    case 'thread/compact/start':
      send({ id: req.id, result: { status: 'completed' } });
      break;
    case 'account/rateLimits/read':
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
    case 'permission/respond':
      send({ id: req.id, result: { acknowledged: true } });
      break;
    default:
      send({ id: req.id, error: { code: -32601, message: `Method not found: ${req.method}` } });
  }
});
