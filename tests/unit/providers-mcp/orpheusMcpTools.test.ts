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
import { createFakeCodexAdapter } from '../orchestration/fakes/fakeCodexAdapter.ts';
import {
  handleOrpheusMcpToolCall,
  ORPHEUS_MCP_TOOLS,
  type McpToolDeps,
  type McpToolCallResult,
} from '../../../src/providers/mcp/orpheusMcpTools.ts';

test('list_teammates is annotated read-only/non-destructive/idempotent, matching what it actually does', () => {
  const tool = ORPHEUS_MCP_TOOLS.find((t) => t.name === 'list_teammates');
  assert.deepEqual(tool?.annotations, {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  });
});

test('delegate_task is never marked read-only, and asserts no hint it cannot guarantee for every call', () => {
  const tool = ORPHEUS_MCP_TOOLS.find((t) => t.name === 'delegate_task');
  assert.equal(tool?.annotations.readOnlyHint, false);
  // Other side-effect hints depend on the receiving agent's permissions.
  assert.equal('destructiveHint' in (tool?.annotations ?? {}), false);
  assert.equal('openWorldHint' in (tool?.annotations ?? {}), false);
});

function textOf(result: McpToolCallResult): string {
  const block = result.content[0];
  assert.equal(block.type, 'text');
  return (block as { type: 'text'; text: string }).text;
}

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-test-'));
  const storage = new FileStorage(dir);
  const accounts = new AccountStore(storage);
  const agents = new AgentStore(storage, accounts);
  const sessions = new SessionStore(storage);
  await accounts.create({ id: 'acc-1', provider: 'codex', label: 'Primary', credentialHandle: {} });
  await agents.create({ id: 'agent-1', alias: 'coder', accountId: 'acc-1', provider: 'codex' });
  await agents.create({
    id: 'agent-2',
    alias: 'reviewer',
    accountId: 'acc-1',
    provider: 'codex',
    delegationAuthorization: 'allow',
  });
  await sessions.create('session-1');
  await sessions.setThreadRef('session-1', 'agent-1', 'thread-caller');
  await sessions.setThreadRef('session-1', 'agent-2', 'thread-receiver');
  const adapter = createFakeCodexAdapter();
  const orchestration = new Orchestration(
    agents,
    sessions,
    () => adapter,
    async (excludingAgentId) =>
      (await agents.list())
        .filter((a) => a.id !== excludingAgentId)
        .map((a) => ({ alias: a.alias, displayName: a.displayName, role: a.role })),
    async () => true,
  );
  let refreshCalls = 0;
  const deps: McpToolDeps = {
    agents,
    sessions,
    orchestration,
    listAvailableTeammates: async (excludingAgentId) =>
      (await agents.list())
        .filter((a) => a.id !== excludingAgentId)
        .map((a) => ({ alias: a.alias, displayName: a.displayName, role: a.role })),
    refresh: async () => {
      refreshCalls += 1;
    },
  };
  return { dir, agents, accounts, sessions, adapter, deps, getRefreshCalls: () => refreshCalls };
}

