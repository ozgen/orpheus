import * as childProcess from 'node:child_process';
import { promisify } from 'node:util';

// Test scripts are launched by Node on every OS, including Windows without shebang support.
export function nodeExecutableModules(executable: string): Record<string, unknown> {
  const command = (file: string, args: string[]) =>
    file === executable ? [process.execPath, [file, ...args]] : [file, args];
  const execFile = (file: string, args: string[], ...rest: unknown[]) =>
    Reflect.apply(childProcess.execFile, childProcess, [...command(file, args), ...rest]);
  Object.defineProperty(execFile, promisify.custom, {
    value: (file: string, args: string[], ...rest: unknown[]) =>
      Reflect.apply(promisify(childProcess.execFile), childProcess, [
        ...command(file, args),
        ...rest,
      ]),
  });
  return {
    'node:child_process': {
      ...childProcess,
      execFile,
      spawn: (file: string, args: string[], ...rest: unknown[]) =>
        Reflect.apply(childProcess.spawn, childProcess, [...command(file, args), ...rest]),
    },
  };
}
