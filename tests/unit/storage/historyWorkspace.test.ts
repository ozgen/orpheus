import { FileStorage } from '../../../src/storage/storage.ts';
import {
  observeHistorySelection,
  requestHistorySelection,
  takeHistorySelection,
} from '../../../src/storage/historyWorkspace.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { workspaceScope } from '../../../src/storage/workspaceStorage.ts';
import {
  rememberWorkspace,
  resolveHistoryWorkspace,
} from '../../../src/storage/historyWorkspace.ts';

test('history resolves only the original folder or saved workspace, independent of the working directory', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'orpheus-history-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const folder = join(root, 'my project');
  await mkdir(folder);
  const scope = await workspaceScope(root, folder);
  const resolve = () => resolveHistoryWorkspace(root, scope.id, root);
  assert.equal(await resolve(), undefined);
  assert.equal((await resolveHistoryWorkspace(root, scope.id, folder))?.target.id, scope.id);
  await rememberWorkspace(scope, { folder });
  assert.equal((await resolve())?.uri, pathToFileURL(folder).toString());
  const path = join(root, 'test.code-workspace');
  const file = pathToFileURL(path).toString();
  await writeFile(path, '{}');
  const multi = await workspaceScope(root, folder, file);
  await rememberWorkspace(multi, { file });
  assert.equal((await resolveHistoryWorkspace(root, multi.id, folder))?.uri, file);
  await rm(path);
  assert.equal(await resolveHistoryWorkspace(root, multi.id, folder), undefined);
  await rememberWorkspace(scope, { folder: root });
  assert.equal(await resolve(), undefined);
  assert.equal(await resolveHistoryWorkspace(root, 'empty', root), undefined);
});

test('handoff selects one existing chat only in its owning workspace and cleans up on launch failure', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'orpheus-resume-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const a = await workspaceScope(root, join(root, 'a')),
    b = await workspaceScope(root, join(root, 'b'));
  for (const scope of [a, b])
    await new FileStorage(scope.root).write('sessions/default', { id: 'default' });
  await requestHistorySelection(b, 'default', async () => {});
  assert.equal(await takeHistorySelection(a), undefined);
  assert.equal(await takeHistorySelection(b), 'default');
  assert.equal(await takeHistorySelection(b), undefined);
  await assert.rejects(
    requestHistorySelection(b, 'default', async () => {
      throw Error('launch failed');
    }),
    /launch failed/,
  );
  assert.equal(await takeHistorySelection(b), undefined);
  await requestHistorySelection(b, 'gone', async () => {});
  assert.equal(await takeHistorySelection(b), undefined);
});

test(
  'a running owner and a newly started owner both select the requested conversation',
  { timeout: 10000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'orpheus-resume-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const scope = await workspaceScope(root, root);
    const storage = new FileStorage(scope.root);
    for (const id of ['one', 'two']) await storage.write('sessions/' + id, { id });
    await requestHistorySelection(scope, 'one', async () => {});
    const selected: string[] = [];
    await new Promise<void>((resolve, reject) => {
      const watcher = observeHistorySelection(
        scope,
        async (id) => {
          selected.push(id);
          if (id === 'one') await requestHistorySelection(scope, 'two', async () => {});
          else resolve();
        },
        reject,
      );
      t.after(() => watcher.dispose());
      const timer = setTimeout(() => reject(Error('owner did not receive selection')), 8000);
      t.after(() => clearTimeout(timer));
    });
    assert.deepEqual(selected, ['one', 'two']);
  },
);
