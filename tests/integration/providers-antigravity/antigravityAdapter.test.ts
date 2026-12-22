import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AntigravityAdapter,
  type AntigravityRuntimeLauncher,
} from '../../../src/providers/antigravity/antigravityAdapter.ts';
import type { StreamEvent } from '../../../src/providers/provider.contract.ts';
const fixture = fileURLToPath(
  new URL('../../fixtures/antigravity/fakeAntigravity.ts', import.meta.url),
);

test('official SDK transport streams independent sessions, denies permissions, cancels and recovers without replay duplication', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orpheus-agy-wire-'));
  const old = process.env.HOME,
    oldProfile = process.env.USERPROFILE;
  process.env.HOME = root;
  process.env.USERPROFILE = root;
  const invocations: Parameters<AntigravityRuntimeLauncher>[0][] = [];
  let tier = 'free-tier',
    allow = true,
    failure = '';
  const launch: AntigravityRuntimeLauncher = (invocation) => {
    invocations.push(invocation);
    return spawn(process.execPath, ['--experimental-strip-types', fixture, ...invocation.args], {
      cwd: invocation.cwd,
      env: { ...invocation.env, FIXTURE_HISTORY: root, FIXTURE_TIER: tier },
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    });
  };
  const handle = { executable: process.execPath, identity: 'fixture@example.invalid' };
  const options = {
    runtimeRoot: join(root, 'runtime'),
    checkAccess: () => {
      if (!allow) throw new Error('Trust revoked');
    },
    verify: async () => handle,
    models: async () => [],
    quota: async () => undefined,
    failure: (reason: string) => {
      failure = reason;
    },
    launch,
  };
  let adapter = new AntigravityAdapter(options);
  const events = async (ref: string) => {
    const all: StreamEvent[] = [];
    for await (const event of adapter.streamResponse(ref)) all.push(event);
    return all;
  };
  const text = (all: StreamEvent[]) =>
    all
      .filter((e) => e.type === 'delta')
      .map((e) => e.text)
      .join('');
  const submit = (prompt: string, thread?: string, conversation = 'a') =>
    adapter.submitPrompt(thread, prompt, {
      conversationDirectory: join(root, conversation),
      permissionMode: 'readOnly',
      networkAccess: false,
    });
  try {
    await adapter.connect(handle);
    const [a, b] = await Promise.all([submit('marker-a'), submit('marker-b', undefined, 'b')]);
    assert.notEqual(a.threadRef, b.threadRef);
    assert.equal(text(await events(a.threadRef)), 'marker-a 🌍');
    assert.equal(text(await events(b.threadRef)), 'marker-b 🌍');
    const denied = await submit('permission', a.threadRef);
    assert.match(text(await events(denied.threadRef)), /cancelled/);
    const cancel = await submit('cancel', b.threadRef, 'b');
    for await (const event of adapter.streamResponse(cancel.threadRef))
      if (event.type === 'delta') await adapter.cancel(cancel.threadRef);
    await adapter.shutdown();
    adapter = new AntigravityAdapter(options);
    await adapter.connect(handle);
    await adapter.resumeSession(a.threadRef);
    const recovered = await submit('recall', a.threadRef);
    assert.equal(text(await events(recovered.threadRef)), 'marker-a 🌍');
    await assert.rejects(submit('different directory', a.threadRef, 'b'), /another conversation/);
    const count = invocations.length;
    await assert.rejects(
      adapter.submitPrompt(undefined, 'unsafe', { permissionMode: 'workspaceWrite' }),
      /conversation-only/,
    );
    await assert.rejects(
      adapter.submitPrompt(undefined, 'unsafe', { networkAccess: true }),
      /conversation-only/,
    );
    await assert.rejects(
      adapter.submitPrompt(undefined, 'unsafe', { model: 'unverified' }),
      /conversation-only/,
    );
    await assert.rejects(adapter.submitPrompt(undefined, '/config'), /slash commands/);
    await assert.rejects(
      adapter.submitPrompt(undefined, 'plain', { instructions: '/config' }),
      /slash commands/,
    );
    assert.equal(invocations.length, count);
    assert.ok(
      invocations.every(
        (i) =>
          i.args.includes('--include-default-customizations=false') &&
          i.args.includes('orpheus-conversation') &&
          i.env.HOME === root,
      ),
    );
    const unexpected = await submit('unexpected-tool', a.threadRef);
    assert.ok((await events(unexpected.threadRef)).some((e) => e.type === 'error'));
    assert.match(failure, /unexpected tool/);
    tier = 'unknown-plan';
    await assert.rejects(submit('blocked', undefined, 'c'), /plan entitlement/);
    allow = false;
    await mkdir(join(root, 'd'), { recursive: true });
    await assert.rejects(submit('blocked', undefined, 'd'), /Trust revoked/);
  } finally {
    await adapter.shutdown();
    if (old === undefined) delete process.env.HOME;
    else process.env.HOME = old;
    if (oldProfile === undefined) delete process.env.USERPROFILE;
    else process.env.USERPROFILE = oldProfile;
    await rm(root, { recursive: true, force: true });
  }
});

