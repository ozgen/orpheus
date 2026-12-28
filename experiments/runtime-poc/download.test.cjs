const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { download } = require('../../src/runtime/download.cjs');
const lock = require('../../package-lock.json').packages;
const manifest = require('../../src/runtime/manifest.json');

test('all six targets pin three official archives, matching development versions where applicable', () => {
  assert.equal(Object.keys(manifest).length, 6);
  for (const platform of ['darwin', 'linux', 'win32'])
    for (const arch of ['x64', 'arm64']) {
      const target = platform + '-' + arch;
      for (const [name, pkg] of Object.entries({
        codex: '@openai/codex',
        copilot: '@github/copilot',
        claude: '@anthropic-ai/claude-code',
      })) {
        const entry = manifest[target][name];
        assert.match(entry.integrity, /^sha512-[A-Za-z0-9+/]{86}==$/);
        if (name === 'claude') {
          assert.equal(
            entry.url,
            'https://registry.npmjs.org/' +
              pkg +
              '-' +
              target +
              '/-/claude-code-' +
              target +
              '-' +
              entry.version +
              '.tgz',
          );
        } else {
          const dep = lock['node_modules/' + pkg + '-' + target];
          assert.equal(entry.version, lock['node_modules/' + pkg].version);
          assert.equal(entry.url, dep.resolved);
          assert.equal(entry.integrity, dep.integrity);
        }
      }
    }
});
function mockRegistry(t, status) {
  t.mock.method(require('node:https'), 'get', (url, options, callback) => {
    const res = require('node:stream').Readable.from([Buffer.from('corrupt')]);
    res.statusCode = status;
    callback(res);
    return { on() {}, setTimeout() {} };
  });
}
test('rejects a corrupt archive before extraction', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-integrity-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  mockRegistry(t, 200);
  await assert.rejects(download('codex', dir), /integrity mismatch/);
});
test('refuses redirects and HTTP errors', async (t) => {
  for (const status of [302, 404]) {
    mockRegistry(t, status);
    await assert.rejects(download('copilot', tmpdir()), /Registry HTTP/);
    t.mock.restoreAll();
  }
});
const { install } = require('../../src/runtime/worker.cjs');
const { readdir, writeFile, mkdir, appendFile } = require('node:fs/promises');
async function sandbox(t) {
  const root = await mkdtemp(join(tmpdir(), 'runtime tests '));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}
test('checks without installing, rejects cancellation and cleans staging on failure', async (t) => {
  const root = await sandbox(t);
  const controller = new AbortController();
  assert.equal(await install(root, 'claude', false, controller.signal), null);
  await assert.rejects(
    install(root, 'copilot', true, controller.signal, async () => {
      throw Error('offline');
    }),
    /offline/,
  );
  await assert.rejects(
    install(root, 'claude', true, controller.signal, async () => {
      controller.abort();
      controller.signal.throwIfAborted();
    }),
    /abort/i,
  );
  assert.deepEqual(await readdir(root), []);
});
test('reuses the verified package offline and refuses a changed helper', async (t) => {
  const root = await sandbox(t);
  const signal = new AbortController().signal;
  const path = await install(root, 'claude', true, signal, async (name, stage) => {
    const source = await sandbox(t);
    await mkdir(join(source, 'package'));
    await writeFile(
      join(source, 'package', process.platform === 'win32' ? 'claude.exe' : 'claude'),
      'fixture',
      { mode: 0o700 },
    );
    await writeFile(join(source, 'package', 'helper'), 'helper');
    const archive = join(stage, 'fixture.tgz');
    const tar =
      process.platform === 'win32'
        ? join(process.env.SystemRoot, 'System32', 'tar.exe')
        : '/usr/bin/tar';
    require('node:child_process').execFileSync(tar, ['-czf', archive, '-C', source, 'package']);
    return { archive };
  });
  assert.equal(await install(root, 'claude', false, signal), path);
  await appendFile(join(require('node:path').dirname(path), 'helper'), 'corrupt');
  await assert.rejects(install(root, 'claude', false, signal), /cache changed/);
});
