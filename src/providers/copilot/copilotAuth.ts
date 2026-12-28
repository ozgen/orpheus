import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { resolveCopilotCliBinaryPathForCurrentPlatform } from './copilotRuntime.ts';

const AMBIENT_TOKEN_ENV_VARS = [
  'COPILOT_GITHUB_TOKEN',
  'GH_TOKEN',
  'GITHUB_TOKEN',
  'GITHUB_COPILOT_TOKEN',
];

export function copilotEnvironment(
  source: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of Object.keys(source).sort()) {
    const name = key.toUpperCase();
    if (AMBIENT_TOKEN_ENV_VARS.includes(name) || name === 'COPILOT_HOME') continue;
    const target = platform === 'win32' ? name : key;
    if (!(target in env)) env[target] = source[key];
  }
  return env;
}

const DEVICE_CODE_LINE = /visit (\S+) and enter code (\S+)/;
const SIGNED_IN_LINE = /Signed in successfully as (\S+)\.?/;

export interface CopilotSignInResult {
  username: string;
}

// Device login must use a fresh, isolated account home.
export async function performCopilotDeviceLogin(
  copilotHome: string,
  onDeviceCode: (url: string, code: string) => void,
  signal?: AbortSignal,
  executable = resolveCopilotCliBinaryPathForCurrentPlatform(),
): Promise<CopilotSignInResult> {
  signal?.throwIfAborted();
  const env = { ...copilotEnvironment(), COPILOT_HOME: copilotHome };
  const child = spawn(executable, ['login', '--device-code'], {
    windowsHide: true,
    env,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  let username: string | undefined;
  const rl = createInterface({ input: child.stdout, terminal: false });
  rl.on('line', (line) => {
    const deviceCodeMatch = DEVICE_CODE_LINE.exec(line);
    if (deviceCodeMatch) onDeviceCode(deviceCodeMatch[1], deviceCodeMatch[2]);
    const signedInMatch = SIGNED_IN_LINE.exec(line);
    if (signedInMatch) username = signedInMatch[1];
  });
  const onAbort = (): void => {
    child.kill();
  };
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const exitCode = await new Promise<number | null>((resolve, reject) => {
      child.on('error', reject);
      child.on('close', (code) => resolve(code));
    });
    signal?.throwIfAborted();
    // Provider output can contain the single-use device code.
    if (exitCode !== 0 || !username)
      throw new Error(
        `Copilot sign-in failed (exit ${exitCode ?? 'signal'}). Retry device sign-in.`,
      );
    return { username };
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
}
