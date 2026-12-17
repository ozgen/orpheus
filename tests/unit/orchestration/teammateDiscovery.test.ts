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
import { DelegationAuthorization } from '../../../src/permissions/delegationAuthorization.ts';
import { CopilotAdapter } from '../../../src/providers/copilot/copilotAdapter.ts';
import { ClaudeAdapter } from '../../../src/providers/claude/claudeAdapter.ts';
import { handleOrpheusMcpToolCall } from '../../../src/providers/mcp/orpheusMcpTools.ts';
import { createFakeCodexAdapter } from './fakes/fakeCodexAdapter.ts';

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-directed-roster-'));
  const storage = new FileStorage(dir),
    accounts = new AccountStore(storage),
    agents = new AgentStore(storage, accounts),
    sessions = new SessionStore(storage),
    adapter = createFakeCodexAdapter();
  for (const [alias, provider] of [
    ['coder', 'codex'],
    ['test', 'codex'],
    ['rev', 'copilot'],
    ['cla', 'claude'],
    ['gem', 'antigravity'],
  ] as const) {
    await accounts.create({ id: alias, provider, label: alias, credentialHandle: {} });
    await agents.create({
      id: alias,
      alias,
      provider,
      accountId: alias,
      ...(alias === 'rev' ? { instructions: 'Consult @cla for additional review.' } : {}),
    });
  }
  await sessions.create('s');
  await sessions.setWorkspacePath('s', dir);
  for (const alias of ['coder', 'rev']) await sessions.setThreadRef('s', alias, `${alias}-thread`);
  const listAvailableTeammates = async (excluding: string) =>
    (await agents.list())
      .filter((agent) => agent.id !== excluding)
      .map((agent) => ({ alias: agent.alias }));
  const grants = new Map<string, string>();
  const authorization = new DelegationAuthorization(
    {
      get: async (key) => grants.get(key),
      store: async (key, value) => {
        grants.set(key, value);
      },
      delete: async (key) => {
        grants.delete(key);
      },
    },
    agents,
    sessions,
    accounts,
  );
  const core = new Orchestration(
    agents,
    sessions,
    () => adapter,
    listAvailableTeammates,
    async () => false,
    {
      prepare: async () => ({ cwd: dir }),
      delegationCeilingSupported: (agent, ceiling) =>
        agent.provider === 'codex' ||
        (agent.provider === 'copilot' && CopilotAdapter.supportsDelegationCeiling(ceiling)) ||
        (agent.provider === 'claude' && ClaudeAdapter.supportsDelegationCeiling(ceiling)),
    },
    undefined,
    () => false,
    authorization,
  );
  const deps = {
    agents,
    sessions,
    orchestration: core,
    listAvailableTeammates,
    refresh: async () => {},
  };
  const discover = async (caller: string) => {
    const result = await handleOrpheusMcpToolCall(
      deps,
      caller,
      `${caller}-thread`,
      'list_teammates',
      {},
    );
    assert.equal(result.isError, undefined);
    const content = result.content[0];
    assert.equal(content.type, 'text');
    return JSON.parse((content as { text: string }).text)
      .map((agent: { alias: string }) => agent.alias)
      .sort();
  };
  return { dir, agents, sessions, adapter, core, discover, authorization };
}

test('caller-specific rosters match F5 asymmetry and configured instructions do not grant compatibility', async () => {
  const t = await setup();
  try {
    assert.deepEqual(await t.discover('coder'), ['test']);
    assert.deepEqual(await t.discover('rev'), ['coder', 'test']);
    assert.match((await t.agents.get('rev'))!.instructions!, /@cla/);
    for (const caller of ['coder', 'rev']) {
      const preview = await t.core.previewDelegation('s', caller, 'cla');
      assert.ok('error' in preview);
      assert.match(preview.error, /cannot enforce the inherited permission ceiling/);
    }
    assert.equal(t.adapter.calls.length, 0);
  } finally {
    await rm(t.dir, { recursive: true, force: true });
  }
});

test('generated teammate context and MCP discovery use the same permission-compatible roster', async () => {
  const t = await setup();
  try {
    for await (const event of t.core.handlePrompt('s', 'rev', 'Review this task')) void event;
    const context = t.adapter.calls[0].options?.teammatesContext ?? '';
    assert.match(context, /@coder/);
    assert.match(context, /@test/);
    assert.doesNotMatch(context, /@cla|@gem|@rev/);
    assert.equal(
      t.adapter.calls[0].options?.instructions,
      'Consult @cla for additional review.',
      'user-authored instructions must be preserved',
    );
  } finally {
    await rm(t.dir, { recursive: true, force: true });
  }
});

test('directional grants do not imply reverse grants or override receiver permission incompatibility', async () => {
  const t = await setup();
  try {
    await t.authorization.grant('s', 'coder', ['rev'], 'session', false);
    assert.equal(await t.authorization.decision('s', 'coder', 'rev'), 'allow');
    assert.equal(await t.authorization.decision('s', 'rev', 'coder'), 'ask');
    assert.deepEqual(await t.discover('coder'), ['test']);
    assert.deepEqual(await t.discover('rev'), ['coder', 'test']);
    await t.authorization.grant('s', 'rev', ['cla'], 'session', false);
    assert.equal(await t.authorization.decision('s', 'rev', 'cla'), 'allow');
    assert.deepEqual(
      await t.discover('rev'),
      ['coder', 'test'],
      'authorization cannot relax the inherited permission ceiling',
    );
    const testAgent = (await t.agents.get('test'))!;
    await t.agents.update({ ...testAgent, delegationAuthorization: 'deny' });
    assert.deepEqual(await t.discover('rev'), ['coder']);
    assert.deepEqual(await t.discover('coder'), []);
    assert.equal(t.adapter.calls.length, 0);
  } finally {
    await rm(t.dir, { recursive: true, force: true });
  }
});
