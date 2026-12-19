import { spawn } from 'node:child_process';
import { ExecutionOwnership } from '../../../src/storage/executionOwnership.ts';
const owner = ExecutionOwnership.acquire(process.argv[2], process.argv[3]);
if (!owner) process.exit(2);
if (process.argv[4] === 'survivor') {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
  process.stdout.write(`${child.pid}\n`);
} else process.stdout.write('owned\n');
process.stdin.resume();
process.stdin.on('data', () => {
  void owner.close().then(() => process.exit(0));
});
