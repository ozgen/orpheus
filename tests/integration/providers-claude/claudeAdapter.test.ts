import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ClaudeAdapter,
  type ClaudeRuntimeLauncher,
} from '../../../src/providers/claude/claudeAdapter.ts';
import type { StreamEvent } from '../../../src/providers/provider.contract.ts';

const fixture = fileURLToPath(new URL('../../fixtures/claude/fakeClaude.ts', import.meta.url));

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-claude-'));
  const invocations: Parameters<ClaudeRuntimeLauncher>[0][] = [];
  const children: ChildProcessWithoutNullStreams[] = [];
  let bound = false;
  const launch: ClaudeRuntimeLauncher = (invocation) => {
    assert.equal(bound, true, 'identity must be persisted before launch');
    invocations.push(invocation);
    const child = spawn(
      process.execPath,
      ['--experimental-strip-types', fixture, ...invocation.args],
      {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { CLAUDE_CONFIG_DIR: dir },
      },
    );
    children.push(child);
    return child;
  };
  const adapter = new ClaudeAdapter(launch);
  await adapter.connect({ executable: '/not-an-installed-runtime', configDirectory: dir });
  const bind = async () => {
    bound = true;
  };
  const submit = (prompt: string, ref?: string) =>
    adapter.submitPrompt(ref, prompt, {
      onThreadReady: async () => {
        bound = true;
      },
    });
  return {
    dir,
    adapter,
    invocations,
    children,
    launch,
    bind,
    submit,
    cleanup: async () => {
      await adapter.shutdown();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

async function events(adapter: ClaudeAdapter, id: string): Promise<StreamEvent[]> {
  const result: StreamEvent[] = [];
  for await (const event of adapter.streamResponse(id)) result.push(event);
  return result;
}

test('prepared native mode requires fresh consent for every turn and refuses restrictive ceilings before consent', async () => {
  const t = await setup();
  let confirmed = false;
  let confirmations = 0;
  const contexts: { sessionId?: string; cwd?: string }[] = [];
  const adapter = new ClaudeAdapter(t.launch, undefined, async (context) => {
    confirmations++;
    contexts.push(context);
    return confirmed;
  });
  const native = {
    permissionMode: 'dangerFullAccess' as const,
    approvalPolicy: 'never' as const,
    networkAccess: true,
    onThreadReady: t.bind,
    sessionId: 'session-1',
    cwd: t.dir,
  };
  try {
    await adapter.connect({ executable: '/fake/claude', configDirectory: t.dir });
    for (const policy of [
      { ...native, permissionMode: 'readOnly' as const },
      { ...native, permissionMode: 'workspaceWrite' as const },
      { ...native, approvalPolicy: 'on-request' as const },
      { ...native, networkAccess: false },
      { ...native, workspaceFree: true },
    ])
      await assert.rejects(adapter.submitPrompt(undefined, 'normal', policy), /cannot enforce/);
    assert.equal(confirmations, 0);
    await assert.rejects(adapter.submitPrompt(undefined, 'normal', native), /not confirmed/);
    assert.equal(t.invocations.length, 0);
    confirmed = true;
    const first = await adapter.submitPrompt(undefined, 'normal', native);
    assert.equal((await events(adapter, first.threadRef)).at(-1)?.type, 'done');
    confirmed = false;
    await assert.rejects(adapter.submitPrompt(first.threadRef, 'normal', native), /not confirmed/);
    assert.equal(t.invocations.length, 1);
    assert.equal(confirmations, 3);
    assert.ok(contexts.every((c) => c.sessionId === 'session-1' && c.cwd === t.dir));
    assert.equal(adapter.canEnforceDelegation(native), true);
    for (const permissionMode of ['readOnly', 'workspaceWrite', 'dangerFullAccess'])
      for (const approvalPolicy of ['untrusted', 'on-request', 'never'])
        for (const networkAccess of [false, true])
          assert.equal(
            adapter.canEnforceDelegation({ permissionMode, approvalPolicy, networkAccess }),
            permissionMode === 'dangerFullAccess' && approvalPolicy === 'never' && networkAccess,
          );
  } finally {
    await adapter.shutdown();
    await t.cleanup();
  }
});

test('cancellation while native confirmation is open cannot launch after consent arrives', async () => {
  let consent!: (answer: boolean) => void;
  const controller = new AbortController();
  const adapter = new ClaudeAdapter(
    () => {
      throw new Error('Must never launch');
    },
    undefined,
    () =>
      new Promise<boolean>((resolve) => {
        consent = resolve;
      }),
  );
  await adapter.connect({ executable: '/fake/claude', configDirectory: '/fake/config' });
  const pending = adapter.submitPrompt(undefined, 'normal', {
    permissionMode: 'dangerFullAccess',
    approvalPolicy: 'never',
    networkAccess: true,
    signal: controller.signal,
  });
  controller.abort();
  consent(true);
  await assert.rejects(pending, /cancelled/);
  await adapter.shutdown();
});

test('aborted old signals and late child events cannot cancel the next turn', async () => {
  const t = await setup();
  try {
    const controller = new AbortController();
    const first = await t.adapter.submitPrompt(undefined, 'normal', {
      signal: controller.signal,
      onThreadReady: t.bind,
    });
    await events(t.adapter, first.threadRef);
    const next = await t.submit('hold', first.threadRef);
    const stream = t.adapter.streamResponse(next.threadRef)[Symbol.asyncIterator]();
    await stream.next();
    controller.abort();
    assert.equal(t.children[1].signalCode, null);
    t.children[0].stdout.emit('data', Buffer.from('{"type":"system","session_id":"old"}\n'));
    assert.equal(t.children[1].signalCode, null);
    await t.adapter.cancel(next.threadRef);
    await stream.return?.();
  } finally {
    await t.cleanup();
  }
});

test('child error interrupts its own process and surfaces the failure', async () => {
  const t = await setup();
  try {
    const { threadRef } = await t.submit('hold');
    const stream = t.adapter.streamResponse(threadRef)[Symbol.asyncIterator]();
    await stream.next();
    t.children[0].emit('error', new Error('Mock child failure'));
    const terminal = await stream.next();
    assert.equal(terminal.value?.type, 'error');
    assert.match((terminal.value as { message: string }).message, /Mock child failure/);
    await stream.return?.();
  } finally {
    await t.cleanup();
  }
});

for (const prompt of ['normal', 'chunked', 'final-only', 'tools', 'subagent', 'stderr'])
  test(`offline Claude ${prompt}: streams one answer and completes only after closure`, async () => {
    const t = await setup();
    try {
      const { threadRef } = await t.submit(prompt);
      const received = await events(t.adapter, threadRef);
      assert.equal(received.filter((e) => e.type === 'done').length, 1);
      assert.equal(received.at(-1)?.type, 'done');
      assert.equal(
        received
          .filter((e) => e.type === 'delta' || e.type === 'message')
          .map((e) => e.text)
          .join(''),
        'Hello 🌍',
      );
      assert.notEqual(t.children[0].exitCode, null);
      if (prompt === 'tools')
        assert.deepEqual(
          received.filter((e) => e.type === 'activity').map((e) => e.activity.status),
          ['running', 'completed'],
        );
      const args = t.invocations[0].args;
      assert.ok(args.includes('--permission-prompts'));
      assert.ok(!args.some((arg) => /skip-permissions|--bare|--continue/.test(arg)));
    } finally {
      await t.cleanup();
    }
  });

for (const prompt of [
  'mismatch',
  'malformed',
  'truncated',
  'missing-result',
  'invalid-result',
  'permission-denied',
  'result-error',
  'exit-error',
  'late-error',
])
  test(`offline Claude ${prompt} fails without a success event`, async () => {
    const t = await setup();
    try {
      const { threadRef } = await t.submit(prompt);
      const received = await events(t.adapter, threadRef);
      assert.equal(received.filter((e) => e.type === 'error').length, 1);
      assert.ok(!received.some((e) => e.type === 'done'));
      if (prompt === 'missing-result') assert.equal(received[0].type, 'delta');
    } finally {
      await t.cleanup();
    }
  });

test('native references resume across adapter restart; accounts and simultaneous sessions stay separate', async () => {
  const a = await setup(),
    b = await setup();
  let restarted: ClaudeAdapter | undefined;
  try {
    const first = await a.submit('normal');
    const second = await a.submit('tools');
    const other = await b.submit('normal');
    assert.notEqual(first.threadRef, second.threadRef);
    assert.notEqual(a.invocations[0].configDirectory, b.invocations[0].configDirectory);
    await Promise.all([
      events(a.adapter, first.threadRef),
      events(a.adapter, second.threadRef),
      events(b.adapter, other.threadRef),
    ]);
    await a.adapter.shutdown();
    restarted = new ClaudeAdapter(a.launch);
    await restarted.connect({ executable: '/fake', configDirectory: a.dir });
    const resumed = await restarted.submitPrompt(first.threadRef, 'normal', {
      model: 'chosen-model',
      reasoningEffort: 'high',
      instructions: 'Project instructions',
      teammatesContext: 'Current roster',
    });
    await events(restarted, resumed.threadRef);
    const saved = JSON.parse(
      await readFile(join(a.dir, `${first.threadRef}.fixture.json`), 'utf8'),
    );
    assert.equal(saved.id, first.threadRef);
    assert.equal(saved.prompt, 'Current roster\n\nnormal');
    assert.ok(saved.args.includes('--resume'));
    assert.ok(!saved.args.includes('--session-id'));
    assert.ok(saved.args.includes('chosen-model'));
    assert.ok(saved.args.includes('--append-system-prompt'));
    const unknown = await restarted.submitPrompt('00000000-0000-0000-0000-000000000000', 'normal');
    assert.equal((await events(restarted, unknown.threadRef)).at(-1)?.type, 'error');
  } finally {
    await restarted?.shutdown();
    await a.cleanup();
    await b.cleanup();
  }
});

test('cancellation is targeted, idempotent and preserves partial output before resume', async () => {
  const t = await setup();
  try {
    const first = await t.submit('hold');
    const other = await t.submit('normal');
    const iterator = t.adapter.streamResponse(first.threadRef)[Symbol.asyncIterator]();
    assert.equal((await iterator.next()).value?.type, 'delta');
    await assert.rejects(t.submit('normal', first.threadRef), /active turn/);
    await Promise.all([t.adapter.cancel(first.threadRef), t.adapter.cancel(first.threadRef)]);
    const tail: StreamEvent[] = [];
    for (;;) {
      const item = await iterator.next();
      if (item.done) break;
      tail.push(item.value);
    }
    assert.equal(tail.at(-1)?.type, 'error');
    assert.equal((tail.at(-1) as { cancelled: boolean }).cancelled, true);
    assert.ok(!tail.some((e) => e.type === 'done'));
    assert.equal((await events(t.adapter, other.threadRef)).at(-1)?.type, 'done');
    const resumed = await t.submit('normal', first.threadRef);
    assert.equal((await events(t.adapter, resumed.threadRef)).at(-1)?.type, 'done');
  } finally {
    await t.cleanup();
  }
});

test('abort before launch and failed identity persistence never call the launcher', async () => {
  let launches = 0;
  const adapter = new ClaudeAdapter(() => {
    launches++;
    throw new Error('must not launch');
  });
  await adapter.connect({ executable: '/fake', configDirectory: '/fake-home' });
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    adapter.submitPrompt(undefined, 'test', { signal: controller.signal }),
    /abort/i,
  );
  await assert.rejects(
    adapter.submitPrompt(undefined, 'test', {
      onThreadReady: async () => {
        throw new Error('persistence failed');
      },
    }),
    /persistence/,
  );
  for (const policy of [
    { workspaceFree: true },
    { permissionMode: 'readOnly' as const },
    { approvalPolicy: 'never' as const },
    { networkAccess: true },
  ])
    await assert.rejects(adapter.submitPrompt(undefined, 'test', policy), /cannot enforce/);
  await assert.rejects(adapter.submitPrompt('not-a-uuid', 'test'), /identity/);
  assert.equal(launches, 0);
  assert.equal(adapter.canEnforceDelegation(), false);
  assert.deepEqual(adapter.capabilities, {
    cancel: true,
    resumeSession: false,
    resolvePermissionRequest: false,
    readQuota: false,
    listModels: true,
    steer: false,
    requestCompaction: false,
    attachments: { images: true, text: true },
  });
  await adapter.shutdown();
});

test('abort during MCP setup cleans the late connection without submitting', async () => {
  let release!: () => void;
  let started!: () => void;
  const entered = new Promise<void>((resolve) => {
    started = resolve;
  });
  let stopped = 0,
    launches = 0;
  const controller = new AbortController();
  const adapter = new ClaudeAdapter(
    () => {
      launches++;
      throw new Error('must not launch');
    },
    async () => {
      started();
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return {
        servers: {},
        stop: async () => {
          stopped++;
        },
      };
    },
  );
  await adapter.connect({ executable: '/fake', configDirectory: '/fake-home' });
  const submitted = adapter.submitPrompt(undefined, 'test', { signal: controller.signal });
  const rejected = assert.rejects(submitted, /cancelled/);
  await entered;
  controller.abort();
  release();
  await rejected;
  await adapter.shutdown();
  assert.equal(stopped, 1);
  assert.equal(launches, 0);
});

test('cancellation after process exit waits for stdio close without signalling an exited child', async () => {
  const t = await setup();
  let releaseClose: (() => void) | undefined;
  try {
    const { threadRef } = await t.submit('hold');
    const iterator = t.adapter.streamResponse(threadRef)[Symbol.asyncIterator]();
    assert.equal((await iterator.next()).value?.type, 'delta');
    const child = t.children[0];
    const kill = child.kill.bind(child);
    let attempts = 0;
    child.kill = () => {
      attempts++;
      return false;
    };
    const emit = child.emit.bind(child);
    const closePending = new Promise<void>((resolve) => {
      // Hold the close notification to exercise the interval after exit deterministically.
      child.emit = (event: string | symbol, ...args: unknown[]) => {
        if (event !== 'close') return emit(event, ...args);
        releaseClose = () => {
          releaseClose = undefined;
          child.emit = emit;
          emit(event, ...args);
        };
        resolve();
        return true;
      };
    });
    const closed = once(child, 'close');
    kill('SIGKILL');
    await closePending;
    const cancelled = t.adapter.cancel(threadRef);
    void cancelled.catch(() => {});
    await Promise.resolve();
    assert.equal(attempts, 0);
    releaseClose!();
    await cancelled;
    await closed;
    assert.equal((await iterator.next()).value?.type, 'error');
    await iterator.return?.();
  } finally {
    releaseClose?.();
    await t.cleanup();
  }
});

test('truncated stdout waits for process closure without signalling the exiting runtime', async () => {
  const t = await setup();
  let release: (() => void) | undefined;
  try {
    const { threadRef } = await t.submit('hold');
    const iterator = t.adapter.streamResponse(threadRef)[Symbol.asyncIterator]();
    assert.equal((await iterator.next()).value?.type, 'delta');
    const child = t.children[0];
    const kill = child.kill.bind(child);
    release = () => {
      kill('SIGKILL');
    };
    let attempts = 0;
    child.kill = () => {
      attempts++;
      return false;
    };
    child.stdout.emit('data', Buffer.from('{"type":'));
    child.stdout.emit('end');
    let settled = false;
    const terminal = iterator.next().then((event) => {
      settled = true;
      return event;
    });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(attempts, 0);
    assert.equal(settled, false);
    const closed = once(child, 'close');
    release();
    await closed;
    const event = (await terminal).value;
    assert.equal(event?.type, 'error');
    assert.match((event as { message: string }).message, /Truncated Claude runtime stream frame/);
    assert.equal((await iterator.next()).done, true);
  } finally {
    release?.();
    await t.cleanup();
  }
});

test('launcher failure surfaces and interruption failure rejects until the owned child closes', async () => {
  const failed = new ClaudeAdapter(() => {
    throw new Error('launch failed');
  });
  await failed.connect({ executable: '/fake', configDirectory: '/fake-home' });
  await assert.rejects(failed.submitPrompt(undefined, 'test'), /launch failed/);
  await failed.shutdown();
  const t = await setup();
  try {
    const { threadRef } = await t.submit('hold');
    const iterator = t.adapter.streamResponse(threadRef)[Symbol.asyncIterator]();
    await iterator.next();
    const child = t.children[0],
      kill = child.kill.bind(child);
    child.kill = () => false;
    await assert.rejects(t.adapter.cancel(threadRef), /not be confirmed/);
    assert.equal((await iterator.next()).value?.type, 'error');
    await assert.rejects(t.submit('normal', threadRef), /active turn/);
    const closed = new Promise<void>((resolve) => child.once('close', () => resolve()));
    kill('SIGINT');
    await closed;
    await iterator.return?.();
    await assert.rejects(t.adapter.shutdown(), /not be confirmed/);
  } finally {
    for (const child of t.children)
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGINT');
    await rm(t.dir, { recursive: true, force: true });
  }
});

// T019 regression: confirms the adapter switches to stream-json input and builds the
// correct Messages-API content blocks when attachments are present. Genuine delivery (the
// model actually using the image/text) was confirmed separately against a real account per
// docs/provider-capabilities.md; this fixture never runs inference, so it only proves the
// wire shape the adapter constructs, not comprehension.
test('attachments switch to --input-format stream-json and build image/text content blocks', async () => {
  const t = await setup();
  try {
    const imageBytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR4nGP4z8AAAAMBAQAY3Y2wAAAAAElFTkSuQmCC',
      'base64',
    );
    const imagePath = join(t.dir, 'swatch.png');
    const textPath = join(t.dir, 'notes.txt');
    await writeFile(imagePath, imageBytes);
    await writeFile(textPath, 'the secret codeword is PELICAN-7');
    await t.bind();
    const { threadRef } = await t.adapter.submitPrompt(undefined, 'hello', {
      attachments: [
        { path: imagePath, originalName: 'swatch.png', mimeType: 'image/png', kind: 'image' },
        { path: textPath, originalName: 'notes.txt', mimeType: 'text/plain', kind: 'text' },
      ],
    });
    const received = await events(t.adapter, threadRef);
    assert.equal(received.at(-1)?.type, 'done');
    assert.ok(t.invocations[0].args.includes('--input-format'));
    assert.equal(
      t.invocations[0].args[t.invocations[0].args.indexOf('--input-format') + 1],
      'stream-json',
    );
    const state = JSON.parse(await readFile(join(t.dir, `${threadRef}.fixture.json`), 'utf8')) as {
      prompt: string;
    };
    const sent = JSON.parse(state.prompt.trim());
    assert.equal(sent.type, 'user');
    const blocks = sent.message.content as { type: string; text?: string; source?: unknown }[];
    assert.equal(blocks[0].type, 'text');
    assert.equal(blocks[0].text, 'hello');
    const image = blocks.find((b) => b.type === 'image');
    assert.deepEqual(image?.source, {
      type: 'base64',
      media_type: 'image/png',
      data: imageBytes.toString('base64'),
    });
    const textBlock = blocks.find((b) => b.type === 'text' && b.text?.includes('PELICAN-7'));
    assert.match(textBlock?.text ?? '', /notes\.txt/);
  } finally {
    await t.cleanup();
  }
});

