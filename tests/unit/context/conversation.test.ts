import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  contextMessages,
  resolveConversation,
  conversationPrompt,
} from '../../../src/context/conversation.ts';
import { skillPrompt } from '../../../src/context/skills.ts';
import type { Session } from '../../../src/sessions/sessions.types.ts';

function example(): Session {
  return {
    id: 'chat',
    contextMode: 'shared',
    participatingAgentIds: ['cla'],
    providerThreadRefs: {},
    history: Array.from({ length: 8 }, (_, i) => ({
      taskId: String(i),
      timestamp: 'now',
      agentId: 'cla',
      role: 'assistant',
      content: 'proposal ' + i,
    })),
    tasks: Array.from({ length: 8 }, (_, i) => ({
      id: String(i),
      agentId: 'cla',
      description: 'Design',
      status: 'completed',
      startedAt: 'now',
      partialResult: 'proposal ' + i,
    })),
  };
}

test('sharing takes only six recent eligible messages, rejects cross-session ids and bounds size', () => {
  const s = example();
  const selection = {
    mode: 'shared' as const,
    accountId: 'coder',
    ids: contextMessages(s)
      .slice(-6)
      .map((m) => m.id),
  };
  const snapshot = resolveConversation(s, selection, 'coder');
  assert.deepEqual(
    snapshot?.messages.map((m) => m.text),
    ['proposal 2', 'proposal 3', 'proposal 4', 'proposal 5', 'proposal 6', 'proposal 7'],
  );
  assert.throws(() => resolveConversation({ ...s, id: 'other' }, selection, 'coder'), /changed/);
  s.history[7].content = 'x'.repeat(24001);
  assert.throws(() => resolveConversation(s, selection, 'coder'), /changed/);
  selection.ids = contextMessages(s)
    .slice(-6)
    .map((m) => m.id);
  assert.throws(() => resolveConversation(s, selection, 'coder'), /24,000/);
});

test('excludes incomplete, delegated and tool-only output and keeps quoted text distinct from the user skill', () => {
  const s = example();
  s.tasks![0].status = 'failed';
  s.tasks![1].status = 'running';
  s.tasks![2].delegatedBy = 'coder';
  s.history[3].steered = true;
  s.history[4].responseParts = [
    {
      type: 'activity',
      id: 'cmd',
      kind: 'command',
      status: 'completed',
      title: 'private tool output',
    },
  ];
  s.history[5].content = 'URL shortener\nwith custom aliases';
  const messages = contextMessages(s);
  assert.equal(messages.length, 3);
  const selected = resolveConversation(
    { ...s, contextMode: 'selected' },
    { mode: 'selected', accountId: 'coder', ids: [messages[0].id] },
    'coder',
  );
  const prompt = skillPrompt(conversationPrompt('$review-it Check this', selected), [
    { name: 'review-it', instructions: 'Review design tradeoffs' },
  ]);
  assert.match(
    prompt,
    /@cla\n> URL shortener\n> with custom aliases[\s\S]*Current user request:\n\$review-it Check this[\s\S]*Review design tradeoffs/,
  );
  assert.doesNotMatch(prompt, /tool output|proposal [0-9]/);
});