test('list_teammates returns the other configured agents, excluding the caller', async () => {
  const { dir, deps } = await setup();
  try {
    const result = await handleOrpheusMcpToolCall(
      deps,
      'acc-1',
      'thread-caller',
      'list_teammates',
      {},
    );
    assert.equal(result.isError, undefined);
    const teammates = JSON.parse(textOf(result));
    assert.equal(teammates.length, 1);
    assert.equal(teammates[0].alias, 'reviewer');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a missing threadId is rejected, never silently treated as "no caller"', async () => {
  const { dir, deps } = await setup();
  try {
    const result = await handleOrpheusMcpToolCall(deps, 'acc-1', undefined, 'list_teammates', {});
    assert.equal(result.isError, true);
    assert.match(textOf(result), /did not carry a thread identity/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('an unknown threadId is rejected', async () => {
  const { dir, deps } = await setup();
  try {
    const result = await handleOrpheusMcpToolCall(
      deps,
      'acc-1',
      'no-such-thread',
      'list_teammates',
      {},
    );
    assert.equal(result.isError, true);
    assert.match(textOf(result), /Could not identify/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a threadId belonging to a different account is rejected — never trusts cross-account reuse', async () => {
  const { dir, agents, accounts, sessions, deps } = await setup();
  try {
    await accounts.create({ id: 'acc-2', provider: 'codex', label: 'Other', credentialHandle: {} });
    await agents.create({
      id: 'agent-9',
      alias: 'outsider',
      accountId: 'acc-2',
      provider: 'codex',
    });
    await sessions.setThreadRef('session-1', 'agent-9', 'thread-outsider');
    const result = await handleOrpheusMcpToolCall(
      deps,
      'acc-1',
      'thread-outsider',
      'list_teammates',
      {},
    );
    assert.equal(result.isError, true);
    assert.match(textOf(result), /Could not identify/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// Invoke mid-stream because MCP delegation requires an active caller task.
test('delegate_task streams progress through the UI refresh and returns the complete response', async () => {
  const { dir, adapter, deps } = await setup();
  try {
    const snapshots: { status: string; partialResult: string }[] = [];
    deps.refresh = async () => {
      const task = (await deps.sessions.get('session-1'))?.tasks?.find(
        (entry) => entry.delegatedBy,
      );
      if (task) snapshots.push({ status: task.status, partialResult: task.partialResult });
    };
    let outcome: Awaited<ReturnType<typeof handleOrpheusMcpToolCall>> | undefined;
    let coderThreadRef: string | undefined;
    const baseSubmit = adapter.submitPrompt;
    adapter.submitPrompt = async (ref, prompt, options) => {
      const result = await baseSubmit(ref, prompt, options);
      if (!coderThreadRef) coderThreadRef = result.threadRef;
      return result;
    };
    // Only the outer turn simulates the MCP call, to prevent recursive delegation.
    adapter.streamResponse = async function* (threadRef) {
      if (threadRef === coderThreadRef) {
        outcome = await handleOrpheusMcpToolCall(deps, 'acc-1', 'thread-caller', 'delegate_task', {
          alias: 'reviewer',
          task: 'review this',
        });
      }
      yield { type: 'delta', text: 'ok' };
      yield { type: 'done' };
    };
    for await (const _event of deps.orchestration.handlePrompt('session-1', 'coder', 'go')) {
    }
    assert.ok(outcome);
    assert.equal(outcome!.isError, undefined);
    assert.ok(textOf(outcome!).length > 0);
    assert.ok(snapshots.some((task) => task.status === 'running' && task.partialResult === 'ok'));
    assert.deepEqual(snapshots.at(-1), { status: 'completed', partialResult: 'ok' });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('delegate_task requires both alias and task', async () => {
  const { dir, adapter, deps } = await setup();
  try {
    let outcome: Awaited<ReturnType<typeof handleOrpheusMcpToolCall>> | undefined;
    adapter.streamResponse = async function* () {
      outcome = await handleOrpheusMcpToolCall(deps, 'acc-1', 'thread-caller', 'delegate_task', {
        alias: 'reviewer',
      });
      yield { type: 'done' };
    };
    for await (const _event of deps.orchestration.handlePrompt('session-1', 'coder', 'go')) {
    }
    assert.equal(outcome!.isError, true);
    assert.match(textOf(outcome!), /requires an "alias" and a "task"/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('delegate_task is rejected when the calling task is no longer active', async () => {
  const { dir, deps } = await setup();
  try {
    const result = await handleOrpheusMcpToolCall(deps, 'acc-1', 'thread-caller', 'delegate_task', {
      alias: 'reviewer',
      task: 'review this',
    });
    assert.equal(result.isError, true);
    assert.match(textOf(result), /no longer active/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('cancelling the calling agent aborts a delegate_task call started through the MCP path, exactly as it does for any other delegation', async () => {
  const { dir, adapter, deps } = await setup();
  try {
    let coderThreadRef: string | undefined;
    const baseSubmit = adapter.submitPrompt;
    adapter.submitPrompt = async (ref, prompt, options) => {
      const result = await baseSubmit(ref, prompt, options);
      if (!coderThreadRef) coderThreadRef = result.threadRef;
      return result;
    };
    let childStarted!: () => void;
    const ready = new Promise<void>((resolve) => {
      childStarted = resolve;
    });
    adapter.streamResponse = async function* (threadRef) {
      if (threadRef === coderThreadRef) {
        const outcome = await handleOrpheusMcpToolCall(
          deps,
          'acc-1',
          'thread-caller',
          'delegate_task',
          { alias: 'reviewer', task: 'review this' },
        );
        assert.equal(outcome.isError, true);
        yield { type: 'delta', text: 'ok' };
        return;
      }
      yield { type: 'delta', text: 'Child partial' };
      childStarted();
      await new Promise(() => {
        /* intentionally never settles — only cancellation ends this */
      });
    };
    const running = (async () => {
      for await (const _event of deps.orchestration.handlePrompt('session-1', 'coder', 'go')) {
        /* drain */
      }
    })();
    await ready;
    await deps.orchestration.cancel('session-1', 'coder');
    await assert.rejects(running, /cancelled/);
    // Delegated-task persistence finishes after cancellation; wait before removing its directory.
    await new Promise((resolve) => setTimeout(resolve, 50));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('delegate_task across accounts requires delegation consent, exactly as the dynamic-tool path does — denial surfaces as the existing error, not a silent bypass', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-test-'));
  try {
    const storage = new FileStorage(dir);
    const accounts = new AccountStore(storage);
    const agents = new AgentStore(storage, accounts);
    const sessions = new SessionStore(storage);
    await accounts.create({
      id: 'acc-1',
      provider: 'codex',
      label: 'Primary',
      credentialHandle: {},
    });
    await accounts.create({
      id: 'acc-2',
      provider: 'codex',
      label: 'Secondary',
      credentialHandle: {},
    });
    await agents.create({ id: 'agent-1', alias: 'coder', accountId: 'acc-1', provider: 'codex' });
    await agents.create({
      id: 'agent-2',
      alias: 'reviewer',
      accountId: 'acc-2',
      provider: 'codex',
      delegationAuthorization: 'allow',
    });
    await sessions.create('session-1');
    await sessions.setThreadRef('session-1', 'agent-1', 'thread-caller');
    await sessions.setThreadRef('session-1', 'agent-2', 'thread-receiver');
    const adapter = createFakeCodexAdapter();
    const approvalCalls: { from: string; to: string }[] = [];
    const listAvailableTeammates = async (excludingAgentId: string) =>
      (await agents.list())
        .filter((a) => a.id !== excludingAgentId)
        .map((a) => ({ alias: a.alias, displayName: a.displayName, role: a.role }));
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      listAvailableTeammates,
      async (fromAgent, toAgent) => {
        approvalCalls.push({ from: fromAgent.alias, to: toAgent.alias });
        return false;
      },
    );
    const deps: McpToolDeps = {
      agents,
      sessions,
      orchestration,
      listAvailableTeammates,
      refresh: async () => {},
    };
    let outcome: Awaited<ReturnType<typeof handleOrpheusMcpToolCall>> | undefined;
    adapter.streamResponse = async function* () {
      outcome = await handleOrpheusMcpToolCall(deps, 'acc-1', 'thread-caller', 'delegate_task', {
        alias: 'reviewer',
        task: 'review this',
      });
      yield { type: 'done' };
    };
    for await (const _event of orchestration.handlePrompt('session-1', 'coder', 'go')) {
      // drain
    }
    assert.equal(approvalCalls.length, 1);
    assert.deepEqual(approvalCalls[0], { from: 'coder', to: 'reviewer' });
    assert.equal(outcome!.isError, true);
    assert.match(textOf(outcome!), /was denied/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('an unknown tool name is rejected', async () => {
  const { dir, deps } = await setup();
  try {
    const result = await handleOrpheusMcpToolCall(
      deps,
      'acc-1',
      'thread-caller',
      'nonexistent',
      {},
    );
    assert.equal(result.isError, true);
    assert.match(textOf(result), /Unknown tool/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('propose_plan is read/write (never readOnly) and get_plan is read-only', () => {
  const propose = ORPHEUS_MCP_TOOLS.find((t) => t.name === 'propose_plan');
  const get = ORPHEUS_MCP_TOOLS.find((t) => t.name === 'get_plan');
  assert.equal(propose?.annotations.readOnlyHint, false);
  assert.equal(get?.annotations.readOnlyHint, true);
});

test('propose_plan never claims the calling agent must delegate_task each approved task by hand', () => {
  const propose = ORPHEUS_MCP_TOOLS.find((t) => t.name === 'propose_plan');
  assert.doesNotMatch(propose?.description ?? '', /each task is still delegated individually/);
  assert.match(propose?.description ?? '', /delegates each task automatically/);
});

test('propose_plan persists a plan scoped to the caller session and returns its id', async () => {
  const { dir, deps } = await setup();
  try {
    const result = await handleOrpheusMcpToolCall(deps, 'acc-1', 'thread-caller', 'propose_plan', {
      objective: 'Ship the feature',
      tasks: [
        {
          id: 't1',
          description: 'Implement',
          acceptanceCriteria: 'Tests pass',
          suggestedAssigneeAlias: 'reviewer',
        },
      ],
    });
    assert.equal(result.isError, undefined);
    const parsed = JSON.parse(textOf(result));
    assert.equal(parsed.status, 'pending');
    assert.equal(parsed.taskCount, 1);
    assert.match(parsed.note, /does not start execution or grant delegation authorization/);
    const stored = await deps.sessions.getPlan('session-1', parsed.planId);
    assert.equal(stored?.objective, 'Ship the feature');
    assert.equal(stored?.tasks[0].suggestedAssigneeAgentId, 'agent-2');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('propose_plan rejects malformed task input without creating a plan', async () => {
  const { dir, deps, sessions } = await setup();
  try {
    const result = await handleOrpheusMcpToolCall(deps, 'acc-1', 'thread-caller', 'propose_plan', {
      objective: 'Ship it',
      tasks: [{ id: 't1', description: 'Implement' /* missing acceptanceCriteria */ }],
    });
    assert.equal(result.isError, true);
    assert.equal(((await sessions.get('session-1'))?.plans ?? []).length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('get_plan returns the current status and is scoped to the calling session only', async () => {
  const { dir, deps, sessions } = await setup();
  try {
    await sessions.create('other-session');
    await sessions.setThreadRef('other-session', 'agent-9', 'thread-other');
    await sessions.proposePlan('other-session', {
      id: 'foreign-plan',
      objective: 'Not yours',
      proposedByAgentId: 'agent-9',
      status: 'pending',
      tasks: [{ id: 't1', description: 'x', acceptanceCriteria: 'y' }],
      createdAt: new Date().toISOString(),
      revision: 1,
    });

    const proposeResult = await handleOrpheusMcpToolCall(
      deps,
      'acc-1',
      'thread-caller',
      'propose_plan',
      { objective: 'Ship it', tasks: [{ id: 't1', description: 'a', acceptanceCriteria: 'b' }] },
    );
    const { planId } = JSON.parse(textOf(proposeResult));

    const ownPlan = await handleOrpheusMcpToolCall(deps, 'acc-1', 'thread-caller', 'get_plan', {
      planId,
    });
    assert.equal(ownPlan.isError, undefined);
    assert.equal(JSON.parse(textOf(ownPlan)).status, 'pending');

    const foreign = await handleOrpheusMcpToolCall(deps, 'acc-1', 'thread-caller', 'get_plan', {
      planId: 'foreign-plan',
    });
    assert.equal(foreign.isError, true);
    assert.match(textOf(foreign), /not found/i);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('get_plan reports a cancelled plan correctly, including the cancellation note and reason', async () => {
  const { dir, deps, sessions } = await setup();
  try {
    const proposeResult = await handleOrpheusMcpToolCall(
      deps,
      'acc-1',
      'thread-caller',
      'propose_plan',
      { objective: 'Ship it', tasks: [{ id: 't1', description: 'a', acceptanceCriteria: 'b' }] },
    );
    const { planId } = JSON.parse(textOf(proposeResult));
    await sessions.decidePlan('session-1', planId, 1, 'approved');
    await sessions.cancelPlan('session-1', planId, 2, 'Objective changed');

    const result = await handleOrpheusMcpToolCall(deps, 'acc-1', 'thread-caller', 'get_plan', {
      planId,
    });
    assert.equal(result.isError, undefined);
    const parsed = JSON.parse(textOf(result));
    assert.equal(parsed.status, 'cancelled');
    assert.equal(parsed.cancellationReason, 'Objective changed');
    assert.ok(parsed.cancelledAt);
    assert.match(parsed.note, /can no longer be approved or executed/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('get_plan reports execution progress to the proposing agent', async () => {
  const { dir, deps, sessions } = await setup();
  try {
    const proposeResult = await handleOrpheusMcpToolCall(
      deps,
      'acc-1',
      'thread-caller',
      'propose_plan',
      {
        objective: 'Ship it',
        tasks: [{ id: 't1', description: 'a', acceptanceCriteria: 'b' }],
      },
    );
    const { planId } = JSON.parse(textOf(proposeResult));
    await sessions.decidePlan('session-1', planId, 1, 'approved');
    await sessions.startPlanExecution('session-1', planId);
    await sessions.recordPlanTaskDispatch('session-1', planId, 't1', 'session-task-1');

    const result = await handleOrpheusMcpToolCall(deps, 'acc-1', 'thread-caller', 'get_plan', {
      planId,
    });
    const parsed = JSON.parse(textOf(result));
    assert.equal(parsed.execution.status, 'running');
    assert.equal(parsed.execution.taskRuns.t1.status, 'dispatching');
    assert.equal(parsed.execution.currentTaskId, 't1');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a five-agent roster lists only receivers compatible with the inherited ceiling, without granting execution', async () => {
  const t = await setup();
  try {
    const testAgent = (await t.agents.get('agent-2'))!;
    await t.agents.update({ ...testAgent, alias: 'test', delegationAuthorization: undefined });
    for (const [alias, provider] of [
      ['rev', 'copilot'],
      ['cla', 'claude'],
      ['gem', 'antigravity'],
    ] as const) {
      await t.accounts.create({ id: alias, provider, label: alias, credentialHandle: {} });
      await t.agents.create({ id: alias, alias, provider, accountId: alias });
    }
    await t.sessions.setWorkspacePath('session-1', t.dir);
    const { CopilotAdapter } = await import('../../../src/providers/copilot/copilotAdapter.ts');
    const { ClaudeAdapter } = await import('../../../src/providers/claude/claudeAdapter.ts');
    let connections = 0;
    const orchestration = new Orchestration(
      t.agents,
      t.sessions,
      () => {
        connections++;
        throw new Error('Discovery must not connect a provider');
      },
      t.deps.listAvailableTeammates,
      async () => false,
      {
        delegationCeilingSupported: (agent, ceiling) =>
          agent.provider === 'codex' ||
          (agent.provider === 'copilot' && CopilotAdapter.supportsDelegationCeiling(ceiling)) ||
          (agent.provider === 'claude' && ClaudeAdapter.supportsDelegationCeiling(ceiling)),
      },
      undefined,
      () => false,
    );
    const visible = await handleOrpheusMcpToolCall(
      { ...t.deps, orchestration },
      'acc-1',
      'thread-caller',
      'list_teammates',
      {},
    );
    assert.deepEqual(JSON.parse(textOf(visible)), [{ alias: 'test' }]);
    for (const alias of ['rev', 'cla', 'gem'])
      assert.match(
        ((await orchestration.previewDelegation('session-1', 'coder', alias)) as { error: string })
          .error,
        /cannot enforce the inherited permission ceiling/,
      );
    const preview = await orchestration.previewDelegation('session-1', 'coder', 'test');
    assert.ok(!('error' in preview));
    assert.equal(preview.decision, 'ask', 'discovery must not silently authorize a handoff');
    assert.equal(
      preview.providerConnected,
      false,
      'disconnected is a hint, not a discovery denial',
    );
    assert.deepEqual(preview.permissionCeiling, {
      permissionMode: 'readOnly',
      approvalPolicy: 'on-request',
      networkAccess: false,
    });
    assert.equal(connections, 0);
    assert.equal((await t.sessions.get('session-1'))?.tasks?.length ?? 0, 0);
  } finally {
    await rm(t.dir, { recursive: true, force: true });
  }
});
