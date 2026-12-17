import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  antigravityEnvironment,
  antigravityExecutableCandidates,
  resolveAntigravityExecutable,
  parseAntigravityModels,
  parseAntigravityQuota,
  prepareAntigravityProfile,
} from '../../../src/providers/antigravity/antigravityRuntime.ts';

test('native OS environment is retained while ambient API, ADC and runtime overrides are removed', () => {
  const source = {
    HOME: '/native',
    USERPROFILE: 'C:\\Users\\Native',
    Path: 'C:\\Programs',
    SystemRoot: 'C:\\Windows',
    LOCALAPPDATA: 'C:\\Local',
    DBUS_SESSION_BUS_ADDRESS: 'unix:path=/native/bus',
    XDG_RUNTIME_DIR: '/native/run',
    GOOGLE_API_KEY: 'secret',
    google_application_credentials: 'secret',
    GEMINI_API_KEY: 'secret',
    AGY_SETTINGS: 'unsafe',
    NODE_OPTIONS: 'unsafe',
  };
  const windows = antigravityEnvironment(source, 'win32');
  assert.equal(windows.HOME, '/native');
  assert.equal(windows.PATH, source.Path);
  assert.equal(windows.SystemRoot, source.SystemRoot);
  assert.equal(windows.USERPROFILE, source.USERPROFILE);
  assert.equal(Object.keys(windows).filter((key) => key.toLowerCase() === 'path').length, 1);
  const linux = antigravityEnvironment(source, 'linux');
  assert.equal(linux.DBUS_SESSION_BUS_ADDRESS, source.DBUS_SESSION_BUS_ADDRESS);
  assert.equal(linux.XDG_RUNTIME_DIR, source.XDG_RUNTIME_DIR);
  for (const env of [windows, linux, antigravityEnvironment(source, 'darwin')]) {
    for (const key of [
      'GOOGLE_API_KEY',
      'google_application_credentials',
      'GEMINI_API_KEY',
      'AGY_SETTINGS',
      'NODE_OPTIONS',
    ])
      assert.equal(env[key], undefined);
  }
});

test('executable discovery handles native paths, spaces and explicit paths without a relative PATH fallback', async () => {
  assert.deepEqual(
    antigravityExecutableCandidates(
      undefined,
      { PATH: '/opt/My Tools:.:/usr/bin' },
      'linux',
      '/home/user',
    ),
    ['/opt/My Tools/agy', '/usr/bin/agy', '/home/user/.local/bin/agy'],
  );
  assert.deepEqual(
    antigravityExecutableCandidates(
      undefined,
      { PATH: 'C:\\Tools;.;D:\\My Tools', LOCALAPPDATA: 'C:\\Users\\A B\\AppData\\Local' },
      'win32',
      'C:\\Users\\A B',
    ),
    [
      'C:\\Tools\\agy.exe',
      'D:\\My Tools\\agy.exe',
      'C:\\Users\\A B\\AppData\\Local\\agy\\bin\\agy.exe',
    ],
  );
  assert.deepEqual(
    antigravityExecutableCandidates('~/tools/agy', {}, 'darwin', '/Users/Some Name'),
    ['/Users/Some Name/tools/agy'],
  );
  assert.throws(() => antigravityExecutableCandidates('C:agy.exe', {}, 'win32'), /absolute/);
  assert.throws(() => antigravityExecutableCandidates('\\agy.exe', {}, 'win32'), /absolute/);
  await assert.rejects(
    resolveAntigravityExecutable(join(tmpdir(), 'nonexistent-orpheus-agy')),
    /no fallback/,
  );
});

test('models and quota use observed runtime formats; malformed quota is never trusted', () => {
  assert.deepEqual(
    parseAntigravityModels(
      'Fetching available models...\r\ngemini-4-hydrogen-high\tGemini 4 High\r\n',
    ),
    [{ id: 'gemini-4-hydrogen-high', displayName: 'Gemini 4 High' }],
  );
  assert.throws(() => parseAntigravityModels('Unexpected output'), /unverified/);
  const quota = (remaining: unknown) =>
    JSON.stringify({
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
                  remaining_fraction: remaining,
                  reset_time: '2026-12-24T11:45:54Z',
                },
              ],
            },
          ],
        },
      },
    });
  assert.equal(parseAntigravityQuota(quota(0.75)).buckets[0].primary?.remainingPercent, 75);
  assert.equal(parseAntigravityQuota(quota(0)).buckets[0].primary?.remainingPercent, 0);
  for (const value of [-1, 2, null, '1'])
    assert.throws(() => parseAntigravityQuota(quota(value)), /unverified/);
  assert.throws(() => parseAntigravityQuota('{}'), /unavailable/);
});

test('Orpheus owns only its profile files and rejects modified settings or global customizations', async () => {
  const home = await mkdtemp(join(tmpdir(), 'orpheus-agy-policy-'));
  const old = process.env.HOME,
    oldProfile = process.env.USERPROFILE;
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  try {
    const cwd = join(home, 'conversation');
    const profile = await prepareAntigravityProfile(join(home, 'data'), cwd);
    assert.equal(await prepareAntigravityProfile(join(home, 'data'), cwd), profile);
    await writeFile(
      join(home, '.gemini', profile, 'cli', 'settings.json'),
      '{"useG1Credits":true}',
    );
    await assert.rejects(prepareAntigravityProfile(join(home, 'data'), cwd), /profile changed/);
    await mkdir(join(home, '.gemini', 'config'), { recursive: true });
    await writeFile(join(home, '.gemini', 'config', 'hooks.json'), 'do not execute or inspect');
    await assert.rejects(
      prepareAntigravityProfile(join(home, 'other')),
      /does not support native hooks/,
    );
  } finally {
    if (old === undefined) delete process.env.HOME;
    else process.env.HOME = old;
    if (oldProfile === undefined) delete process.env.USERPROFILE;
    else process.env.USERPROFILE = oldProfile;
    await rm(home, { recursive: true, force: true });
  }
});
