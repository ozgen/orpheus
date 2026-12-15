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

test('contextCompaction reports completion only once the provider has confirmed it', () => {
  const inProgress = codexActivity({ type: 'contextCompaction', id: 'c1' }, 1000);
  assert.equal(inProgress?.title, 'Context compaction');
  assert.equal(inProgress?.status, 'inProgress');
  const completed = codexActivity({ type: 'contextCompaction', id: 'c1' }, 1000, 1100);
  assert.equal(completed?.status, 'completed');
});

test('native file changes preserve verified paths, provenance and provider-specific content formats', () => {
  const activity = codexActivity({
    type: 'fileChange',
    id: 'patch',
    status: 'completed',
    changes: [
      { path: '/repo/new.ts', kind: { type: 'add' }, diff: 'one\ntwo\n' },
      { path: '/repo/deleted.ts', kind: { type: 'delete' }, diff: 'old\n' },
      {
        path: '/repo/old.ts',
        kind: { type: 'update', move_path: '/repo/renamed.ts' },
        diff: '@@ -1,2 +1,2 @@\n same\n-old\n+new\n\nMoved to: /repo/renamed.ts',
      },
      {
        path: '/repo/unknown.ts',
        kind: { type: 'update', move_path: null },
        diff: 'not a unified diff',
      },
      { path: '/repo/invalid.ts', kind: { type: 'invented' }, diff: 'ignored' },
    ],
  });
  assert.equal(activity?.status, 'completed');
  assert.equal(activity?.detail, undefined);
  assert.deepEqual(
    activity?.changes?.map(({ path, kind, additions, deletions, movePath }) => ({
      path,
      kind,
      additions,
      deletions,
      movePath,
    })),
    [
      { path: '/repo/new.ts', kind: 'add', additions: 2, deletions: 0, movePath: undefined },
      { path: '/repo/deleted.ts', kind: 'delete', additions: 0, deletions: 1, movePath: undefined },
      {
        path: '/repo/old.ts',
        kind: 'update',
        additions: 1,
        deletions: 1,
        movePath: '/repo/renamed.ts',
      },
      {
        path: '/repo/unknown.ts',
        kind: 'update',
        additions: undefined,
        deletions: undefined,
        movePath: undefined,
      },
    ],
  );
});
