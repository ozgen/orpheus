import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseFileReference } from '../../../src/ui/fileReferences.ts';
import { resolveWorkspacePath, resolvePreviewFile } from '../../../src/ui/workspaceFile.ts';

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

test('scoped access resolves within the selected workspace and rejects traversal and symlink escapes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-file-links-'));
  try {
    const root = join(dir, 'workspace');
    await mkdir(root);
    await writeFile(join(root, 'app.ts'), 'line');
    await writeFile(join(dir, 'private.ts'), 'private');
    await symlink(join(dir, 'private.ts'), join(root, 'escape.ts'));
    assert.equal((await resolvePreviewFile('app.ts:1', [root])).line, 1);
    await assert.rejects(resolveWorkspacePath('../private.ts', root), /outside/);
    await assert.rejects(resolveWorkspacePath('escape.ts', root), /outside/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('preview resolves unique local targets and checks canonical paths outside selected roots', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-preview-'));
  try {
    const roots = ['front', 'back'].map((name) => join(dir, name));
    for (const root of roots) {
      await mkdir(root);
      await writeFile(join(root, 'app.ts'), 'fixture');
    }
    await assert.rejects(resolvePreviewFile('app.ts', roots), /Multiple/);
    await assert.rejects(resolvePreviewFile('app.ts', []), /absolute/);
    await assert.rejects(resolvePreviewFile('file://remote/app.ts', roots), /Invalid/);
    await assert.rejects(resolvePreviewFile('//remote/app.ts', roots), /local/);
    await assert.rejects(resolvePreviewFile('command:example.ts', roots), /Invalid/);
    await assert.rejects(resolvePreviewFile(roots[0] + ':1', roots), /regular/);
    const key = join(dir, 'private.pem');
    await writeFile(key, 'fixture');
    const link = join(roots[0], 'alias.ts');
    await symlink(key, link);
    assert.equal((await resolvePreviewFile(link, roots)).confirm, true);
    assert.equal((await resolvePreviewFile('../private.pem', roots)).confirm, true);
    assert.equal((await resolvePreviewFile(join(roots[1], 'app.ts'), roots)).confirm, false);
    await assert.rejects(resolveWorkspacePath(key, roots[0]), /outside/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
