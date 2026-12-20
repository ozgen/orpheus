import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtemp,
  mkdir,
  writeFile,
  chmod,
  rm,
  symlink,
  realpath,
  readFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ClaudeAdapter } from '../../../src/providers/claude/claudeAdapter.ts';
import {
  assertClaudeDevelopmentAccess,
  claudeDevelopmentAvailable,
} from '../../../src/providers/claude/claudeAccess.ts';
import {
  resolveClaudeExecutable,
  createClaudeRuntimeLauncher,
  readClaudeAuthStatus,
  readClaudeVersion,
  AMBIENT_CREDENTIAL_ENV_VARS,
} from '../../../src/providers/claude/claudeRuntime.ts';

const fixture = fileURLToPath(
  new URL('../../fixtures/claude/fakeNativeClaude.ts', import.meta.url),
);

test('executable detection checks installed files and explicit paths without executing candidates', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-claude-detect-'));
  try {
    const bin = join(dir, 'bin');
    await mkdir(bin);
    const file = join(bin, process.platform === 'win32' ? 'claude.exe' : 'claude');
    await writeFile(file, 'This file must never execute');
    await chmod(file, 0o700);
    assert.equal(await resolveClaudeExecutable({ path: bin, home: dir }), file);
    assert.equal(await resolveClaudeExecutable({ executable: file }), file);
    await assert.rejects(
      resolveClaudeExecutable({ executable: 'relative/claude' }),
      /absolute path/,
    );
    await assert.rejects(resolveClaudeExecutable({ executable: dir }), /not a valid executable/);
    await assert.rejects(
      resolveClaudeExecutable({ path: '.', home: dir, platform: 'win32' }),
      /not found/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('GUI-host PATH omissions do not hide the standard native installation or pin its version symlink', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-claude-home-'));
  try {
    const bin = join(dir, '.local', 'bin');
    await mkdir(bin, { recursive: true });
    const name = process.platform === 'win32' ? 'claude.exe' : 'claude';
    const installed = join(dir, process.platform === 'win32' ? '2.1.351.exe' : '2.1.351');
    await writeFile(installed, 'Never execute');
    await chmod(installed, 0o700);
    const link = join(bin, name);
    await symlink(installed, link);
    const log: string[] = [];
    assert.equal(
      await resolveClaudeExecutable({ path: '/usr/bin:/bin', home: dir, log: (m) => log.push(m) }),
      link,
    );
    assert.ok(log.some((line) => line.includes('PATH=/usr/bin:/bin')));
    const target = await realpath(installed);
    assert.ok(log.some((line) => line.includes(`target=${target}`)));
    assert.equal(
      await resolveClaudeExecutable({ executable: `~/.local/bin/${name}`, home: dir }),
      link,
    );
    await assert.rejects(
      resolveClaudeExecutable({ executable: join(dir, 'missing'), path: bin, home: dir }),
      /no fallback/,
    );
    if (process.platform !== 'win32') {
      await chmod(installed, 0o600);
      await assert.rejects(
        resolveClaudeExecutable({ executable: link }),
        /Could not access.*EACCES/,
      );
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('version validation refuses unknown programs, unsupported versions and failed checks', async () => {
  for (const version of ['2.1.268', '2.1.351', '2.2.0', '3.0.0'])
    assert.equal(
      await readClaudeVersion('/fake/claude', async () => `${version} (Claude Code)\n`),
      `${version} (Claude Code)`,
    );
  for (const version of ['1.9.999', '2.0.999', '2.1.267'])
    await assert.rejects(
      readClaudeVersion('/fake/claude', async () => `${version} (Claude Code)`),
      /2.1.268 or later/,
    );
  for (const text of ['v22.0.0', '2.1.351', 'garbage', '2.1.351 (Claude Code)\nunknown'])
    await assert.rejects(
      readClaudeVersion('/fake/claude', async () => text),
      /did not report/,
    );
  await assert.rejects(
    readClaudeVersion('/fake/claude', async () => {
      throw new Error('Failure');
    }),
    /--version failed/,
  );
});

test('execution requires the development host; non-development launches stay blocked', () => {
  assert.equal(claudeDevelopmentAvailable(false), false);
  assert.equal(claudeDevelopmentAvailable(true), true);
  assert.throws(() => assertClaudeDevelopmentAccess(false), /extension development host/);
  assert.doesNotThrow(() => assertClaudeDevelopmentAccess(true));
  const launch = createClaudeRuntimeLauncher(() => assertClaudeDevelopmentAccess(false));
  assert.throws(
    () =>
      launch({ executable: '/must-not-execute', configDirectory: '/must-not-create', args: [] }),
    /extension development host/,
  );
});

test('the launcher strips ambient Anthropic credential/billing env vars so only the isolated account directory can authenticate', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-claude-ambient-'));
  const marker = join(dir, 'env.json');
  const script = join(dir, 'echo-env.cjs');
  await writeFile(
    script,
    `require('node:fs').writeFileSync(${JSON.stringify(marker)}, JSON.stringify(process.env));`,
  );
  const previous = Object.fromEntries(
    AMBIENT_CREDENTIAL_ENV_VARS.map((key) => [key, process.env[key]]),
  );
  for (const key of AMBIENT_CREDENTIAL_ENV_VARS) process.env[key] = 'ambient-leak';
  try {
    const launch = createClaudeRuntimeLauncher(() => {});
    const child = launch({ executable: process.execPath, configDirectory: dir, args: [script] });
    await new Promise<void>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', () => resolve());
    });
    const childEnv = JSON.parse(await readFile(marker, 'utf8')) as Record<string, string>;
    for (const key of AMBIENT_CREDENTIAL_ENV_VARS) assert.equal(key in childEnv, false);
    assert.equal(childEnv.CLAUDE_CONFIG_DIR, dir);
  } finally {
    for (const key of AMBIENT_CREDENTIAL_ENV_VARS) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
    await rm(dir, { recursive: true, force: true });
  }
});

test('real subprocess launcher exercises native status and the existing adapter only with a fake Node executable', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-claude-launch-'));
  let checks = 0;
  const guarded = createClaudeRuntimeLauncher(() => {
    checks++;
  });
  const launch: import('../../../src/providers/claude/claudeAdapter.ts').ClaudeRuntimeLauncher = (
    invocation,
  ) =>
    guarded({
      ...invocation,
      executable: process.execPath,
      args: ['--experimental-strip-types', fixture, ...invocation.args],
    });
  const handle = { executable: process.execPath, configDirectory: dir };
  const adapter = new ClaudeAdapter(launch);
  try {
    assert.deepEqual(await readClaudeAuthStatus(handle, launch), {
      authMethod: 'claude.ai',
      configDirectory: dir,
      loginExpiresAt: undefined,
    });
    for (const flag of ['--signed-out', '--invalid', '--unknown-method', '--wrong-home'])
      await assert.rejects(
        readClaudeAuthStatus(handle, (i) => launch({ ...i, args: [...i.args, flag] })),
      );
    await adapter.connect(handle);
    const first = await adapter.submitPrompt(undefined, 'normal');
    const read = async (ref: string) => {
      const events = [];
      for await (const event of adapter.streamResponse(ref)) events.push(event);
      return events;
    };
    assert.equal((await read(first.threadRef)).at(-1)?.type, 'done');
    const resumed = await adapter.submitPrompt(first.threadRef, 'hold');
    const stream = adapter.streamResponse(resumed.threadRef)[Symbol.asyncIterator]();
    assert.equal((await stream.next()).value?.type, 'delta');
    await adapter.cancel(resumed.threadRef);
    assert.equal((await stream.next()).value?.type, 'error');
    await stream.return?.();
    assert.ok(checks >= 7);
  } finally {
    await adapter.shutdown();
    await rm(dir, { recursive: true, force: true });
  }
});
