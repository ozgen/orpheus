import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileStorage } from '../../../src/storage/storage.ts';
import { AccountStore } from '../../../src/accounts/accounts.ts';
import { AgentStore } from '../../../src/agents/agents.ts';
import { SessionStore } from '../../../src/sessions/sessions.ts';
import { Orchestration } from '../../../src/orchestration/orchestration.ts';
import { createFakeCodexAdapter } from './fakes/fakeCodexAdapter.ts';

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-test-'));
  const storage = new FileStorage(dir);
  const accounts = new AccountStore(storage);
  const agents = new AgentStore(storage, accounts);
  const sessions = new SessionStore(storage);
  await accounts.create({ id: 'acc-1', provider: 'codex', label: 'Primary', credentialHandle: {} });
  await agents.create({ id: 'agent-1', alias: 'cox', accountId: 'acc-1', provider: 'codex' });
  await sessions.create('session-1');
  await sessions.setWorkspacePath('session-1', dir);
  return { dir, agents, sessions };
}

test("compact calls adapter.requestCompaction with the agent's own threadRef", async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const adapter = createFakeCodexAdapter();
    let calledWith: string | undefined;
    adapter.requestCompaction = async (threadRef: string) => {
      calledWith = threadRef;
    };
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );
    for await (const _e of orchestration.handlePrompt('session-1', 'cox', 'hi', dir)) {
      /* drain */
    }
    const threadRef = await sessions.getThreadRef('session-1', 'agent-1');
    await orchestration.compact('session-1', 'cox');
    assert.equal(calledWith, threadRef);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('compact refuses when the agent has no provider thread yet, without calling the adapter', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const adapter = createFakeCodexAdapter();
    let called = false;
    adapter.requestCompaction = async () => {
      called = true;
    };
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );
    await assert.rejects(orchestration.compact('session-1', 'cox'), /No active thread to compact/);
    assert.equal(called, false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('compact refuses while the agent has an active task, without calling the adapter', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const adapter = createFakeCodexAdapter();
    let requestCompactionCalled = false;
    adapter.requestCompaction = async () => {
      requestCompactionCalled = true;
    };
    // Signal once the turn is actually registered as active (runTurn sets `this.active`
    // synchronously before ever calling submitPrompt) instead of guessing with a timer —
    // real filesystem I/O in agents.resolve()/appendHistory makes a fixed-delay wait racy
    // under load.
    let started!: () => void;
    const turnStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    const baseSubmit = adapter.submitPrompt;
    adapter.submitPrompt = async (threadRef, prompt, options) => {
      started();
      return baseSubmit(threadRef, prompt, options);
    };
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    adapter.streamResponse = async function* () {
      await gate;
      yield { type: 'done' };
    };
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );
    const running = (async () => {
      for await (const _e of orchestration.handlePrompt('session-1', 'cox', 'hi', dir)) {
        /* drain */
      }
    })();
    await turnStarted;
    await assert.rejects(orchestration.compact('session-1', 'cox'), /active task/);
    assert.equal(requestCompactionCalled, false);
    release();
    await running;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a turn cannot start for an agent while its context is being compacted', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const adapter = createFakeCodexAdapter();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    adapter.requestCompaction = async () => {
      await gate;
    };
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );
    for await (const _e of orchestration.handlePrompt('session-1', 'cox', 'hi', dir)) {
      /* drain */
    }
    const compacting = orchestration.compact('session-1', 'cox');
    await assert.rejects(
      (async () => {
        for await (const _e of orchestration.handlePrompt('session-1', 'cox', 'again', dir)) {
          /* drain */
        }
      })(),
      /being compacted/,
    );
    release();
    await compacting;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('two concurrent compact() calls for the same agent: the second is rejected', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const adapter = createFakeCodexAdapter();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    adapter.requestCompaction = async () => {
      await gate;
    };
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );
    for await (const _e of orchestration.handlePrompt('session-1', 'cox', 'hi', dir)) {
      /* drain */
    }
    const first = orchestration.compact('session-1', 'cox');
    await assert.rejects(orchestration.compact('session-1', 'cox'), /already being compacted/);
    release();
    await first;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("compacting one agent never touches another agent's thread or task state", async () => {
  const { dir, agents, sessions } = await setup();
  try {
    await agents.create({ id: 'agent-2', alias: 'rev', accountId: 'acc-1', provider: 'codex' });
    const adapter = createFakeCodexAdapter();
    let calledFor: string | undefined;
    adapter.requestCompaction = async (threadRef: string) => {
      calledFor = threadRef;
    };
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );
    for await (const _e of orchestration.handlePrompt('session-1', 'cox', 'hi', dir)) {
      /* drain */
    }
    for await (const _e of orchestration.handlePrompt('session-1', 'rev', 'hi', dir)) {
      /* drain */
    }
    const coxThread = await sessions.getThreadRef('session-1', 'agent-1');
    const revThreadBefore = await sessions.getThreadRef('session-1', 'agent-2');
    await orchestration.compact('session-1', 'cox');
    assert.equal(calledFor, coxThread);
    const revThreadAfter = await sessions.getThreadRef('session-1', 'agent-2');
    assert.equal(revThreadAfter, revThreadBefore);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('compact never touches session history or the task list', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const adapter = createFakeCodexAdapter();
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );
    for await (const _e of orchestration.handlePrompt('session-1', 'cox', 'hi', dir)) {
      /* drain */
    }
    const before = await sessions.get('session-1');
    await orchestration.compact('session-1', 'cox');
    const after = await sessions.get('session-1');
    assert.deepEqual(after?.history, before?.history);
    assert.deepEqual(after?.tasks, before?.tasks);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
