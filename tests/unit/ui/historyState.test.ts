import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  summarizeSession,
  sortByRecentActivity,
  filterBySearch,
} from '../../../src/ui/historyState.ts';
import type { Session } from '../../../src/sessions/sessions.types.ts';
import type { Agent } from '../../../src/agents/agents.types.ts';

const agents: Agent[] = [
  { id: 'agent-1', alias: 'coder', accountId: 'acc-1', provider: 'codex' },
  { id: 'agent-2', alias: 'reviewer', accountId: 'acc-1', provider: 'codex' },
];

function session(overrides: Partial<Session>): Session {
  return { id: 's1', participatingAgentIds: [], providerThreadRefs: {}, history: [], ...overrides };
}

test('an explicit title wins over derivation', () => {
  const s = session({
    title: 'Custom title',
    history: [
      { agentId: 'agent-1', role: 'user', content: 'hi', timestamp: '2024-01-01T00:00:00Z' },
    ],
  });
  assert.equal(summarizeSession(s, agents).title, 'Custom title');
});

test('falls back to the first user message when no title is set', () => {
  const s = session({
    history: [
      { agentId: 'agent-1', role: 'user', content: 'Implement the login flow', timestamp: 't' },
    ],
  });
  assert.equal(summarizeSession(s, agents).title, 'Implement the login flow');
});

test('falls back to "New conversation" when there is no history at all', () => {
  const s = session({});
  assert.equal(summarizeSession(s, agents).title, 'New conversation');
});

test('participantAliases maps ids to aliases via the agents list', () => {
  const s = session({ participatingAgentIds: ['agent-1', 'agent-2'] });
  assert.deepEqual(summarizeSession(s, agents).participantAliases, ['coder', 'reviewer']);
});

test('sortByRecentActivity orders by most recent lastActivity first', () => {
  const summaries = [
    { id: 'a', title: 'A', lastActivity: '2024-01-01T00:00:00Z', participantAliases: [] },
    { id: 'b', title: 'B', lastActivity: '2024-03-01T00:00:00Z', participantAliases: [] },
    { id: 'c', title: 'C', lastActivity: '2024-02-01T00:00:00Z', participantAliases: [] },
  ];
  assert.deepEqual(
    sortByRecentActivity(summaries).map((s) => s.id),
    ['b', 'c', 'a'],
  );
});

test('filterBySearch is case-insensitive and matches on title', () => {
  const summaries = [
    { id: 'a', title: 'Fix login bug', lastActivity: '', participantAliases: [] },
    { id: 'b', title: 'Write release notes', lastActivity: '', participantAliases: [] },
  ];
  assert.deepEqual(
    filterBySearch(summaries, 'LOGIN').map((s) => s.id),
    ['a'],
  );
  assert.equal(filterBySearch(summaries, '').length, 2);
});
