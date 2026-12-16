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
import { CopilotAdapter } from '../../../src/providers/copilot/copilotAdapter.ts';
import { handleOrpheusMcpToolCall } from '../../../src/providers/mcp/orpheusMcpTools.ts';
import { createFakeCodexAdapter } from '../orchestration/fakes/fakeCodexAdapter.ts';

for (const direction of ['codex', 'copilot'] as const)
  test(`${direction} origin delegates across providers with consent and independent persisted threads`, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'orpheus-cross-'));
    const storage = new FileStorage(dir),
      accounts = new AccountStore(storage),
      agents = new AgentStore(storage, accounts),
      sessions = new SessionStore(storage);
    try {
      for (const provider of ['codex', 'copilot'] as const) {
        await accounts.create({ id: provider, provider, label: provider, credentialHandle: {} });
        await agents.create({
          id: provider,
          alias: provider,
          provider,
          accountId: provider,
          delegationAuthorization: 'allow',
          approvalPolicy: 'never',
        });
      }
      await sessions.create('s');
      await sessions.setWorkspacePath('s', dir);
      for (const id of ['codex', 'copilot'])
        await sessions.setAgentPermissions('s', id, { permissionMode: 'dangerFullAccess' });
      const adapters = { codex: createFakeCodexAdapter(), copilot: createFakeCodexAdapter() };
      adapters.copilot.canEnforceDelegation = CopilotAdapter.supportsDelegationCeiling;
      let consent = 0;
      let revokeOnApproval = false;
      const orchestration = new Orchestration(
        agents,
        sessions,
        (id) => adapters[id as keyof typeof adapters],
        async (exclude) =>
          (await agents.list()).filter((a) => a.id !== exclude).map((a) => ({ alias: a.alias })),
        async () => {
          consent++;
          if (revokeOnApproval)
            await agents.update({
              ...(await agents.get(receiver))!,
              delegationAuthorization: 'deny',
            });
          return true;
        },
        {
          delegationCeilingSupported: (a, p) =>
            a.provider === 'codex' || CopilotAdapter.supportsDelegationCeiling(p),
        },
      );
      const origin = orchestration.handlePrompt('s', direction, 'parent', dir);
      await origin.next();
      const thread = (await sessions.getThreadRef('s', direction))!;
      const receiver = direction === 'codex' ? 'copilot' : 'codex';
      const deps = {
        agents,
        sessions,
        orchestration,
        listAvailableTeammates: async () => [{ alias: receiver }],
        refresh: async () => {},
      };
      const discovery = await handleOrpheusMcpToolCall(
        deps,
        direction,
        thread,
        'list_teammates',
        {},
      );
      assert.equal(discovery.isError, undefined);
      const result = await handleOrpheusMcpToolCall(deps, direction, thread, 'delegate_task', {
        alias: receiver,
        task: 'review',
      });
      assert.equal(result.isError, undefined);
      assert.equal(consent, 1);
      const child = (await sessions.get('s'))!.tasks!.find((t) => t.delegatedBy === direction)!;
      assert.equal(child.agentId, receiver);
      assert.ok(child.parentTaskId);
      assert.equal(child.status, 'completed');
      assert.equal(adapters[receiver].calls.length, 1);
      // Provider thread strings may coincide: account and agent identity disambiguate them.
      assert.equal((await sessions.get('s'))!.providerThreadRefs[direction], thread);
      adapters[receiver].streamResponse = async function* () {
        yield { type: 'delta', text: 'partial' };
        await new Promise(() => {});
      };
      const pending = handleOrpheusMcpToolCall(deps, direction, thread, 'delegate_task', {
        alias: receiver,
        task: 'cancelled child',
      });
      for (let i = 0; i < 200 && adapters[receiver].calls.length < 2; i++)
        await new Promise((resolve) => setTimeout(resolve, 5));
      assert.equal(adapters[receiver].calls.length, 2);
      await orchestration.cancel('s', direction);
      assert.equal((await pending).isError, true);
      assert.equal(
        (await sessions.get('s'))!.tasks!.filter((t) => t.delegatedBy === direction).at(-1)?.status,
        'cancelled',
      );
      await origin.return(undefined);
      if (receiver === 'codex') {
        revokeOnApproval = true;
        await assert.rejects(async () => {
          for await (const event of orchestration.delegate('s', direction, receiver, 'revoked'))
            void event;
        }, /authorization changed/);
        assert.equal(adapters[receiver].calls.length, 2);
      }
      if (receiver === 'copilot') {
        await sessions.setAgentPermissions('s', direction, { permissionMode: 'readOnly' });
        const denied = await handleOrpheusMcpToolCall(
          deps,
          direction,
          thread,
          'list_teammates',
          {},
        );
        assert.deepEqual(JSON.parse((denied.content[0] as { text: string }).text), []);
        await assert.rejects(async () => {
          for await (const event of orchestration.delegate('s', direction, receiver, 'blocked'))
            void event;
        }, /cannot enforce/);
        assert.equal(adapters[receiver].calls.length, 2);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

test('Copilot cannot accept sandbox, offline or stronger approval ceilings', () => {
  const full = { permissionMode: 'dangerFullAccess', networkAccess: true, approvalPolicy: 'never' };
  assert.equal(CopilotAdapter.supportsDelegationCeiling(full), true);
  for (const permissions of [
    { ...full, permissionMode: 'readOnly' },
    { ...full, permissionMode: 'workspaceWrite' },
    { ...full, networkAccess: false },
    { ...full, approvalPolicy: 'on-request' },
    { ...full, approvalPolicy: 'untrusted' },
  ])
    assert.equal(CopilotAdapter.supportsDelegationCeiling(permissions), false);
});

test('Copilot create/resume uses bound MCP configuration and denies unrelated permissions', async () => {
  let callback: (event: unknown) => void = () => {};
  const calls: Record<string, unknown>[] = [];
  let sessionId = '';
  let stops = 0;
  let ready = false;
  const session = {
    get sessionId() {
      return sessionId;
    },
    on: (fn: typeof callback) => {
      callback = fn;
      return () => {};
    },
    send: async () => {
      callback({ type: 'session.idle', data: {} });
    },
    abort: async () => {},
  };
  const adapter = new CopilotAdapter(undefined, undefined, async (id) => {
    assert.ok(id);
    return {
      servers: { orpheus: { command: 'bridge', args: [id] } },
      isReady: () => ready,
      stop: async () => {
        stops++;
      },
    };
  });
  const client = {
    createSession: async (config: Record<string, unknown>) => {
      calls.push(config);
      sessionId = config.sessionId as string;
      return session;
    },
    resumeSession: async (id: string, config: Record<string, unknown>) => {
      assert.equal(id, sessionId);
      calls.push(config);
      return session;
    },
    stop: async () => {},
  };
  Object.assign(adapter, { client });
  const first = await adapter.submitPrompt(undefined, 'one', { instructions: 'agent identity' });
  for await (const event of adapter.streamResponse(first.threadRef))
    assert.equal(event.type, 'done');
  await adapter.submitPrompt(first.threadRef, 'two');
  assert.ok(calls.every((c) => !!c.mcp));
  assert.equal(adapter.collaborationStatus().active, 'mcpPending');
  ready = true;
  assert.equal(adapter.collaborationStatus().active, 'mcp');
  ready = false;
  assert.equal(adapter.collaborationStatus().active, 'mcpPending');
  const permissions = calls[0].permissions as {
    onRequest: (r: unknown) => Promise<{ kind: string }>;
  };
  assert.equal(
    (
      await permissions.onRequest({
        kind: 'mcp',
        serverName: 'orpheus',
        toolName: 'list_teammates',
      })
    ).kind,
    'approve-once',
  );
  assert.equal(
    (await permissions.onRequest({ kind: 'mcp', serverName: 'other', toolName: 'delegate_task' }))
      .kind,
    'reject',
  );
  assert.equal(
    (
      await permissions.onRequest({
        kind: 'mcp',
        serverName: 'orpheus',
        toolName: 'delegate_task',
        managedApprovalRequired: true,
      })
    ).kind,
    'reject',
  );
  assert.equal((await permissions.onRequest({ kind: 'shell' })).kind, 'reject');
  for (const toolName of ['orpheus-list_teammates', 'orpheus-delegate_task']) {
    assert.equal(
      (
        await permissions.onRequest({
          kind: 'mcp',
          serverName: 'orpheus',
          toolName,
          readOnly: toolName.endsWith('list_teammates'),
        })
      ).kind,
      'approve-once',
    );
    assert.equal(
      (await permissions.onRequest({ kind: 'mcp', serverName: 'other', toolName })).kind,
      'reject',
    );
    assert.equal(
      (
        await permissions.onRequest({
          kind: 'mcp',
          serverName: 'orpheus',
          toolName,
          managedApprovalRequired: true,
        })
      ).kind,
      'reject',
    );
  }
  assert.equal(
    (
      await permissions.onRequest({
        kind: 'mcp',
        serverName: 'orpheus',
        toolName: 'orpheus-unrecognized',
      })
    ).kind,
    'reject',
  );
  await adapter.shutdown();
  assert.equal(stops, 1);
});

test('Copilot registry shutdown awaits adapter cleanup before reporting disconnected', async () => {
  const { CopilotAdapterRegistry } =
    await import('../../../src/providers/copilot/copilotAdapterRegistry.ts');
  const registry = new CopilotAdapterRegistry('/tmp/unused-copilot-test');
  let stopped = false;
  const adapter = {
    isConnected: true,
    collaborationStatus: () => ({ active: 'mcp' }),
    shutdown: async () => {
      await Promise.resolve();
      stopped = true;
    },
    dispose: () => assert.fail('shutdown must not dispose the adapter before awaiting cleanup'),
  };
  Object.assign(registry, { live: new Map([['account', adapter]]) });
  assert.equal(registry.collaborationFor('account').active, 'mcp');
  await registry.shutdown('account');
  assert.equal(stopped, true);
  assert.equal(registry.collaborationFor('account').active, 'notConnected');
});
