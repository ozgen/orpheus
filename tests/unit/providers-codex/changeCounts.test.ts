import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unifiedChangeCounts, contentLineCount } from '../../../src/providers/changeCounts.ts';

test('unified counts exclude metadata/context and validate complete hunks across files', () => {
  assert.deepEqual(
    unifiedChangeCounts(
      '--- a/x\n+++ b/x\n@@ -1,2 +1,3 @@\n same\n-old\n+new\n+extra\n\\ No newline at end of file\n@@ -9 +10,0 @@\n-gone\n',
    ),
    { additions: 2, deletions: 2 },
  );
  assert.deepEqual(unifiedChangeCounts('@@ -0,0 +1 @@\n+new\n'), { additions: 1, deletions: 0 });
  for (const invalid of [
    '+text',
    '@@ malformed\n+text',
    '@@ -1,2 +1 @@\n-old\n+new',
    '@@ -1 +1 @@\n-old\n+new\n+extra',
    '@@ -1 +1 @@\n-old\n+new\n@@ -2 +2 @@\n-truncated',
  ]) {
    assert.equal(unifiedChangeCounts(invalid), undefined, invalid);
  }
  assert.deepEqual(['', 'one', 'one\n', 'one\ntwo\n', '\n'].map(contentLineCount), [0, 1, 1, 2, 1]);
});
