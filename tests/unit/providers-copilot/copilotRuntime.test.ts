import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { resolveCopilotCliBinaryPath } from '../../../src/providers/copilot/copilotRuntime.ts';

for (const arch of ['x64', 'arm64']) {
  for (const [platform, libc, target] of [
    ['linux', 'glibc', `linux-${arch}`],
    ['linux', 'musl', `linuxmusl-${arch}`],
    ['darwin', null, `darwin-${arch}`],
    ['win32', null, `win32-${arch}`],
  ]) {
    test(`Copilot resolves ${target} to the installed CLI binary`, () => {
      const actual = resolveCopilotCliBinaryPath(platform!, arch, libc, {
        resolveBinary: (name) => {
          assert.equal(name, `@github/copilot-${target}`);
          return join('installed', platform === 'win32' ? 'copilot.exe' : 'copilot');
        },
        binaryExists: () => true,
      });
      assert.equal(actual, join('installed', platform === 'win32' ? 'copilot.exe' : 'copilot'));
    });
  }
}

test('Copilot CLI binary resolution rejects unknown platforms, libc and missing files', () => {
  const deps = {
    resolveBinary: () => join('installed', 'copilot'),
    binaryExists: () => true,
  };
  for (const [platform, arch, libc] of [
    ['freebsd', 'x64', null],
    ['linux', 'ia32', 'glibc'],
    ['linux', 'x64', null],
  ])
    assert.throws(
      () => resolveCopilotCliBinaryPath(platform!, arch!, libc, deps),
      /Unsupported platform|Cannot determine Linux libc/,
    );
  assert.throws(
    () =>
      resolveCopilotCliBinaryPath('linux', 'x64', 'glibc', {
        ...deps,
        resolveBinary: () => {
          throw new Error('not installed');
        },
      }),
    /Missing optional dependency @github\/copilot-linux-x64/,
  );
  assert.throws(
    () =>
      resolveCopilotCliBinaryPath('linux', 'x64', 'glibc', { ...deps, binaryExists: () => false }),
    /Copilot CLI binary not found/,
  );
});