test('runtime version verification accepts CLI 1.6.2 alongside 1.5.32 and rejects an unverified version', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orpheus-agy-version-'));
  const old = process.env.HOME,
    oldProfile = process.env.USERPROFILE;
  process.env.HOME = root;
  process.env.USERPROFILE = root;
  const handle = { executable: process.execPath, identity: 'fixture@example.invalid' };
  const makeAdapter = (fixtureVersion: string) =>
    new AntigravityAdapter({
      runtimeRoot: join(root, 'runtime'),
      checkAccess: () => {},
      verify: async () => handle,
      models: async () => [],
      quota: async () => undefined,
      failure: () => {},
      launch: (invocation) =>
        spawn(process.execPath, ['--experimental-strip-types', fixture, ...invocation.args], {
          cwd: invocation.cwd,
          env: { ...invocation.env, FIXTURE_HISTORY: root, FIXTURE_VERSION: fixtureVersion },
          stdio: ['pipe', 'pipe', 'pipe'],
          detached: process.platform !== 'win32',
        }),
    });
  try {
    const verified = makeAdapter('1.6.2');
    await verified.connect(handle);
    const result = await verified.submitPrompt(undefined, 'marker', {
      conversationDirectory: join(root, 'verified'),
    });
    const text: string[] = [];
    for await (const event of verified.streamResponse(result.threadRef))
      if (event.type === 'delta') text.push(event.text);
    assert.equal(text.join(''), 'marker 🌍');
    await verified.shutdown();

    const unverified = makeAdapter('9.9.9');
    await unverified.connect(handle);
    await assert.rejects(
      unverified.submitPrompt(undefined, 'marker', {
        conversationDirectory: join(root, 'unverified'),
      }),
      /has not been verified for conversation-only execution/,
    );
    await unverified.shutdown();
  } finally {
    if (old === undefined) delete process.env.HOME;
    else process.env.HOME = old;
    if (oldProfile === undefined) delete process.env.USERPROFILE;
    else process.env.USERPROFILE = oldProfile;
    await rm(root, { recursive: true, force: true });
  }
});

test(
  'native capacity retries are visible, completion settles progress, and cancellation works before the first text',
  { timeout: 5000 },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'orpheus-agy-capacity-'));
    const old = process.env.HOME,
      oldProfile = process.env.USERPROFILE;
    process.env.HOME = root;
    process.env.USERPROFILE = root;
    const logs: string[] = [];
    const handle = { executable: process.execPath, identity: 'fixture@example.invalid' };
    const adapter = new AntigravityAdapter({
      runtimeRoot: join(root, 'runtime'),
      checkAccess: () => {},
      verify: async () => handle,
      models: async () => [],
      quota: async () => undefined,
      failure: () => {},
      log: (message: string) => logs.push(message),
      launch: (invocation) =>
        spawn(process.execPath, ['--experimental-strip-types', fixture, ...invocation.args], {
          cwd: invocation.cwd,
          env: { ...invocation.env, FIXTURE_HISTORY: root },
          stdio: ['pipe', 'pipe', 'pipe'],
          detached: process.platform !== 'win32',
        }),
    });
    const collect = async (ref: string) => {
      const all: StreamEvent[] = [];
      for await (const event of adapter.streamResponse(ref)) all.push(event);
      return all;
    };
    try {
      await adapter.connect(handle);
      const first = await adapter.submitPrompt(undefined, 'capacity-retry', {
        conversationDirectory: join(root, 'conversation'),
      });
      const events = await collect(first.threadRef);
      assert.ok(
        events.some((e) => e.type === 'activity' && e.activity.detail?.includes('HTTP 503')),
        'native capacity/backoff must be visible before the response',
      );
      assert.ok(events.some((e) => e.type === 'activity' && e.activity.status === 'completed'));
      assert.ok(events.some((e) => e.type === 'done'));
      assert.equal(
        events
          .filter((e) => e.type === 'delta')
          .map((e) => e.text)
          .join(''),
        'Recovered response',
      );
      assert.ok(!JSON.stringify(events).includes('PRIVATE_REASONING'));
      const second = await adapter.submitPrompt(first.threadRef, 'cancel-during-retry', {
        conversationDirectory: join(root, 'conversation'),
      });
      const cancelled: StreamEvent[] = [];
      let requested = false;
      for await (const event of adapter.streamResponse(second.threadRef)) {
        cancelled.push(event);
        if (
          !requested &&
          event.type === 'activity' &&
          event.activity.detail?.includes('HTTP 503')
        ) {
          requested = true;
          await adapter.cancel(second.threadRef);
        }
      }
      assert.equal(requested, true);
      assert.ok(cancelled.some((e) => e.type === 'error' && e.cancelled === true));
      assert.ok(cancelled.some((e) => e.type === 'activity' && e.activity.status === 'cancelled'));
      assert.equal(cancelled.filter((e) => e.type === 'delta').length, 0);
      assert.ok(logs.some((line) => line.includes('retry')));
      assert.ok(logs.some((line) => line.includes('cancel acknowledged')));
      assert.ok(!logs.join('').includes('PRIVATE_REASONING'));
    } finally {
      await adapter.shutdown();
      if (old === undefined) delete process.env.HOME;
      else process.env.HOME = old;
      if (oldProfile === undefined) delete process.env.USERPROFILE;
      else process.env.USERPROFILE = oldProfile;
      await rm(root, { recursive: true, force: true });
    }
  },
);