test("listModels returns a small static catalog sourced from the CLI's own --model/--effort help text, not a live call", async () => {
  const adapter = new ClaudeAdapter(() => {
    throw new Error('listModels must never launch the runtime');
  });
  const models = await adapter.listModels();
  assert.ok(models.length > 0);
  for (const model of models) {
    assert.ok(model.id);
    assert.ok(model.displayName);
    assert.deepEqual(
      model.reasoningEfforts?.map((e) => e.effort),
      ['low', 'medium', 'high', 'xhigh', 'max'],
    );
  }
  assert.equal(models.filter((m) => m.isDefault).length, 1);
});

test('Claude reconciles reindexed final text only within its original message', async () => {
  const t = await setup();
  try {
    const { threadRef } = await t.submit('offset');
    const received = await events(t.adapter, threadRef);
    assert.deepEqual(received, [
      { type: 'delta', itemId: 'message-1:1', text: 'Hello ' },
      { type: 'delta', itemId: 'message-1:1', text: '🌍' },
      { type: 'message', itemId: 'message-2:0', text: 'Hello 🌍' },
      { type: 'done' },
    ]);
  } finally {
    await t.cleanup();
  }
});

for (const scenario of ['allow', 'deny', 'throw', 'cancel', 'duplicate', 'stop']) {
  test('Claude host permission channel: ' + scenario, { timeout: 10000 }, async () => {
    const t = await setup();
    let started!: () => void;
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    let signal: AbortSignal | undefined;
    let observed: unknown;
    const adapter = new ClaudeAdapter(
      t.launch,
      undefined,
      async () => true,
      async (request) => {
        signal = request.signal;
        observed = { tool: request.tool, input: request.input, threadId: request.threadId };
        started();
        if (scenario === 'throw') throw new Error('UI unavailable');
        if (scenario === 'stop' || scenario === 'cancel') {
          await new Promise((resolve) =>
            request.signal.addEventListener('abort', resolve, { once: true }),
          );
          return true;
        }
        return scenario === 'allow';
      },
    );
    try {
      await adapter.connect({ executable: '/fake/claude', configDirectory: t.dir });
      const { threadRef } = await adapter.submitPrompt(undefined, scenario, {
        permissionMode: 'dangerFullAccess',
        approvalPolicy: 'never',
        networkAccess: true,
        onThreadReady: t.bind,
        sessionId: 'chat',
        cwd: t.dir,
      });
      const args = t.invocations[0].args;
      for (const [key, value] of [
        ['--permission-prompts', 'host'],
        ['--permission-prompt-tool', 'stdio'],
        ['--input-format', 'stream-json'],
      ])
        assert.equal(args[args.indexOf(key) + 1], value);
      if (scenario === 'stop') {
        await ready;
        await adapter.cancel(threadRef);
        assert.ok(signal?.aborted);
      }
      const received = await events(adapter, threadRef);
      if (scenario === 'duplicate' || scenario === 'stop') {
        assert.equal(received.at(-1)?.type, 'error');
        return;
      }
      assert.equal(received.at(-1)?.type, 'done');
      if (scenario === 'cancel') {
        assert.deepEqual(received[0], { type: 'delta', text: 'cancelled' });
        return;
      }
      const input = { file_path: 'decision.md', content: scenario };
      assert.deepEqual(observed, { tool: 'Write', input, threadId: threadRef });
      const first = received[0];
      assert.ok(first.type === 'delta');
      assert.deepEqual(JSON.parse(first.text), {
        type: 'control_response',
        response: {
          subtype: 'success',
          request_id: 'req',
          response:
            scenario === 'allow'
              ? { behavior: 'allow', updatedInput: input }
              : { behavior: 'deny', message: 'Tool use was not approved in Orpheus.' },
        },
      });
    } finally {
      await adapter.shutdown();
      await t.cleanup();
    }
  });
}
