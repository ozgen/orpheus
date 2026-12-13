import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { CodexAdapter } from '../../../src/providers/codex/codexAdapter.ts';

const fixturePath = fileURLToPath(
  new URL('../../fixtures/codex/fakeAppServer.ts', import.meta.url),
);

async function createConnectedAdapter(): Promise<CodexAdapter> {
  const adapter = new CodexAdapter(() => ({
    command: process.execPath,
    args: ['--experimental-strip-types', fixturePath],
  }));
  await adapter.connect({ accessToken: 'fake-access-token' });
  return adapter;
}

test('submitPrompt starts a thread and streamResponse yields deltas then done', async () => {
  const adapter = await createConnectedAdapter();
  try {
    const { threadRef } = await adapter.submitPrompt(undefined, 'hi');
    assert.ok(threadRef.startsWith('fake-thread-'));

    const events = [];
    for await (const event of adapter.streamResponse(threadRef)) {
      events.push(event);
    }
    assert.deepEqual(events, [
      { type: 'delta', text: 'Hello ' },
      { type: 'delta', text: 'from fake app-server' },
      { type: 'done' },
    ]);
  } finally {
    adapter.dispose();
  }
});

test('cancel sends turn/interrupt without throwing', async () => {
  const adapter = await createConnectedAdapter();
  try {
    const { threadRef } = await adapter.submitPrompt(undefined, 'hi');
    await assert.doesNotReject(() => adapter.cancel(threadRef));
  } finally {
    adapter.dispose();
  }
});

test('resumeSession and requestCompaction round-trip without throwing', async () => {
  const adapter = await createConnectedAdapter();
  try {
    const { threadRef } = await adapter.submitPrompt(undefined, 'hi');
    await assert.doesNotReject(() => adapter.resumeSession(threadRef));
    await assert.doesNotReject(() => adapter.requestCompaction(threadRef));
  } finally {
    adapter.dispose();
  }
});

test('readQuota normalizes the primary rate-limit window', async () => {
  const adapter = await createConnectedAdapter();
  try {
    const quota = await adapter.readQuota();
    assert.equal(quota?.usedPercent, 12);
    assert.equal(quota?.resetsAt, 1700000000);
    assert.ok(quota?.raw);
  } finally {
    adapter.dispose();
  }
});

test('resolvePermissionRequest round-trips without throwing', async () => {
  const adapter = await createConnectedAdapter();
  try {
    await assert.doesNotReject(() => adapter.resolvePermissionRequest('req-1', 'approve'));
  } finally {
    adapter.dispose();
  }
});

test('concurrent threads on one adapter instance stay independent', async () => {
  const adapter = await createConnectedAdapter();
  try {
    const first = await adapter.submitPrompt(undefined, 'first');
    const second = await adapter.submitPrompt(undefined, 'second');
    assert.notEqual(first.threadRef, second.threadRef);
  } finally {
    adapter.dispose();
  }
});
