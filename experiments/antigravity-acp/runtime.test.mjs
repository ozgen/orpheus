import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  nativeEnvironment,
  executableCandidates,
  resolveExecutable,
  windowsTermination,
  stopRuntime,
  confirmedQuota,
} from './runtime.mjs';

test('native quota admission accepts the observed structured payload and rejects missing, exhausted or API-only access', () => {
  const quota = {
    status: 'SUCCESS',
    command: {
      name: 'usage',
      data: {
        groups: [
          {
            name: 'Gemini Models',
            buckets: [
              {
                id: 'gemini-weekly',
                window: 'weekly',
                remaining_fraction: 0.97,
                reset_time: '2026-12-24T11:45:16Z',
              },
            ],
          },
        ],
      },
    },
  };
  const oauth = 'Signed in (Google OAuth).';
  assert.deepEqual(confirmedQuota(oauth, JSON.stringify(quota)), quota.command.data.groups);
  assert.throws(() => confirmedQuota('API key', JSON.stringify(quota)), /Google OAuth/);
  assert.throws(() => confirmedQuota(oauth, '{}'), /not confirmed/);
  assert.throws(() => confirmedQuota(oauth, '{'), SyntaxError);
  for (const remaining of [0, -1, 2, null, '97%']) {
    const changed = structuredClone(quota);
    changed.command.data.groups[0].buckets[0].remaining_fraction = remaining;
    assert.throws(() => confirmedQuota(oauth, JSON.stringify(changed)), /unverified shape/);
  }
  const empty = structuredClone(quota);
  empty.command.data.groups[0].buckets = [];
  assert.throws(() => confirmedQuota(oauth, JSON.stringify(empty)), /unavailable/);
});

test('Ubuntu native keyring session survives while API and ADC overrides do not', () => {
  const source = {
    HOME: '/home/user',
    PATH: '/home/user/.local/bin:/usr/bin',
    DBUS_SESSION_BUS_ADDRESS: 'unix:path=/run/user/1000/bus',
    XDG_RUNTIME_DIR: '/run/user/1000',
    XDG_CONFIG_HOME: '/home/user/.config',
    GEMINI_API_KEY: 'non-secret-test',
    GOOGLE_APPLICATION_CREDENTIALS: '/unused',
    GOOGLE_GENAI_USE_VERTEXAI: 'true',
    GOOGLE_CLOUD_PROJECT: 'unused',
    AGY_ADC_AUTH: 'true',
    JETSKI_OAUTH_TOKEN: 'non-secret-test',
  };
  const env = nativeEnvironment(source, 'linux');
  assert.equal(env.HOME, source.HOME);
  assert.equal(env.PATH, source.PATH);
  assert.equal(env.DBUS_SESSION_BUS_ADDRESS, source.DBUS_SESSION_BUS_ADDRESS);
  assert.equal(env.XDG_RUNTIME_DIR, source.XDG_RUNTIME_DIR);
  assert.equal(env.XDG_CONFIG_HOME, source.XDG_CONFIG_HOME);
  for (const key of [
    'GEMINI_API_KEY',
    'GOOGLE_APPLICATION_CREDENTIALS',
    'GOOGLE_GENAI_USE_VERTEXAI',
    'GOOGLE_CLOUD_PROJECT',
    'AGY_ADC_AUTH',
    'JETSKI_OAUTH_TOKEN',
  ]) {
    assert.equal(env[key], undefined);
  }
});

test('Windows native environment normalizes casing and excludes mixed-case credential variables', () => {
  const env = nativeEnvironment(
    {
      Path: 'C:\\User Tools;C:\\Windows\\System32',
      PATH: 'C:\\Canonical',
      systemroot: 'C:\\Windows',
      userprofile: 'C:\\Users\\Test User',
      localappdata: 'C:\\Users\\Test User\\AppData\\Local',
      appdata: 'C:\\Users\\Test User\\AppData\\Roaming',
      Gemini_Api_Key: 'non-secret-test',
      Google_Application_Credentials: 'unused',
    },
    'win32',
  );
  assert.equal(env.PATH, 'C:\\Canonical');
  assert.equal(Object.keys(env).filter((key) => key.toLowerCase() === 'path').length, 1);
  assert.equal(env.SystemRoot, 'C:\\Windows');
  assert.equal(env.USERPROFILE, 'C:\\Users\\Test User');
  assert.ok(env.LOCALAPPDATA && env.APPDATA);
  assert.equal(
    Object.keys(env).some((key) => /gemini|google/i.test(key)),
    false,
  );
});

