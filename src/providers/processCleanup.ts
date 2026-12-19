import { execFile, type ChildProcess } from 'node:child_process';
import { win32 } from 'node:path';

export async function stopProviderProcess(
  child: ChildProcess,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  if (!child.pid) return;
  const closed =
    child.exitCode !== null || child.signalCode !== null
      ? Promise.resolve()
      : new Promise<void>((resolve) => child.once('close', () => resolve()));
  if (process.platform === 'win32') {
    if (child.exitCode !== null || child.signalCode !== null)
      throw new Error('Cannot verify Windows descendants after runtime exit');
    const root = env.SystemRoot ?? env.WINDIR;
    if (!root || !win32.isAbsolute(root))
      throw new Error('Native Windows SystemRoot is required for cleanup');
    await new Promise<void>((resolve, reject) =>
      execFile(
        win32.join(root, 'System32', 'taskkill.exe'),
        ['/PID', String(child.pid), '/T', '/F'],
        { env, windowsHide: true, timeout: 5000 },
        (error) => (error ? reject(error) : resolve()),
      ),
    );
  } else {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
    }
  }
  await closed;
}
