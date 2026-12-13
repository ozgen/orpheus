import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codexActivity } from '../../../src/providers/codex/codexActivity.ts';

test('native command actions provide concise meaningful activity descriptions', () => {
  assert.equal(
    codexActivity({
      type: 'commandExecution',
      id: 'read',
      commandActions: [{ type: 'read', name: '/repo/src/app.ts' }],
    })?.title,
    'Read app.ts',
  );
  assert.equal(
    codexActivity({
      type: 'commandExecution',
      id: 'search',
      commandActions: [{ type: 'search', query: 'parser' }],
    })?.title,
    'Search: parser',
  );
  assert.equal(
    codexActivity({
      type: 'dynamicToolCall',
      id: 'delegate',
      tool: 'delegate_to_agent',
      arguments: { alias: 'reviewer' },
    })?.title,
    'Delegate to @reviewer',
  );
});
