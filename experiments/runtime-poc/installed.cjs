const assert = require('node:assert/strict');
const { join, resolve } = require('node:path');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { fork } = require('node:child_process');

async function run() {
  const vscode = require('vscode');
  const ext = vscode.extensions.getExtension('ozgen.orpheus');
  assert.ok(ext, 'Universal VSIX must be installed');
  const { realpath } = require('node:fs/promises');
  const installed = await realpath(join(__dirname, '../../.vscode-test/extensions'));
  assert.ok(
    (await realpath(ext.extensionPath)).startsWith(installed + require('node:path').sep),
    ext.extensionPath,
  );
  assert.equal(ext.packageJSON.version, require('../../package.json').version);
  await ext.activate();
  assert.ok(ext.isActive);
  assert.ok((await vscode.commands.getCommands(true)).includes('orpheus.signIn'));
  if (process.env.ORPHEUS_WINDOW_TEST) {
    await require('./windows.cjs').check(vscode, process.env.ORPHEUS_WINDOW_TEST);
    return;
  }
  const target = process.platform + '-' + process.arch;
  assert.equal(target, process.env.ORPHEUS_TEST_TARGET);
  const worker = join(ext.extensionPath, 'dist', 'runtimeWorker.js');
  const manifest = require('../../src/runtime/manifest.json')[target];
  const { probe } = require('./probe.cjs');
  const root = await mkdtemp(join(tmpdir(), 'orpheus installed '));
  function invoke(provider, mode) {
    return new Promise((ok, fail) => {
      const child = fork(worker, [root, provider, mode], {
        silent: true,
        execArgv: [],
        timeout: 300000,
      });
      let result;
      child.stderr.pipe(process.stderr);
      child.once('error', fail);
      child.once('message', (m) => {
        result = m;
      });
      child.once('close', (code) => {
        if (code !== 0 || !result || result.error)
          fail(Error(provider + ' ' + mode + ': ' + (result?.error ?? code)));
        else ok(result.path);
      });
    });
  }
  try {
    for (const name of ['codex', 'copilot', 'claude']) {
      assert.equal(await invoke(name, 'check'), null);
      const bin = await invoke(name, 'download');
      assert.ok(bin.startsWith(root));
      assert.equal(await invoke(name, 'check'), bin);
      await probe(name, join(root, 'isolated-' + name), manifest[name].version, bin);
      console.log(
        target,
        name,
        manifest[name].version,
        'PASS installed VSIX worker, reuse, protocol and signed-out status',
      );
    }
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
}
exports.run = run;
if (require.main === module) {
  const { runVSCodeCommand, runTests } = require('@vscode/test-electron');
  const target = process.argv[2];
  assert.equal(target, process.platform + '-' + process.arch);
  (async () => {
    await runVSCodeCommand(['--install-extension', resolve('orpheus-universal.vsix'), '--force']);
    await runTests({
      extensionDevelopmentPath: __dirname,
      extensionTestsPath: __filename,
      extensionTestsEnv: { ORPHEUS_TEST_TARGET: target },
      launchArgs: ['--disable-gpu', '--skip-welcome', '--skip-release-notes'],
    });
    if (target === 'linux-x64') await require('./windows.cjs').launch(runTests, __filename);
  })().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
