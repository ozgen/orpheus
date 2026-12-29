const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { join, resolve, dirname, basename } = require('node:path');
const { tmpdir } = require('node:os');
const { createHash } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');

// Separate VS Code instances need independent user-data locks. Share only Orpheus storage.
exports.launch = async (runTests, extensionTestsPath) => {
  const root = await fs.mkdtemp(join(tmpdir(), 'orpheus-windows-'));
  try {
    const shared = join(root, 'shared');
    await fs.mkdir(join(shared, 'accounts'), { recursive: true });
    await fs.writeFile(
      join(shared, 'accounts', 'test.json'),
      JSON.stringify({ id: 'test', provider: 'codex', label: 'Signed out fixture' }),
    );
    const results = await Promise.allSettled(
      ['first', 'second'].map(async (name) => {
        const data = join(root, name + '-data');
        const global = join(data, 'User', 'globalStorage');
        await fs.mkdir(global, { recursive: true });
        await fs.symlink(shared, join(global, 'ozgen.orpheus'), 'dir');
        const folder = join(root, name);
        await fs.mkdir(folder);
        await runTests({
          extensionDevelopmentPath: __dirname,
          extensionTestsPath,
          extensionTestsEnv: { ORPHEUS_WINDOW_TEST: root },
          launchArgs: [
            folder,
            '--user-data-dir=' + data,
            '--extensions-dir=' + resolve('.vscode-test/extensions'),
            '--disable-gpu',
            '--skip-welcome',
            '--skip-release-notes',
            '--disable-workspace-trust',
          ],
        });
      }),
    );
    for (const result of results) if (result.status === 'rejected') throw result.reason;
  } finally {
    await fs.rm(root, { recursive: true, force: true, maxRetries: 5 });
  }
};
exports.check = async (vscode, root) => {
  const folder = await fs.realpath(vscode.workspace.workspaceFolders[0].uri.fsPath);
  assert.equal(dirname(folder), root);
  const name = basename(folder);
  const other = name === 'first' ? 'second' : 'first';
  await vscode.commands.executeCommand('orpheus.openChat');
  await vscode.commands.executeCommand('orpheus.newChat');
  const hash = createHash('sha256')
    .update('folder:' + folder)
    .digest('hex');
  const dir = join(root, 'shared', 'workspaces', hash, 'sessions');
  const chats = (await fs.readdir(dir)).filter((n) => n.endsWith('.json'));
  assert.equal(chats.length, 1);
  await fs.writeFile(join(root, name + '.ready'), chats[0]);
  for (let attempt = 0; attempt < 300; attempt++) {
    const peer = await fs.readFile(join(root, other + '.ready'), 'utf8').catch(() => undefined);
    if (peer) {
      assert.notEqual(chats[0], peer);
      assert.deepEqual(
        (await fs.readdir(dir)).filter((n) => n.endsWith('.json')),
        chats,
      );
      console.log('PASS concurrent workspace chat', name);
      return;
    }
    await delay(100);
  }
  throw Error('Second workspace did not create its chat');
};
