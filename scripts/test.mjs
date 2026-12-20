#!/usr/bin/env node

// Resolve test files independently of shell glob expansion.
import { globSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const files = globSync(['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts']).sort();

if (files.length === 0) {
  console.error('No test files found.');
  process.exit(1);
}

const extraArgs = process.argv.slice(2);

console.log(`Running ${files.length} test files on ${process.platform} (${process.version}).`);

const result = spawnSync(
  process.execPath,
  ['--experimental-strip-types', '--test', '--test-timeout=60000', ...extraArgs, ...files],
  { stdio: 'inherit' },
);

if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}

process.exit(result.status ?? 1);
