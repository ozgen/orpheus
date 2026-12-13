import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, mkdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

test('the CJS bundle resolves the npm-managed executable without import.meta', async () => {
  const base = join(process.cwd(), 'dist');
  await mkdir(base, { recursive: true });
  const dir = await mkdtemp(join(base, 'resolver-test-'));
  try {
    const bundle = join(dir, 'resolver.cjs');
    const result = await build({
      entryPoints: ['src/providers/codex/binaryResolver.ts'],
      outfile: bundle,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      logLevel: 'silent',
    });
    assert.deepEqual(result.warnings, []);
    const binary = execFileSync(
      process.execPath,
      [
        '-e',
        'process.stdout.write(require(process.argv[1]).resolveCodexBinaryPathForCurrentPlatform())',
        bundle,
      ],
      { encoding: 'utf8' },
    );
    const info = await stat(binary);
    assert.equal(info.isFile(), true);
    if (process.platform !== 'win32') assert.ok(info.mode & 0o111);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
