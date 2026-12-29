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

const { cleanup, directory, reserve } = require('../../src/runtime/retirement.cjs');
const { fingerprint, prepare } = require('../../src/runtime/worker.cjs');
const { target } = require('../../src/runtime/download.cjs');
const { existsSync } = require('node:fs');
const { readFile } = require('node:fs/promises');

async function cached(root, provider, version) {
  const entry = { ...manifest[target][provider] };
  if (version) entry.version = version;
  const dir = join(root, directory(provider, entry));
  const pkg = join(dir, 'package');
  const bin = provider === 'codex' ? join(pkg, 'vendor', 'fixture', 'bin') : pkg;
  await mkdir(bin, { recursive: true });
  await writeFile(join(bin, provider + (process.platform === 'win32' ? '.exe' : '')), 'fixture', {
    mode: 0o700,
  });
  await writeFile(join(dir, 'managed.json'), JSON.stringify(entry));
  await writeFile(join(dir, 'checksum'), await fingerprint(pkg, new AbortController().signal));
  return dir;
}

for (const provider of ['codex', 'claude', 'copilot']) {
  test(
    provider + ' keeps the old CLI through verification, active hosts and orphaned processes',
    async (t) => {
      const root = await sandbox(t);
      const signal = new AbortController().signal;
      const old = await cached(root, provider, '0.0.1');
      const current = await cached(root, provider);
      const future = await cached(root, provider, '99.0.1');
      const other = await cached(root, provider === 'codex' ? 'claude' : 'codex', '0.0.1');
      const credentials = join(root, 'isolated-account');
      await writeFile(credentials, 'unchanged');
      await reserve(old, process.pid);
      assert.ok((await prepare(root, provider, 'check', signal, process.pid)).path);
      assert.ok(existsSync(old));
      const sweep = (active) => cleanup(root, provider, fingerprint, signal, async () => active);
      assert.equal(await sweep(false), true);
      assert.ok(existsSync(old));
      await rm(join(old, 'use-' + process.pid));
      assert.equal(await sweep(true), true);
      assert.ok(existsSync(old));
      await Promise.all([sweep(false), sweep(false)]);
      assert.ok(!existsSync(old));
      for (const dir of [current, other, future]) assert.ok(existsSync(dir));
      assert.equal(await readFile(credentials, 'utf8'), 'unchanged');
    },
  );
}

test('retirement excludes a concurrent launch and keeps unknown and modified caches', async (t) => {
  const root = await sandbox(t);
  const signal = new AbortController().signal;
  await cached(root, 'claude');
  const changed = await cached(root, 'claude', '0.0.1');
  const unknown = await cached(root, 'claude', '0.0.2');
  const extra = await cached(root, 'claude', '0.0.3');
  await rm(join(unknown, 'managed.json'));
  await writeFile(join(changed, 'package', 'modified'), 'unexpected');
  await writeFile(join(extra, 'user-data'), 'unexpected');
  let guarded = false;
  await cleanup(root, 'claude', fingerprint, signal, async (dir) => {
    await assert.rejects(reserve(dir, process.pid), /update in progress/);
    guarded = true;
    return false;
  });
  assert.equal(guarded, true);
  for (const dir of [changed, unknown, extra]) assert.ok(existsSync(dir));
});

test('two simultaneous installations converge on the same verified package', async (t) => {
  const root = await sandbox(t);
  const signal = new AbortController().signal;
  const source = await sandbox(t);
  await mkdir(join(source, 'package'));
  await writeFile(
    join(source, 'package', process.platform === 'win32' ? 'claude.exe' : 'claude'),
    'fixture',
    { mode: 0o700 },
  );
  const tar =
    process.platform === 'win32'
      ? join(process.env.SystemRoot, 'System32', 'tar.exe')
      : '/usr/bin/tar';
  const fetch = async (name, stage) => {
    const archive = join(stage, 'fixture.tgz');
    require('node:child_process').execFileSync(tar, ['-czf', archive, '-C', source, 'package']);
    return { archive };
  };
  const [a, b] = await Promise.all([
    install(root, 'claude', true, signal, fetch),
    install(root, 'claude', true, signal, fetch),
  ]);
  assert.equal(a, b);
  assert.deepEqual(await readdir(root), [directory('claude')]);
});
