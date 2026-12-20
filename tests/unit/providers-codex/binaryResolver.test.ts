import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import {
  resolveCodexBinaryPath,
  resolveTargetTriple,
} from '../../../src/providers/codex/binaryResolver.ts';

test('resolveTargetTriple maps known platform/arch pairs', () => {
  assert.equal(resolveTargetTriple('darwin', 'arm64'), 'aarch64-apple-darwin');
  assert.equal(resolveTargetTriple('darwin', 'x64'), 'x86_64-apple-darwin');
  assert.equal(resolveTargetTriple('linux', 'x64'), 'x86_64-unknown-linux-musl');
  assert.equal(resolveTargetTriple('win32', 'arm64'), 'aarch64-pc-windows-msvc');
});

test('resolveTargetTriple throws for an unsupported platform/arch', () => {
  assert.throws(() => resolveTargetTriple('sunos', 'sparc'), /Unsupported platform/);
});

test('resolveCodexBinaryPath resolves a path when the platform package and binary exist', () => {
  const path = resolveCodexBinaryPath('darwin', 'arm64', {
    resolvePlatformPackageJson: () => '/fake/node_modules/@openai/codex-darwin-arm64/package.json',
    binaryExists: () => true,
  });
  assert.equal(
    path,
    join(
      '/fake/node_modules/@openai/codex-darwin-arm64',
      'vendor',
      'aarch64-apple-darwin',
      'bin',
      'codex',
    ),
  );
});

test('resolveCodexBinaryPath uses the .exe suffix on win32', () => {
  const path = resolveCodexBinaryPath('win32', 'x64', {
    resolvePlatformPackageJson: () => '/fake/node_modules/@openai/codex-win32-x64/package.json',
    binaryExists: () => true,
  });
  assert.ok(path.endsWith('codex.exe'));
});

test('resolveCodexBinaryPath throws a clear error when the optional dependency is missing', () => {
  assert.throws(
    () =>
      resolveCodexBinaryPath('darwin', 'arm64', {
        resolvePlatformPackageJson: () => {
          throw new Error('Cannot find module');
        },
        binaryExists: () => true,
      }),
    /Missing optional dependency @openai\/codex-darwin-arm64/,
  );
});

test('resolveCodexBinaryPath throws a clear error when the binary file is absent', () => {
  assert.throws(
    () =>
      resolveCodexBinaryPath('darwin', 'arm64', {
        resolvePlatformPackageJson: () =>
          '/fake/node_modules/@openai/codex-darwin-arm64/package.json',
        binaryExists: () => false,
      }),
    /Codex app-server binary not found/,
  );
});
