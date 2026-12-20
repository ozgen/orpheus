import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { findGitRoot, describeWorkspace } from '../../../src/workspace/workspaceContext.ts';

function fakeFs(gitRoots: string[]): (path: string) => boolean {
  return (path) => gitRoots.some((root) => path === resolve(root, '.git'));
}

test('findGitRoot finds .git in the exact starting directory', () => {
  const exists = fakeFs(['/repo']);
  assert.equal(findGitRoot('/repo', exists), resolve('/repo'));
});

test('findGitRoot walks up from a nested path to find the repo root', () => {
  const exists = fakeFs(['/repo']);
  assert.equal(findGitRoot(join('/repo', 'src', 'deep', 'nested'), exists), resolve('/repo'));
});

test('findGitRoot returns undefined when no .git is found up to the filesystem root', () => {
  const exists = fakeFs([]);
  assert.equal(findGitRoot('/some/random/path', exists), undefined);
});

test('describeWorkspace reports "no workspace" when no path is resolved', () => {
  assert.match(describeWorkspace(undefined, []), /No workspace/);
});

test('describeWorkspace uses the matching VS Code folder name when the path is inside one', () => {
  const root = resolve('/repo');
  const label = describeWorkspace(join(root, 'sub'), [{ fsPath: root, name: 'my-repo' }]);
  assert.equal(label, 'my-repo');
});

test('describeWorkspace falls back to the raw path when it matches no known folder', () => {
  const label = describeWorkspace('/elsewhere', [{ fsPath: '/repo', name: 'my-repo' }]);
  assert.equal(label, '/elsewhere');
});
