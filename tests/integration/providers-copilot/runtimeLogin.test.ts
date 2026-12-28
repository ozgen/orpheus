import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { tmpdir } from 'node:os';
import { CopilotAdapterRegistry } from '../../../src/providers/copilot/copilotAdapterRegistry.ts';
import { CopilotAdapter } from '../../../src/providers/copilot/copilotAdapter.ts';

test('runtime refusal leaves existing Copilot credentials intact and cleans only a fresh home', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'copilot runtime '));
  t.after(() => rm(root, { recursive: true, force: true }));
  const reject = async () => {
    throw Error('download cancelled');
  };
  const registry = new CopilotAdapterRegistry(root, undefined, undefined, undefined, reject);
  const unexpected = () => assert.fail('no device code expected');
  await assert.rejects(registry.signIn('fresh', unexpected), /download cancelled/);
  await assert.rejects(stat(join(root, 'fresh')), { code: 'ENOENT' });
  const adapter = new CopilotAdapter(undefined, undefined, undefined, reject);
  await assert.rejects(adapter.connect({ copilotHome: root }), /download cancelled/);
  assert.equal(adapter.isConnected, false);
  const home = await mkdtemp(join(root, 'existing'));
  await writeFile(join(home, 'fixture'), 'existing login');
  await assert.rejects(registry.signIn(basename(home), unexpected), { code: 'EEXIST' });
  assert.equal(await readFile(join(home, 'fixture'), 'utf8'), 'existing login');
});

test(
  'device login uses the selected executable and isolated account home and keeps codes out of errors',
  { skip: process.platform === 'win32' && 'POSIX executable fixture' },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'copilot login '));
    t.after(() => rm(root, { recursive: true, force: true }));
    const bin = join(root, 'fake copilot');
    await writeFile(
      bin,
      `#!/bin/sh
test "$1" = login && test "$2" = --device-code || exit 3
echo 'visit https://example.invalid and enter code FAKE-CODE'
case "$COPILOT_HOME" in
  */second) exit 1 ;;
esac
echo fixture > "$COPILOT_HOME/session"
echo "Signed in successfully as tester"
`,
      { mode: 0o700 },
    );
    const registry = new CopilotAdapterRegistry(
      root,
      undefined,
      undefined,
      undefined,
      async () => bin,
    );
    const codes: string[][] = [];
    const result = await registry.signIn('first', (...args) => codes.push(args));
    assert.equal(result.username, 'tester');
    assert.deepEqual(codes, [['https://example.invalid', 'FAKE-CODE']]);
    await assert.rejects(
      registry.signIn('second', () => {}),
      (e: Error) => {
        assert.match(e.message, /Copilot sign-in failed/);
        assert.doesNotMatch(e.message, /FAKE-CODE/);
        return true;
      },
    );
    assert.equal((await readFile(join(root, 'first', 'session'), 'utf8')).trim(), 'fixture');
    await assert.rejects(stat(join(root, 'second')), { code: 'ENOENT' });
  },
);
