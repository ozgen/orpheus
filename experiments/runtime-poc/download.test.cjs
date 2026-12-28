const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { download } = require('./download.cjs');
const lock = require('../../package-lock.json').packages;
const manifest = require('./manifest.json');

test('all six targets pin three official archives, matching bundled versions where applicable', () => {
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
