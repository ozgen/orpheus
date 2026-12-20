import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, symlink, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadHostModule } from '../../fixtures/vscode/loadModule.ts';
import { resolveWorkspacePath } from '../../../src/ui/workspaceFile.ts';

test('native comparisons use only Git-owned resources, preserving index/worktree state and supporting deleted and renamed paths', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-diff-'));
  try {
    const root = await realpath(dir);
    const uri = (name: string) => ({ fsPath: join(root, name) });
    const renamed = { uri: uri('new.ts'), originalUri: uri('old.ts'), renameUri: uri('new.ts') };
    const deleted = { uri: uri('gone.ts'), originalUri: uri('gone.ts') };
    const staged = { uri: uri('staged.ts'), originalUri: uri('staged.ts') };
    const state = { workingTreeChanges: [renamed, deleted], indexChanges: [staged] };
    const original = JSON.stringify(state);
    const calls: unknown[][] = [];
    let statusCalls = 0;
    const notices: string[] = [];
    let available = true;
    const api = {
      workspace: { isTrusted: true },
      Uri: { file: (path: string) => ({ fsPath: path }) },
      extensions: {
        getExtension: (id: string) => {
          assert.equal(id, 'vscode.git');
          return available
            ? {
                isActive: false,
                activate: async () => ({
                  getAPI: (version: number) => {
                    assert.equal(version, 1);
                    return {
                      getRepository: () => ({
                        status: async () => {
                          statusCalls++;
                        },
                        state,
                      }),
                    };
                  },
                }),
              }
            : undefined;
        },
      },
      commands: {
        executeCommand: async (...args: unknown[]) => {
          calls.push(args);
        },
      },
      window: {
        showInformationMessage: async (message: string) => {
          notices.push(message);
        },
      },
    };
    const { openNativeGitDiff } = await loadHostModule<
      typeof import('../../../src/ui/nativeGitDiff.ts')
    >(fileURLToPath(new URL('../../../src/ui/nativeGitDiff.ts', import.meta.url)), api);
    for (const name of ['old.ts', 'new.ts', 'gone.ts', 'staged.ts'])
      await openNativeGitDiff(join(root, name), root);
    assert.deepEqual(calls, [
      ['git.openChange', renamed.uri],
      ['git.openChange', renamed.uri],
      ['git.openChange', deleted.uri],
      ['git.openChange', staged.uri],
    ]);
    assert.equal(statusCalls, 4);
    assert.equal(JSON.stringify(state), original);
    await openNativeGitDiff(join(root, 'clean.ts'), root);
    assert.equal(calls.length, 4);
    assert.match(notices[0], /No current Git comparison/);
    await assert.rejects(openNativeGitDiff(join(root, '../private.ts'), root), /outside/);
    api.workspace.isTrusted = false;
    await assert.rejects(openNativeGitDiff(join(root, 'new.ts'), root), /trust/);
    api.workspace.isTrusted = true;
    available = false;
    await assert.rejects(openNativeGitDiff(join(root, 'new.ts'), root), /built-in Git/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('missing deleted paths remain workspace scoped and cannot escape through a symlink', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-deleted-'));
  try {
    const root = join(dir, 'workspace');
    await mkdir(root);
    const canonical = await realpath(root);
    await symlink(dir, join(root, 'escape'), 'dir');
    await symlink(join(dir, 'absent'), join(root, 'dangling'), 'dir');
    await symlink(root, join(dir, 'workspace-alias'), 'dir');
    await writeFile(join(root, 'app.ts'), 'content');
    assert.equal(
      await resolveWorkspacePath('removed/nested/file.ts', root, true),
      join(canonical, 'removed/nested/file.ts'),
    );
    assert.equal(
      await resolveWorkspacePath(join(dir, 'workspace-alias/app.ts'), root),
      join(canonical, 'app.ts'),
    );
    await assert.rejects(resolveWorkspacePath('escape/private.ts', root, true), /outside/);
    await assert.rejects(resolveWorkspacePath('dangling/private.ts', root, true), /symlink/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
