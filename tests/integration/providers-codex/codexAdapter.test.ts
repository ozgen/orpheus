import { SteeringRejectedError } from '../../../src/providers/provider.contract.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

for (const failed of [false, true]) {
  test(`provider error notifications preserve the ${failed ? 'failed' : 'recovered'} turn status`, async () => {
    const adapter = await createConnectedAdapter();
    try {
      const { threadRef } = await adapter.submitPrompt(
        undefined,
        failed ? 'terminal-error' : 'retry-error',
      );
      const events = [];
      for await (const event of adapter.streamResponse(threadRef)) events.push(event);
      assert.deepEqual(
        events,
        failed
          ? [{ type: 'error', message: 'Fixture provider error', stopped: true }]
          : [{ type: 'delta', text: 'Recovered' }, { type: 'done' }],
      );
    } finally {
      await adapter.shutdown();
    }
  });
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

test('requestCompaction accepts the real empty-ack response shape and logs the contextCompaction item', async () => {
  const logs: string[] = [];
  const adapter = new CodexAdapter(
    () => ({ command: process.execPath, args: ['--experimental-strip-types', fixturePath] }),
    undefined,
    undefined,
    (message) => logs.push(message),
  );
  try {
    await adapter.connect({ accessToken: 'fake-access-token' });
    const { threadRef } = await adapter.submitPrompt(undefined, 'hi');
    await adapter.requestCompaction(threadRef);
    assert.ok(
      logs.some((line) => line.includes('[compact]') && line.includes(threadRef)),
      `expected a contextCompaction observation log, got: ${JSON.stringify(logs)}`,
    );
  } finally {
    adapter.dispose();
  }
});

test('readQuota preserves both provider-reported rate-limit windows', async () => {
  const adapter = await createConnectedAdapter();
  try {
    const quota = await adapter.readQuota();
    assert.equal(quota?.buckets[0].primary?.usedPercent, 12);
    assert.equal(quota?.buckets[0].primary?.remainingPercent, 88);
    assert.equal(quota?.buckets[0].primary?.resetsAt, 1700000000);
    assert.equal(quota?.buckets[0].secondary?.usedPercent, 3);
    assert.ok(quota?.raw);
  } finally {
    adapter.dispose();
  }
});

test('readQuota returns undefined (not a thrown error) when the server reports no primary window, and logs a diagnostic', async () => {
  const logs: string[] = [];
  const adapter = new CodexAdapter(
    () => ({
      command: process.execPath,
      args: ['--experimental-strip-types', fixturePath],
    }),
    undefined,
    undefined,
    (message) => logs.push(message),
  );
  await adapter.connect({ accessToken: 'fake-access-token-no-primary' });
  try {
    const quota = await adapter.readQuota();
    assert.equal(quota, undefined);
    assert.ok(
      logs.some((line) => line.includes('[quota]') && line.includes('usage bucket')),
      `expected a quota diagnostic log, got: ${JSON.stringify(logs)}`,
    );
  } finally {
    adapter.dispose();
  }
});

test('resolvePermissionRequest rejects unknown approval IDs', async () => {
  const adapter = await createConnectedAdapter();
  try {
    await assert.rejects(
      () => adapter.resolvePermissionRequest('req-1', 'approve'),
      /Unknown or completed/,
    );
  } finally {
    adapter.dispose();
  }
});

test('an unrecognized server request method is logged with its method name before being rejected, not silently', async () => {
  const logs: string[] = [];
  const adapter = new CodexAdapter(
    () => ({ command: process.execPath, args: ['--experimental-strip-types', fixturePath] }),
    async () => true,
    undefined,
    (message) => logs.push(message),
  );
  try {
    await adapter.connect({ accessToken: 'fake-access-token' });
    const { threadRef } = await adapter.submitPrompt(
      undefined,
      'approval:some/unrecognized/method',
    );
    for await (const _event of adapter.streamResponse(threadRef)) {
      /* drain */
    }
    assert.ok(
      logs.some(
        (line) =>
          line.includes('[approval]') &&
          line.includes('rejecting unrecognized server request method') &&
          line.includes('some/unrecognized/method'),
      ),
      `expected an approval diagnostic log naming the method, got: ${JSON.stringify(logs)}`,
    );
  } finally {
    adapter.dispose();
  }
});

for (const selection of ['accept', 'decline', 'cancel', 'acceptForSession']) {
  test(`MCP approval preserves its string request ID and responds to ${selection} with the elicitation envelope`, async () => {
    const logs: string[] = [];
    let approvalRequested = false;
    const adapter = new CodexAdapter(
      () => ({ command: process.execPath, args: ['--experimental-strip-types', fixturePath] }),
      async (request) => {
        approvalRequested = true;
        assert.equal(request.method, 'mcpServer/elicitation/request');
        assert.deepEqual(
          request.options?.map((option) => option.id),
          ['accept', 'decline', 'cancel'],
        );
        assert.match(request.options?.[0].detail ?? '', /Review the diff/);
        return selection;
      },
      undefined,
      (message) => logs.push(message),
    );
    try {
      await adapter.connect({ accessToken: 'test' });
      const { threadRef } = await adapter.submitPrompt(undefined, 'mcp-elicitation:form');
      let text = '';
      for await (const event of adapter.streamResponse(threadRef))
        if (event.type === 'delta') text += event.text;
      const action = selection === 'acceptForSession' ? 'decline' : selection;
      assert.deepEqual(JSON.parse(text), {
        action,
        content: action === 'accept' ? {} : null,
        _meta: null,
      });
      assert.equal(approvalRequested, true);
      assert.ok(logs.includes('[approval] MCP tool approval requested'));
      assert.ok(!logs.some((line) => /Review the diff|unrecognized/.test(line)));
    } finally {
      adapter.dispose();
    }
  });
}

test('unsupported MCP elicitations are declined without invoking the approval callback', async () => {
  const adapter = new CodexAdapter(
    () => ({ command: process.execPath, args: ['--experimental-strip-types', fixturePath] }),
    async () => assert.fail('Unsupported elicitation must not request approval'),
  );
  try {
    await adapter.connect({ accessToken: 'test' });
    const { threadRef } = await adapter.submitPrompt(undefined, 'mcp-elicitation:url');
    let text = '';
    for await (const event of adapter.streamResponse(threadRef))
      if (event.type === 'delta') text += event.text;
    assert.deepEqual(JSON.parse(text), { action: 'decline', content: null, _meta: null });
  } finally {
    adapter.dispose();
  }
});

test("Guardian's MCP-tool-call auto-review decision is logged (sanitized: no arguments/secrets), never silently dropped", async () => {
  const logs: string[] = [];
  const adapter = new CodexAdapter(
    () => ({ command: process.execPath, args: ['--experimental-strip-types', fixturePath] }),
    undefined,
    undefined,
    (message) => logs.push(message),
  );
  try {
    await adapter.connect({ accessToken: 'fake-access-token' });
    const { threadRef } = await adapter.submitPrompt(undefined, 'guardian-mcp-denied');
    for await (const _event of adapter.streamResponse(threadRef)) {
      /* drain */
    }
    assert.ok(
      logs.some(
        (line) =>
          line.includes('[guardian]') &&
          line.includes('auto-review started') &&
          line.includes('server=orpheus') &&
          line.includes('tool=list_teammates'),
      ),
      `expected a guardian start log, got: ${JSON.stringify(logs)}`,
    );
    assert.ok(
      logs.some(
        (line) =>
          line.includes('[guardian]') &&
          line.includes('auto-review completed') &&
          line.includes('status=denied') &&
          line.includes('riskLevel=high'),
      ),
      `expected a guardian completion log with the denial reason, got: ${JSON.stringify(logs)}`,
    );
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

test('thread/tokenUsage/updated reports the active (last) context size, never the cumulative total', async () => {
  const adapter = await createConnectedAdapter();
  try {
    const updates: Array<[string, { totalTokens: number; modelContextWindow: number | null }]> = [];
    adapter.onContextUsageUpdated((threadId, usage) => updates.push([threadId, usage]));
    const { threadRef } = await adapter.submitPrompt(undefined, 'tokenUsage');
    for await (const _event of adapter.streamResponse(threadRef)) {
      /* drain */
    }
    assert.equal(updates.length, 1);
    const [threadId, usage] = updates[0];
    assert.equal(threadId, threadRef);
    assert.equal(usage.totalTokens, 1234); // last, not the 50000 cumulative total
    assert.equal(usage.modelContextWindow, 8000);
  } finally {
    adapter.dispose();
  }
});

test('context usage is captured for a notification outside any active stream (e.g. after requestCompaction)', async () => {
  const adapter = await createConnectedAdapter();
  try {
    const { threadRef } = await adapter.submitPrompt(undefined, 'hi');
    for await (const _event of adapter.streamResponse(threadRef)) {
      /* drain the first turn so no stream is active */
    }
    const updates: Array<{ totalTokens: number }> = [];
    adapter.onContextUsageUpdated((_threadId, usage) => updates.push(usage));
    await adapter.requestCompaction(threadRef);
    assert.equal(updates.length, 1);
    assert.equal(updates[0].totalTokens, 100); // lower than before compaction, not clamped
  } finally {
    adapter.dispose();
  }
});

test('context usage updates are isolated per thread', async () => {
  const adapter = await createConnectedAdapter();
  try {
    const updates: string[] = [];
    adapter.onContextUsageUpdated((threadId) => updates.push(threadId));
    const a = await adapter.submitPrompt(undefined, 'tokenUsage');
    for await (const _event of adapter.streamResponse(a.threadRef)) {
      /* drain */
    }
    const b = await adapter.submitPrompt(undefined, 'hi');
    for await (const _event of adapter.streamResponse(b.threadRef)) {
      /* drain: no tokenUsage notification for this thread */
    }
    assert.deepEqual(updates, [a.threadRef]);
  } finally {
    adapter.dispose();
  }
});

for (const accepted of [true, false]) {
  test(`server command approval preserves numeric ID and responds ${accepted ? 'accept' : 'decline'}`, async () => {
    const adapter = new CodexAdapter(
      () => ({ command: process.execPath, args: ['--experimental-strip-types', fixturePath] }),
      async () => accepted,
    );
    try {
      await adapter.connect({ accessToken: 'test' });
      const { threadRef } = await adapter.submitPrompt(
        undefined,
        'approval:item/commandExecution/requestApproval',
      );
      const events = [];
      for await (const event of adapter.streamResponse(threadRef)) events.push(event);
      assert.deepEqual(events, [
        { type: 'delta', text: JSON.stringify({ decision: accepted ? 'accept' : 'decline' }) },
        { type: 'done' },
      ]);
    } finally {
      adapter.dispose();
    }
  });
}

test('denied permission profiles return the protocol-defined empty turn-scoped grant', async () => {
  const adapter = new CodexAdapter(
    () => ({ command: process.execPath, args: ['--experimental-strip-types', fixturePath] }),
    async (request) => {
      assert.ok(request.options?.some((option) => option.id === 'grant-turn'));
      assert.ok(request.options?.some((option) => option.id === 'grant-session'));
      return false;
    },
  );
  try {
    await adapter.connect({ accessToken: 'test' });
    const { threadRef } = await adapter.submitPrompt(
      undefined,
      'approval:item/permissions/requestApproval',
    );
    const events = [];
    for await (const event of adapter.streamResponse(threadRef)) events.push(event);
    assert.deepEqual(events[0], {
      type: 'delta',
      text: JSON.stringify({ permissions: {}, scope: 'turn' }),
    });
  } finally {
    adapter.dispose();
  }
});

test('the pinned real binary initializes with isolated SIWC configuration (no inference)', async () => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const home = await mkdtemp(join(tmpdir(), 'orpheus-handshake-'));
  const adapter = new CodexAdapter();
  try {
    await adapter.connect({ accessToken: 'invalid-test-token-no-inference', codexHome: home });
    assert.equal(adapter.isConnected, true);
    const account = (await adapter.readAccount()) as { account: unknown };
    assert.equal(account.account, null);
    await assert.rejects(
      () => adapter.readQuota(),
      /-32600: codex account authentication required to read rate limits/,
    );
  } finally {
    await adapter.shutdown();
    await rm(home, { recursive: true, force: true });
  }
});

test('agent configuration and explicit native security settings reach the wire', async () => {
  const adapter = await createConnectedAdapter();
  try {
    const { threadRef } = await adapter.submitPrompt(undefined, 'inspect', {
      model: 'fake-model',
      reasoningEffort: 'medium',
      instructions: 'Review changes',
      cwd: '/workspace',
    });
    let output = '';
    for await (const event of adapter.streamResponse(threadRef))
      if (event.type === 'delta') output += event.text;
    const sent = JSON.parse(output);
    assert.equal(sent.thread.model, 'fake-model');
    assert.equal(sent.thread.developerInstructions, 'Review changes');
    assert.equal(sent.thread.cwd, '/workspace');
    assert.equal(sent.thread.sandbox, 'read-only');
    assert.equal(sent.thread.approvalPolicy, 'on-request');
    assert.equal(sent.thread.approvalsReviewer, 'user');
    assert.equal(sent.thread.modelProvider, 'openai_chatgpt_plan');
    assert.equal(sent.turn.effort, 'medium');
    assert.deepEqual(sent.turn.sandboxPolicy, { type: 'readOnly', networkAccess: false });
    assert.deepEqual(sent.turn.input, [{ type: 'text', text: 'inspect', text_elements: [] }]);
  } finally {
    adapter.dispose();
  }
});

test('listModels reports supportsFastSpeed only for a catalog tier matching both the real id and name', async () => {
  const adapter = await createConnectedAdapter();
  try {
    const models = await adapter.listModels();
    const byId = Object.fromEntries(models.map((m) => [m.id, m]));
    assert.equal(byId['fake-model'].supportsFastSpeed, true);
    assert.equal(byId['fake-model-no-fast'].supportsFastSpeed, undefined);
    assert.equal(byId['fake-model-fast-default'].supportsFastSpeed, true);
    assert.equal(byId['fake-model-bad-tier-id'].supportsFastSpeed, undefined);
    assert.equal(byId['fake-model-bad-tier-name'].supportsFastSpeed, undefined);
  } finally {
    adapter.dispose();
  }
});

test('a model whose catalog default is Fast still sends an explicit "default" serviceTier for Standard (defaultServiceTier never means Standard)', async () => {
  const adapter = await createConnectedAdapter();
  try {
    const { sent } = await inspectSentConfig(adapter, undefined, {
      model: 'fake-model-fast-default',
    });
    assert.equal(sent.thread.serviceTier, 'default');
    assert.equal(sent.turn.serviceTier, 'default');
  } finally {
    adapter.dispose();
  }
});

test('speed: "fast" resolves to the real catalog tier id, never a hardcoded "fast" literal', async () => {
  const adapter = await createConnectedAdapter();
  try {
    const { sent } = await inspectSentConfig(adapter, undefined, {
      model: 'fake-model',
      speed: 'fast',
    });
    assert.equal(sent.thread.serviceTier, 'priority');
    assert.equal(sent.turn.serviceTier, 'priority');
  } finally {
    adapter.dispose();
  }
});

for (const model of ['fake-model-no-fast', 'fake-model-bad-tier-id', 'fake-model-bad-tier-name']) {
  test(`requesting speed: "fast" against ${model} is rejected, never silently downgraded to Standard`, async () => {
    const adapter = await createConnectedAdapter();
    try {
      await assert.rejects(
        () => adapter.submitPrompt(undefined, 'inspect', { model, speed: 'fast' }),
        /Fast speed is not supported by the selected model/,
      );
    } finally {
      adapter.dispose();
    }
  });
}

test('switching from Fast to Standard on the same thread explicitly resets the service tier on the next turn', async () => {
  const adapter = await createConnectedAdapter();
  try {
    const first = await inspectSentConfig(adapter, undefined, {
      model: 'fake-model',
      speed: 'fast',
    });
    assert.equal(first.sent.turn.serviceTier, 'priority');
    const second = await inspectSentConfig(adapter, first.threadRef, {
      model: 'fake-model',
      speed: 'standard',
    });
    assert.equal(second.sent.turn.serviceTier, 'default');
  } finally {
    adapter.dispose();
  }
});

test('switching from Fast to a model without a Fast tier explicitly sends the default service tier, never carrying the prior Fast selection forward', async () => {
  const adapter = await createConnectedAdapter();
  try {
    const first = await inspectSentConfig(adapter, undefined, {
      model: 'fake-model',
      speed: 'fast',
    });
    assert.equal(first.sent.turn.serviceTier, 'priority');
    // The thread is already loaded, so only turn/start fires again (thread/start
    // or thread/resume is not resent) — the turn-level reset is what matters here.
    const second = await inspectSentConfig(adapter, first.threadRef, {
      model: 'fake-model-no-fast',
    });
    assert.equal(second.sent.turn.serviceTier, 'default');
  } finally {
    adapter.dispose();
  }
});

test('switching from Fast to Standard across thread/resume explicitly resets the service tier', async () => {
  const home = await mkdtemp(join(tmpdir(), 'orpheus-speed-resume-'));
  const make = () =>
    new CodexAdapter(() => ({
      command: process.execPath,
      args: ['--experimental-strip-types', fixturePath],
    }));
  let adapter = make();
  try {
    await adapter.connect({ authenticationMethod: 'native', codexHome: home });
    const started = await inspectSentConfig(adapter, undefined, {
      model: 'fake-model',
      speed: 'fast',
    });
    assert.equal(started.sent.thread.serviceTier, 'priority');

    await adapter.shutdown();
    adapter = make();
    await adapter.connect({ authenticationMethod: 'native', codexHome: home });
    const resumed = await inspectSentConfig(adapter, started.threadRef, {
      model: 'fake-model',
      speed: 'standard',
    });
    assert.equal(resumed.sent.thread.serviceTier, 'default');
  } finally {
    await adapter.shutdown();
    await rm(home, { recursive: true, force: true });
  }
});

async function inspectSentConfig(
  adapter: CodexAdapter,
  threadRef: string | undefined,
  options: Parameters<CodexAdapter['submitPrompt']>[2],
): Promise<{
  threadRef: string;
  sent: { thread: Record<string, unknown>; turn: Record<string, unknown> };
}> {
  const result = await adapter.submitPrompt(threadRef, 'inspect', options);
  let output = '';
  for await (const event of adapter.streamResponse(result.threadRef))
    if (event.type === 'delta') output += event.text;
  return { threadRef: result.threadRef, sent: JSON.parse(output) };
}

test('a configured workspaceWrite permission mode sends the real verified sandbox/approval shapes', async () => {
  const adapter = await createConnectedAdapter();
  try {
    const { sent } = await inspectSentConfig(adapter, undefined, {
      permissionMode: 'workspaceWrite',
      approvalPolicy: 'never',
      networkAccess: true,
      cwd: '/workspace',
    });
    assert.equal(sent.thread.sandbox, 'workspace-write');
    assert.equal(sent.thread.approvalPolicy, 'never');
    assert.equal(sent.turn.approvalPolicy, 'never');
    assert.deepEqual(sent.turn.sandboxPolicy, {
      type: 'workspaceWrite',
      writableRoots: ['/workspace'],
      networkAccess: true,
      excludeTmpdirEnvVar: false,
      excludeSlashTmp: false,
    });
  } finally {
    adapter.dispose();
  }
});

test('networkAccess is independent of permissionMode — workspaceWrite never implies network on its own', async () => {
  const adapter = await createConnectedAdapter();
  try {
    const { sent } = await inspectSentConfig(adapter, undefined, {
      permissionMode: 'workspaceWrite',
      cwd: '/workspace',
    });
    assert.deepEqual(sent.turn.sandboxPolicy, {
      type: 'workspaceWrite',
      writableRoots: ['/workspace'],
      networkAccess: false,
      excludeTmpdirEnvVar: false,
      excludeSlashTmp: false,
    });
  } finally {
    adapter.dispose();
  }
});

test("a second turn on an already-loaded thread sends the agent's CURRENT config, never a stale one from the first turn", async () => {
  const adapter = await createConnectedAdapter();
  try {
    const first = await inspectSentConfig(adapter, undefined, { permissionMode: 'workspaceWrite' });
    const second = await inspectSentConfig(adapter, first.threadRef, {
      permissionMode: 'readOnly',
    });
    assert.deepEqual(second.sent.turn.sandboxPolicy, { type: 'readOnly', networkAccess: false });
  } finally {
    adapter.dispose();
  }
});

test('turn/start sends cwd, and a changed cwd on an existing thread is sent on the next turn — never silently reused', async () => {
  const adapter = await createConnectedAdapter();
  try {
    const first = await inspectSentConfig(adapter, undefined, { cwd: '/repo-a' });
    assert.equal(first.sent.turn.cwd, '/repo-a');
    const second = await inspectSentConfig(adapter, first.threadRef, { cwd: '/repo-b' });
    assert.equal(second.sent.turn.cwd, '/repo-b');
  } finally {
    adapter.dispose();
  }
});

test('additionalContext (dynamic agent awareness) is sent only when the team roster actually changed since the last turn on that thread', async () => {
  const adapter = await createConnectedAdapter();
  try {
    const first = await inspectSentConfig(adapter, undefined, {
      teammatesContext: 'Teammates: @reviewer',
    });
    assert.deepEqual(first.sent.turn.additionalContext, {
      'orpheus-team-roster': { value: 'Teammates: @reviewer', kind: 'application' },
    });

    const second = await inspectSentConfig(adapter, first.threadRef, {
      teammatesContext: 'Teammates: @reviewer',
    });
    assert.equal(second.sent.turn.additionalContext, undefined);

    const third = await inspectSentConfig(adapter, first.threadRef, {
      teammatesContext: 'Teammates: @reviewer, @qa',
    });
    assert.deepEqual(third.sent.turn.additionalContext, {
      'orpheus-team-roster': { value: 'Teammates: @reviewer, @qa', kind: 'application' },
    });
  } finally {
    adapter.dispose();
  }
});

test('dynamicTools is only advertised on thread/start when a tool handler is actually configured', async () => {
  const withoutHandler = await createConnectedAdapter();
  try {
    const { sent } = await inspectSentConfig(withoutHandler, undefined, {});
    assert.equal(sent.thread.dynamicTools, undefined);
  } finally {
    withoutHandler.dispose();
  }
});

test('a registered dynamic tool call invokes onToolCall and relays its result back to the server', async () => {
  const calls: unknown[] = [];
  const adapter = new CodexAdapter(
    () => ({ command: process.execPath, args: ['--experimental-strip-types', fixturePath] }),
    undefined,
    async (call) => {
      calls.push(call);
      return { success: true, text: 'Delegated response text' };
    },
  );
  try {
    await adapter.connect({ accessToken: 'test' });
    const { threadRef } = await adapter.submitPrompt(undefined, 'toolcall:delegate_to_agent');
    const events = [];
    for await (const event of adapter.streamResponse(threadRef)) events.push(event);
    assert.deepEqual(events[0], {
      type: 'delta',
      text: JSON.stringify({
        contentItems: [{ type: 'inputText', text: 'Delegated response text' }],
        success: true,
      }),
    });
    assert.equal(calls.length, 1);
    const { signal, ...called } = calls[0] as Record<string, unknown>;
    assert.ok(signal instanceof AbortSignal);
    assert.deepEqual(called, {
      tool: 'delegate_to_agent',
      namespace: null,
      arguments: { alias: 'reviewer', task: 'Check this' },
      threadId: threadRef,
    });
  } finally {
    adapter.dispose();
  }
});

test('a tool call without any onToolCall handler fails closed, never silently succeeds', async () => {
  const adapter = await createConnectedAdapter();
  try {
    const { threadRef } = await adapter.submitPrompt(undefined, 'toolcall:delegate_to_agent');
    const events = [];
    for await (const event of adapter.streamResponse(threadRef)) events.push(event);
    const parsed = JSON.parse((events[0] as { text: string }).text) as {
      success: boolean;
      contentItems: { text: string }[];
    };
    assert.equal(parsed.success, false);
    assert.match(parsed.contentItems[0].text, /No tool handler/);
  } finally {
    adapter.dispose();
  }
});

test('unsupported experimental capability preserves ordinary chat and reports collaboration unavailable', async () => {
  const adapter = new CodexAdapter(
    () => ({
      command: process.execPath,
      args: ['--experimental-strip-types', fixturePath, '--reject-experimental'],
    }),
    undefined,
    async () => ({ success: true, text: 'unused' }),
  );
  try {
    await adapter.connect({ accessToken: 'test' });
    const { sent } = await inspectSentConfig(adapter, undefined, { teammatesContext: 'Roster' });
    assert.equal(sent.thread.dynamicTools, undefined);
    assert.equal(sent.turn.additionalContext, undefined);
    assert.match(adapter.collaborationWarning ?? '', /unavailable/);
  } finally {
    adapter.dispose();
  }
});

test('a dynamic tool can submit an independent turn on the same client without blocking dispatch', async () => {
  const adapter = new CodexAdapter(
    () => ({ command: process.execPath, args: ['--experimental-strip-types', fixturePath] }),
    undefined,
    async () => {
      const child = await adapter.submitPrompt(undefined, 'child');
      let text = '';
      for await (const event of adapter.streamResponse(child.threadRef))
        if (event.type === 'delta') text += event.text;
      return { success: true, text };
    },
  );
  try {
    await adapter.connect({ accessToken: 'test' });
    const parent = await adapter.submitPrompt(undefined, 'toolcall:delegate_to_agent');
    const events = [];
    for await (const event of adapter.streamResponse(parent.threadRef)) events.push(event);
    const result = JSON.parse((events[0] as { text: string }).text);
    assert.equal(result.contentItems[0].text, 'Hello from fake app-server');
    assert.equal(result.success, true);
  } finally {
    adapter.dispose();
  }
});

test('workspace-free turns use a native restricted profile and forbid approval escalation', async () => {
  const adapter = await createConnectedAdapter();
  try {
    const { sent } = await inspectSentConfig(adapter, undefined, {
      cwd: '/managed/conversation',
      workspaceFree: true,
      permissionMode: 'workspaceWrite',
      networkAccess: true,
    });
    assert.equal(sent.thread.sandbox, undefined);
    assert.equal(sent.thread.permissions, 'orpheus-conversation');
    assert.equal(sent.turn.permissions, 'orpheus-conversation');
    assert.equal(sent.turn.sandboxPolicy, undefined);
    assert.equal(sent.turn.approvalPolicy, 'never');
    assert.deepEqual(
      (sent.thread.config as Record<string, unknown>)['permissions.orpheus-conversation'],
      {
        filesystem: { ':minimal': 'read', '/managed/conversation': 'read' },
        network: { enabled: false },
      },
    );
  } finally {
    adapter.dispose();
  }
});

test('configured inactivity timeout terminates a stalled stream without a task execution deadline', async () => {
  const adapter = await createConnectedAdapter();
  adapter.inactivityTimeoutMs = 20;
  try {
    const result = await adapter.submitPrompt(undefined, 'stall');
    const events = [];
    for await (const event of adapter.streamResponse(result.threadRef)) events.push(event);
    assert.equal(events[0].type, 'error');
    assert.match((events[0] as { message: string }).message, /inactivity timeout/);
  } finally {
    adapter.dispose();
  }
});

test('native message IDs and command lifecycle/output survive the stream without ending it early', async () => {
  const adapter = await createConnectedAdapter();
  try {
    const { applyResponseEvent, responseText } =
      await import('../../../src/sessions/responseParts.ts');
    const { threadRef } = await adapter.submitPrompt(undefined, 'presentation');
    let parts: import('../../../src/providers/provider.contract.ts').ResponsePart[] = [];
    for await (const event of adapter.streamResponse(threadRef))
      parts = applyResponseEvent(parts, event);
    assert.equal(responseText(parts), 'First paragraph.\n\nSecond paragraph.');
    assert.deepEqual(
      parts.map((part) => part.id),
      ['message-1', 'command-1', 'change-1', 'message-2'],
    );
    const fileChange = parts[2];
    assert.equal(fileChange.type, 'activity');
    if (fileChange.type === 'activity') {
      assert.equal(fileChange.status, 'completed');
      assert.deepEqual(fileChange.changes, [
        {
          path: '/repo/app.ts',
          kind: 'update',
          diff: '@@ -1 +1 @@\n-old\n+new\n',
          additions: 1,
          deletions: 1,
        },
      ]);
    }
    const activity = parts[1];
    assert.equal(activity.type, 'activity');
    if (activity.type === 'activity') {
      assert.equal(activity.status, 'completed');
      assert.equal(activity.output, 'Tests passed');
      assert.equal(activity.durationMs, 400);
    }
  } finally {
    adapter.dispose();
  }
});

for (const selection of ['acceptForSession', 'cancel', 'grant-session-reviewed']) {
  test(`native approval selection ${selection} preserves the correct response envelope`, async () => {
    const adapter = new CodexAdapter(
      () => ({ command: process.execPath, args: ['--experimental-strip-types', fixturePath] }),
      async () => selection,
    );
    try {
      await adapter.connect({ accessToken: 'test' });
      const permission = selection.startsWith('grant-');
      const { threadRef } = await adapter.submitPrompt(
        undefined,
        permission
          ? 'approval:item/permissions/requestApproval'
          : 'approval:item/commandExecution/requestApproval',
      );
      let text = '';
      for await (const event of adapter.streamResponse(threadRef))
        if (event.type === 'delta') text += event.text;
      assert.deepEqual(
        JSON.parse(text),
        permission
          ? {
              permissions: { network: { enabled: true } },
              scope: 'session',
              strictAutoReview: true,
            }
          : { decision: selection },
      );
    } finally {
      adapter.dispose();
    }
  });
}

test('full access uses the pinned native schema while preserving the explicit approval policy', async () => {
  const adapter = await createConnectedAdapter();
  try {
    const { sent } = await inspectSentConfig(adapter, undefined, {
      cwd: '/repo',
      permissionMode: 'dangerFullAccess',
      approvalPolicy: 'on-request',
    });
    assert.equal(sent.thread.sandbox, 'danger-full-access');
    assert.deepEqual(sent.turn.sandboxPolicy, { type: 'dangerFullAccess' });
    assert.equal(sent.turn.approvalPolicy, 'on-request');
    const { sent: restricted } = await inspectSentConfig(adapter, undefined, {
      cwd: '/managed',
      permissionMode: 'dangerFullAccess',
      workspaceFree: true,
    });
    assert.equal(restricted.turn.permissions, 'orpheus-conversation');
    assert.equal(restricted.turn.approvalPolicy, 'never');
    assert.equal(restricted.turn.sandboxPolicy, undefined);
  } finally {
    adapter.dispose();
  }
});

test('quota reads are coalesced without any model turn or duplicate RPC', async () => {
  const adapter = await createConnectedAdapter();
  try {
    const values = await Promise.all(Array.from({ length: 10 }, () => adapter.readQuota()));
    assert.ok(
      values.every((value) => (value?.raw as { quotaReadCount: number }).quotaReadCount === 1),
    );
    assert.equal(
      ((await adapter.readQuota())?.raw as { quotaReadCount: number }).quotaReadCount,
      2,
    );
  } finally {
    adapter.dispose();
  }
});

test('quota notifications update subscribers and a newer window wins over an in-flight read', async () => {
  const adapter = new CodexAdapter(() => ({
    command: process.execPath,
    args: ['--experimental-strip-types', fixturePath],
  }));
  await adapter.connect({ accessToken: 'fake-access-token-quota-updates' });
  const updates: number[] = [];
  const stop = adapter.onQuotaUpdated((info) => {
    if (info) updates.push(info.buckets[0].primary!.usedPercent);
  });
  try {
    const info = await adapter.readQuota();
    assert.deepEqual(updates, [42]);
    assert.equal(info?.buckets[0].primary?.usedPercent, 42);
    assert.equal(info?.buckets[0].secondary?.usedPercent, 3);
    stop();
    await adapter.readQuota();
    assert.deepEqual(updates, [42]);
  } finally {
    adapter.dispose();
  }
});

test('native login handles early completion, persists across restart and uses native provider profiles', async () => {
  const home = await mkdtemp(join(tmpdir(), 'orpheus-native-adapter-'));
  const make = () =>
    new CodexAdapter(() => ({
      command: process.execPath,
      args: ['--experimental-strip-types', fixturePath, '--login-before-response'],
    }));
  let adapter = make();
  try {
    await adapter.connect({ authenticationMethod: 'native', codexHome: home });
    const opened: string[] = [];
    const identity = await adapter.signInNative((url) => {
      opened.push(url);
    });
    assert.deepEqual(identity, { userId: 'native-user', accountId: 'workspace-native-user' });
    assert.deepEqual(opened, ['https://auth.openai.com/test-native-login']);
    const first = await inspectSentConfig(adapter, undefined, {
      cwd: '/workspace',
      permissionMode: 'workspaceWrite',
    });
    // Native omits modelProvider so the binary uses its own logged-in provider,
    // rather than an unregistered, unverified override (T078 investigation).
    assert.equal(first.sent.thread.modelProvider, undefined);
    assert.equal(
      (first.sent.thread.config as Record<string, unknown>).default_permissions,
      'orpheus-account-write-offline',
    );
    assert.equal(first.sent.thread.sandbox, undefined);
    assert.equal(first.sent.turn.sandboxPolicy, undefined);
    assert.equal(first.sent.turn.permissions, 'orpheus-account-write-offline');
    const profiles = first.sent.thread.config as Record<
      string,
      { filesystem: Record<string, string>; extends: string }
    >;
    assert.equal(profiles['permissions.orpheus-account-write-offline'].filesystem[home], 'deny');
    assert.equal(profiles['permissions.orpheus-account-write-offline'].extends, ':workspace');
    const changed = await inspectSentConfig(adapter, first.threadRef, {
      cwd: '/workspace',
      permissionMode: 'readOnly',
      networkAccess: true,
    });
    assert.equal(changed.sent.turn.permissions, 'orpheus-account-read-network');
    const original = JSON.parse(await readFile(join(home, 'auth.json'), 'utf8'));
    assert.deepEqual(await adapter.readNativeIdentity(true), identity);
    assert.equal(
      JSON.parse(await readFile(join(home, 'auth.json'), 'utf8')).revision,
      original.revision + 1,
    );
    await adapter.shutdown();
    adapter = make();
    await adapter.connect({ authenticationMethod: 'native', codexHome: home });
    assert.deepEqual(await adapter.readNativeIdentity(), identity);
    await adapter.signOutNative();
    await assert.rejects(() => adapter.readNativeIdentity(), /sign-in is required/);
  } finally {
    await adapter.shutdown();
    await rm(home, { recursive: true, force: true });
  }
});

test('native omits modelProvider at thread/start, thread/resume and turn/start; SIWC keeps its explicit provider at every boundary (T078 fix)', async () => {
  const home = await mkdtemp(join(tmpdir(), 'orpheus-native-provider-'));
  const make = () =>
    new CodexAdapter(() => ({
      command: process.execPath,
      args: ['--experimental-strip-types', fixturePath],
    }));
  let native = make();
  try {
    await native.connect({ authenticationMethod: 'native', codexHome: home });
    const started = await inspectSentConfig(native, undefined, { cwd: '/workspace' });
    assert.equal(started.sent.thread.modelProvider, undefined);
    assert.equal('modelProvider' in started.sent.turn, false);

    // A fresh adapter instance against the same thread forces thread/resume.
    await native.shutdown();
    native = make();
    await native.connect({ authenticationMethod: 'native', codexHome: home });
    const resumed = await inspectSentConfig(native, started.threadRef, { cwd: '/workspace' });
    assert.equal(resumed.sent.thread.modelProvider, undefined);
    assert.equal(
      (resumed.sent.thread.config as Record<string, unknown>).default_permissions,
      'orpheus-account-read-offline',
    );
  } finally {
    await native.shutdown();
    await rm(home, { recursive: true, force: true });
  }

  const siwc = await createConnectedAdapter();
  try {
    const started = await inspectSentConfig(siwc, undefined, { cwd: '/workspace' });
    assert.equal(started.sent.thread.modelProvider, 'openai_chatgpt_plan');
  } finally {
    siwc.dispose();
  }
});

test('native login cancellation rejects without accepting the staged identity', async () => {
  const home = await mkdtemp(join(tmpdir(), 'orpheus-native-cancel-'));
  const adapter = new CodexAdapter(() => ({
    command: process.execPath,
    args: ['--experimental-strip-types', fixturePath, '--native-login-waits'],
  }));
  const abort = new AbortController();
  try {
    await adapter.connect({ authenticationMethod: 'native', codexHome: home });
    await assert.rejects(
      () => adapter.signInNative(() => abort.abort(), abort.signal),
      /cancelled/,
    );
  } finally {
    await adapter.shutdown();
    await rm(home, { recursive: true, force: true });
  }
});

test('unrestricted execution needs explicit credential-exposure confirmation', async () => {
  const home = await mkdtemp(join(tmpdir(), 'orpheus-native-full-access-'));
  let allowed = false;
  let confirmations = 0;
  const adapter = new CodexAdapter(
    () => ({ command: process.execPath, args: ['--experimental-strip-types', fixturePath] }),
    undefined,
    undefined,
    undefined,
    undefined,
    async () => {
      confirmations++;
      return allowed;
    },
  );
  try {
    await adapter.connect({ authenticationMethod: 'native', codexHome: home });
    await assert.rejects(
      () => adapter.submitPrompt(undefined, 'inspect', { permissionMode: 'dangerFullAccess' }),
      /not authorized/,
    );
    allowed = true;
    const sent = await inspectSentConfig(adapter, undefined, {
      permissionMode: 'dangerFullAccess',
    });
    assert.deepEqual(sent.sent.turn.sandboxPolicy, { type: 'dangerFullAccess' });
    assert.equal(confirmations, 2);
  } finally {
    await adapter.shutdown();
    await rm(home, { recursive: true, force: true });
  }
});

test('native steering accepts only the captured active turn and rejects late acknowledgement', async () => {
  const adapter = await createConnectedAdapter();
  try {
    const { threadRef } = await adapter.submitPrompt(undefined, 'stall');
    const turnId = adapter.activeTurnId(threadRef)!;
    assert.ok(turnId);
    await assert.rejects(() => adapter.steer(threadRef, 'wrong', 'stale-id'), /changed/);
    assert.deepEqual(await adapter.steer(threadRef, 'new instruction', turnId), { accepted: true });
    await assert.rejects(() => adapter.steer(threadRef, 'reject', turnId), SteeringRejectedError);
    const late = adapter.steer(threadRef, 'delayed', turnId);
    await adapter.cancel(threadRef);
    await assert.rejects(() => late, /finished turn/);
  } finally {
    adapter.dispose();
  }
});

test('steering diagnostics capture correlated RPC request/response and redact instruction text', async () => {
  const logs: string[] = [];
  const adapter = new CodexAdapter(
    () => ({ command: process.execPath, args: ['--experimental-strip-types', fixturePath] }),
    undefined,
    undefined,
    (line) => logs.push(line),
  );
  await adapter.connect({ accessToken: 'fake-access-token' });
  try {
    const { threadRef } = await adapter.submitPrompt(undefined, 'stall');
    const turn = adapter.activeTurnId(threadRef)!;
    await adapter.steer(threadRef, 'PRIVATE_CORRECTION', turn);
    await assert.rejects(() => adapter.steer(threadRef, 'reject', turn), SteeringRejectedError);
    const trace = logs
      .filter((line) => line.startsWith('[steer-rpc]'))
      .map((line) => JSON.parse(line.slice('[steer-rpc] '.length)));
    assert.equal(trace.length, 4);
    assert.equal(trace[0].params.threadId, threadRef);
    assert.equal(trace[0].params.expectedTurnId, turn);
    assert.equal(trace[0].params.input[0].text, '[redacted]');
    assert.equal(trace[1].id, trace[0].id);
    assert.equal(trace[1].result.turnId, turn);
    assert.equal(trace[3].id, trace[2].id);
    assert.equal(trace[3].error.code, -32600);
    assert.ok(!logs.join('\n').includes('PRIVATE_CORRECTION'));
  } finally {
    adapter.dispose();
  }
});

test('multi-repo native profiles enforce mixed access and a tighter subsequent turn', async () => {
  const adapter = await createConnectedAdapter();
  const { mkdir, realpath } = await import('node:fs/promises');
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'orpheus-multi-')));
  try {
    const cwd = join(dir, 'a');
    const second = join(dir, 'b');
    const excluded = join(dir, 'private');
    for (const root of [cwd, second, excluded])
      await mkdir(join(root, '.git'), { recursive: true });
    const repositories = [
      { path: cwd, mode: 'readOnly' as const },
      { path: second, mode: 'workspaceWrite' as const },
    ];
    const first = await inspectSentConfig(adapter, undefined, {
      cwd,
      repositories,
      excludedRepositoryPaths: [excluded],
      permissionMode: 'workspaceWrite',
    });
    const config = first.sent.thread.config as Record<
      string,
      { filesystem: Record<string, string> }
    >;
    const fs = config['permissions.orpheus-repos-write-offline'].filesystem;
    assert.equal(fs[cwd], 'read');
    assert.equal(fs[second], 'write');
    assert.equal(fs[join(second, '.git')], 'read');
    if (process.platform === 'win32') {
      assert.equal(fs[':root'], 'read');
      assert.equal(fs[excluded], 'deny');
      assert.equal(config['windows.sandbox'], 'elevated');
    } else assert.equal(fs[':minimal'], 'read');
    assert.equal(first.sent.turn.permissions, 'orpheus-repos-write-offline');
    assert.equal(first.sent.turn.approvalPolicy, 'never');
    const next = await inspectSentConfig(adapter, first.threadRef, {
      cwd,
      repositories,
      excludedRepositoryPaths: [excluded],
      permissionMode: 'readOnly',
    });
    assert.equal(next.sent.turn.permissions, 'orpheus-repos-read-offline');
    await assert.rejects(
      inspectSentConfig(adapter, first.threadRef, {
        cwd,
        repositories: repositories.slice(0, 1),
      }),
      /changed/,
    );
  } finally {
    adapter.dispose();
    await rm(dir, { recursive: true, force: true });
  }
});

