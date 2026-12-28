const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { mkdtemp, rm } = require('node:fs/promises');
const execute = require('node:util').promisify(require('node:child_process').execFile);
const { download, target } = require('../../src/runtime/download.cjs');
const { probe } = require('./probe.cjs');

async function run(log = console.log, signal = AbortSignal.timeout(600000), local = false) {
  if (!require('../../src/runtime/manifest.json')[target])
    throw Error('Unsupported target ' + target);
  const tar =
    process.platform === 'win32'
      ? join(process.env.SystemRoot, 'System32', 'tar.exe')
      : '/usr/bin/tar';
  const failed = [];
  for (const name of ['codex', 'copilot', 'claude']) {
    signal.throwIfAborted();
    const dir = await mkdtemp(join(tmpdir(), 'orpheus-probe-'));
    try {
      log(target + ' ' + name + (local ? ' checking local fixture' : ' downloading'));
      const { archive, version, bytes } = await download(name, dir, signal, log, local);
      log(name + ' SHA-512 verified (' + bytes + ' bytes)');
      // Only extract the exact pinned provider archive into an empty private directory.
      await execute(tar, ['-xzf', archive, '-C', dir], { signal, timeout: 60000 });
      signal.throwIfAborted();
      await probe(name, dir, version);
      log(name + ' ' + version + ' PASS: handshake and signed-out status');
    } catch (error) {
      log(name + ' failed: ' + error.message.split('\n')[0]);
      failed.push(name);
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
    }
  }
  if (failed.length) throw Error('Failed checks: ' + failed.join(', '));
}
module.exports = { run };
if (require.main === module) {
  if (process.argv[2] && process.argv[2] !== target) throw Error('Wrong runner: ' + target);
  run().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
