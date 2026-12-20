#!/usr/bin/env node
// Resolves test files with Node's own glob so test runs don't depend on the
// invoking shell expanding `**` (npm on Windows runs scripts via cmd.exe,
// which does not glob-expand arguments at all).
import { globSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const files = globSync(['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts']).sort();

const extraArgs = process.argv.slice(2);

const result = spawnSync(
  process.execPath,
  ['--experimental-strip-types', '--test', ...extraArgs, ...files],
  { stdio: 'inherit' },
);

process.exit(result.status ?? 1);