test('macOS environment preserves native paths and identity without importing API credentials', () => {
  const source = {
    HOME: '/Users/test',
    PATH: '/opt/homebrew/bin:/usr/bin',
    TMPDIR: '/var/folders/test',
    __CF_USER_TEXT_ENCODING: 'test',
    GEMINI_API_KEY: 'non-secret-test',
  };
  const env = nativeEnvironment(source, 'darwin');
  assert.equal(env.HOME, source.HOME);
  assert.equal(env.PATH, source.PATH);
  assert.equal(env.TMPDIR, source.TMPDIR);
  assert.equal(env.__CF_USER_TEXT_ENCODING, source.__CF_USER_TEXT_ENCODING);
  assert.equal(env.GEMINI_API_KEY, undefined);
});

test('platform-native executable candidates exclude relative PATH entries and preserve spaces', () => {
  assert.deepEqual(
    executableCandidates(
      undefined,
      { PATH: '.:/opt/User Tools:/usr/bin' },
      'darwin',
      '/Users/test',
    ),
    ['/opt/User Tools/agy', '/usr/bin/agy', '/Users/test/.local/bin/agy'],
  );
  assert.deepEqual(
    executableCandidates(
      undefined,
      {
        PATH: '.;/relative;C:\\User Tools;C:\\Windows\\System32',
        LOCALAPPDATA: 'C:\\Users\\Test User\\AppData\\Local',
      },
      'win32',
      'C:\\Users\\Test User',
    ),
    [
      'C:\\User Tools\\agy.exe',
      'C:\\Windows\\System32\\agy.exe',
      'C:\\Users\\Test User\\AppData\\Local\\agy\\bin\\agy.exe',
    ],
  );
  assert.deepEqual(executableCandidates('~/tools/agy', {}, 'linux', '/home/test'), [
    '/home/test/tools/agy',
  ]);
  assert.throws(
    () => executableCandidates('relative/agy', {}, 'linux', '/home/test'),
    /absolute path/,
  );
  assert.throws(
    () => executableCandidates('\\relative\\agy.exe', {}, 'win32', 'C:\\Users\\Test'),
    /absolute path/,
  );
  assert.deepEqual(
    executableCandidates('\\\\server\\share\\Tools Ω\\agy.exe', {}, 'win32', 'C:\\Users\\Test'),
    ['\\\\server\\share\\Tools Ω\\agy.exe'],
  );
});

test('configured paths are validated without executing files or falling back to PATH', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'orpheus-agy-resolver-'));
  try {
    const bin = join(directory, 'Tools Ω with spaces');
    await mkdir(bin);
    const executable = join(bin, process.platform === 'win32' ? 'agy.exe' : 'agy');
    await writeFile(executable, 'Never execute this discovery fixture', { mode: 0o700 });
    assert.equal(await resolveExecutable(executable, {}), executable);
    await assert.rejects(
      resolveExecutable(join(directory, 'missing'), { PATH: bin }),
      /no fallback/,
    );
    await assert.rejects(resolveExecutable(directory, {}), /no fallback/);
    if (process.platform === 'win32') {
      const wrapper = join(bin, 'agy.cmd');
      await writeFile(wrapper, 'Never execute this wrapper');
      await assert.rejects(resolveExecutable(wrapper, { PATH: bin }), /no fallback/);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('Windows cleanup addresses a PID tree through the native system executable without a shell', () => {
  assert.deepEqual(windowsTermination(1234, { SystemRoot: 'C:\\Windows' }), {
    executable: 'C:\\Windows\\System32\\taskkill.exe',
    args: ['/PID', '1234', '/T', '/F'],
  });
  assert.throws(() => windowsTermination(0, { SystemRoot: 'C:\\Windows' }), /Invalid runtime PID/);
  assert.throws(() => windowsTermination(1234, {}), /SystemRoot/);
  assert.throws(() => windowsTermination(1234, { SystemRoot: '\\Windows' }), /SystemRoot/);
});

test(
  'POSIX runtime teardown terminates a real detached process',
  { skip: process.platform === 'win32' },
  async () => {
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      detached: true,
      stdio: 'ignore',
    });
    await once(child, 'spawn');
    const closed = once(child, 'close');
    try {
      stopRuntime(child, nativeEnvironment());
      const [code, signal] = await closed;
      assert.equal(code, null);
      assert.equal(signal, 'SIGKILL');
    } finally {
      stopRuntime(child, nativeEnvironment());
    }
  },
);
