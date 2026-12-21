import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { resolveCopilotRuntimePath } from '../../../src/providers/copilot/copilotRuntime.ts';

for (const arch of ['x64', 'arm64']) {
  for (const [platform, libc, target] of [
    ['linux', 'glibc', `linux-${arch}`],
    ['linux', 'musl', `linuxmusl-${arch}`],
    ['darwin', null, `darwin-${arch}`],
    ['win32', null, `win32-${arch}`],
  ]) {
    test(`Copilot resolves ${target} to the installed SDK runtime`, () => {
      const actual = resolveCopilotRuntimePath(platform!, arch, libc, {
        resolvePackageJson: (name) => {
          assert.equal(name, `@microsoft/copilot-sdk-${target}`);
          return join('installed', 'package.json');
        },
        binaryExists: () => true,
      });
      assert.equal(
        actual,
        join(
          'installed',
          'prebuilds',
          target!,
          platform === 'win32' ? 'copilot-runtime.exe' : 'copilot-runtime',
        ),
      );
    });
  }
}

test('Copilot runtime resolution rejects unknown platforms, libc and missing files', () => {
  const deps = {
    resolvePackageJson: () => join('installed', 'package.json'),
    binaryExists: () => true,
  };
  for (const [platform, arch, libc] of [
    ['freebsd', 'x64', null],
    ['linux', 'ia32', 'glibc'],
    ['linux', 'x64', null],
  ])
    assert.throws(
      () => resolveCopilotRuntimePath(platform!, arch!, libc, deps),
      /Unsupported platform|Cannot determine Linux libc/,
    );
  assert.throws(
    () =>
      resolveCopilotRuntimePath('linux', 'x64', 'glibc', {
        ...deps,
        resolvePackageJson: () => {
          throw new Error('not installed');
        },
      }),
    /Missing optional dependency @microsoft\/copilot-sdk-linux-x64/,
  );
  assert.throws(
    () =>
      resolveCopilotRuntimePath('linux', 'x64', 'glibc', { ...deps, binaryExists: () => false }),
    /Copilot runtime binary not found/,
  );
  assert.throws(
    () =>
      resolveCopilotRuntimePath('linux', 'x64', 'glibc', {
        ...deps,
        binaryExists: (name) => !name.endsWith('runtime.node'),
      }),
    /Copilot runtime library not found/,
  );
});