for (const stale of [false, true])
  test('interactive Codex question binds to its turn, stale=' + stale, async () => {
    const adapter = await createConnectedAdapter();
    try {
      let calls = 0;
      const { threadRef } = await adapter.submitPrompt(
        undefined,
        stale ? 'question:stale' : 'question:active',
        {
          answerQuestions: async (questions, signal, blocking) => {
            calls++;
            assert.equal(signal.aborted, false);
            assert.equal(blocking, true);
            assert.equal(questions[0].id, 'color');
            return { color: { answers: ['Blue'] } };
          },
        },
      );
      let text = '';
      for await (const e of adapter.streamResponse(threadRef))
        if (e.type === 'delta') text += e.text;
      assert.equal(calls, stale ? 0 : 1);
      if (!stale) assert.deepEqual(JSON.parse(text), { answers: { color: { answers: ['Blue'] } } });
    } finally {
      adapter.dispose();
    }
  });

for (const expired of [true, false])
  test('question closes on ' + (expired ? 'provider expiry' : 'user cancellation'), async () => {
    const adapter = await createConnectedAdapter();
    try {
      let notify!: () => void;
      const opened = new Promise<void>((ok) => {
        notify = ok;
      });
      let closed = false;
      const { threadRef } = await adapter.submitPrompt(
        undefined,
        expired ? 'question:expired' : 'question:active',
        {
          answerQuestions: async (_, signal) => {
            notify();
            return new Promise((_, reject) =>
              signal.addEventListener(
                'abort',
                () => {
                  closed = true;
                  reject(signal.reason);
                },
                { once: true },
              ),
            );
          },
        },
      );
      await opened;
      if (!expired) await adapter.cancel(threadRef);
      for await (const event of adapter.streamResponse(threadRef)) assert.equal(event.type, 'done');
      assert.equal(closed, true);
    } finally {
      adapter.dispose();
    }
  });

