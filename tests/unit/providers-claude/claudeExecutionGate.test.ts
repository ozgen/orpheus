import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ClaudeAdapterRegistry,
  CLAUDE_UNAVAILABLE_REASON,
} from '../../../src/providers/claude/claudeAdapterRegistry.ts';
import { FileStorage } from '../../../src/storage/storage.ts';
import { AccountStore } from '../../../src/accounts/accounts.ts';
import { AgentStore } from '../../../src/agents/agents.ts';
import { SessionStore } from '../../../src/sessions/sessions.ts';
import { Orchestration } from '../../../src/orchestration/orchestration.ts';
import { ClaudeAdapter } from '../../../src/providers/claude/claudeAdapter.ts';

test('direct, queued, retried and approved-plan Claude work all stop at the blocked registry', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-claude-gate-'));
  try {
    const storage = new FileStorage(dir);
    const accounts = new AccountStore(storage),
      agents = new AgentStore(storage, accounts),
      sessions = new SessionStore(storage);
    await accounts.create({ id: 'c', provider: 'claude', label: 'Offline', credentialHandle: {} });
    await agents.create({ id: 'c', alias: 'claude', provider: 'claude', accountId: 'c' });
    await sessions.create('s');
    const registry = new ClaudeAdapterRegistry();
    const orchestration = new Orchestration(
      agents,
      sessions,
      (id) => registry.resolve(id),
      async () => [],
      async () => false,
      {
        prepare: async (_sessionId, agent) => {
          await registry.ensureConnected(agent.accountId);
          return { cwd: dir };
        },
      },
    );
    const consume = async (iterable: AsyncIterable<unknown>) => {
      for await (const _event of iterable) {
        /* drain */
      }
    };
    await assert.rejects(
      consume(orchestration.handlePrompt('s', 'claude', 'direct', dir)),
      new RegExp(CLAUDE_UNAVAILABLE_REASON),
    );
    const failed = (await sessions.get('s'))!.tasks![0];
    await assert.rejects(
      consume(orchestration.retry('s', failed.id)),
      new RegExp(CLAUDE_UNAVAILABLE_REASON),
    );
    await orchestration.enqueue('s', 'c', 'queued');
    await assert.rejects(
      consume(orchestration.drainQueue('s', 'c')),
      new RegExp(CLAUDE_UNAVAILABLE_REASON),
    );
    assert.equal((await sessions.get('s'))!.queuePaused?.c, true);
    const plan = await orchestration.proposePlan('s', 'claude', 'Offline plan', [
      {
        id: 't',
        description: 'blocked',
        acceptanceCriteria: 'no execution',
        suggestedAssigneeAlias: 'claude',
      },
    ]);
    await orchestration.decidePlan('s', plan.id, plan.revision, 'approved');
    await assert.rejects(
      consume(orchestration.startPlanExecution('s', plan.id)),
      new RegExp(CLAUDE_UNAVAILABLE_REASON),
    );
    assert.equal((await sessions.getPlan('s', plan.id))!.execution?.status, 'failed');
    assert.ok((await sessions.get('s'))!.tasks!.every((t) => t.status === 'failed'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('every inherited Claude permission ceiling is refused without launching the fixture', () => {
  const adapter = new ClaudeAdapter(() => {
    throw new Error('Must never launch');
  });
  const gate: import('../../../src/providers/provider.contract.ts').ProviderAdapter = adapter;
  for (const permissionMode of ['readOnly', 'workspaceWrite', 'dangerFullAccess'])
    for (const approvalPolicy of ['untrusted', 'on-request', 'never'])
      for (const networkAccess of [false, true])
        assert.equal(
          gate.canEnforceDelegation!({ permissionMode, approvalPolicy, networkAccess }),
          false,
        );
});
