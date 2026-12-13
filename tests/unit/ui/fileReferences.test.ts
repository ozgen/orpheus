import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseFileReference } from '../../../src/ui/fileReferences.ts';
import { resolveWorkspaceFile } from '../../../src/ui/workspaceFile.ts';

test('file reference parsing supports native line/column and Markdown line fragments', () => {
  assert.deepEqual(parseFileReference('src/app.ts:12:3'), {
    path: 'src/app.ts',
    line: 12,
    column: 3,
  });
  assert.deepEqual(parseFileReference('/repo/app.ts#L42-L46'), {
    path: '/repo/app.ts',
    line: 42,
    column: 1,
  });
  assert.equal(parseFileReference('javascript:alert(1)'), undefined);
  assert.equal(parseFileReference('command:workbench.action.files.openFile'), undefined);
  assert.equal(parseFileReference('src/app.ts:0'), undefined);
  assert.equal(parseFileReference('src/app.ts%00:1'), undefined);
  assert.equal(parseFileReference('file://remote/repo/app.ts'), undefined);
});

test('file opening resolves within the selected workspace and rejects traversal and symlink escapes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-file-links-'));
  try {
    const root = join(dir, 'workspace');
    await mkdir(root);
    await writeFile(join(root, 'app.ts'), 'line');
    await writeFile(join(dir, 'private.ts'), 'private');
    await symlink(join(dir, 'private.ts'), join(root, 'escape.ts'));
    assert.equal((await resolveWorkspaceFile('app.ts:1', root)).line, 1);
    await assert.rejects(resolveWorkspaceFile('../private.ts:1', root), /outside/);
    await assert.rejects(resolveWorkspaceFile('escape.ts:1', root), /outside/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