test('interactive plan mode resets on the next ordinary turn', async () => {
  const adapter = await createConnectedAdapter();
  try {
    const answerQuestions = async () => ({});
    const first = await inspectSentConfig(adapter, undefined, {
      planQuestions: true,
      answerQuestions,
    });
    const next = await inspectSentConfig(adapter, first.threadRef, { answerQuestions });
    assert.equal((first.sent.turn.collaborationMode as { mode: string }).mode, 'plan');
    assert.equal((next.sent.turn.collaborationMode as { mode: string }).mode, 'default');
  } finally {
    adapter.dispose();
  }
});

test('structured Codex failure codes take precedence over error message wording', async () => {
  const adapter = await createConnectedAdapter();
  try {
    for (const [code, reason] of [
      ['usageLimitExceeded', 'quota'],
      ['rateLimitExceeded', 'quota'],
      ['serverOverloaded', 'outage'],
      ['sandboxError', undefined],
      ['unauthorized', undefined],
    ]) {
      const { threadRef } = await adapter.submitPrompt(undefined, 'limit-fixture:' + code);
      const events = [];
      for await (const e of adapter.streamResponse(threadRef)) events.push(e);
      assert.equal(events.length, 1);
      const failed = events[0];
      assert.ok(failed.type === 'error' && failed.stopped);
      assert.equal(failed.failureReason, reason);
    }
  } finally {
    adapter.dispose();
  }
});
