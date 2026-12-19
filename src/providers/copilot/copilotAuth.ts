import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createRequire } from 'node:module';
import path from 'node:path';

// Shared by native device login and SDK inference; account paths are applied afterward.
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

function moduleRequire(): NodeRequire {
  if (typeof require === 'function') return require;
  return createRequire(path.join(process.cwd(), 'package.json'));
}

export function resolveCopilotCliLoaderPath(): string {
  return moduleRequire().resolve('@github/copilot/npm-loader.js');
}

const DEVICE_CODE_LINE = /visit (\S+) and enter code (\S+)/;
const SIGNED_IN_LINE = /Signed in successfully as (\S+)\.?/;

export interface CopilotSignInResult {
  username: string;
}

// Drives the official `copilot login --device-code` subprocess — the same flow a user
// would run themselves, not a custom OAuth client (no SIWC-equivalent protocol exists
// for Copilot). `copilotHome` must be a freshly isolated directory: this never touches
// an existing `~/.copilot` or any other account's home.
export async function performCopilotDeviceLogin(
  copilotHome: string,
  onDeviceCode: (url: string, code: string) => void,
  signal?: AbortSignal,
): Promise<CopilotSignInResult> {
  signal?.throwIfAborted();
  const env = { ...copilotEnvironment(), COPILOT_HOME: copilotHome };
  const child = spawn(process.execPath, [resolveCopilotCliLoaderPath(), 'login', '--device-code'], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const outputLines: string[] = [];
  let username: string | undefined;
  const rl = createInterface({ input: child.stdout, terminal: false });
  rl.on('line', (line) => {
    outputLines.push(line);
    const deviceCodeMatch = DEVICE_CODE_LINE.exec(line);
    if (deviceCodeMatch) onDeviceCode(deviceCodeMatch[1], deviceCodeMatch[2]);
    const signedInMatch = SIGNED_IN_LINE.exec(line);
    if (signedInMatch) username = signedInMatch[1];
  });
  const stderrChunks: Buffer[] = [];
  child.stderr.on('data', (chunk: Buffer) => stderrChunks.push(chunk));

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
    if (exitCode !== 0 || !username) {
      const detail = [...outputLines, Buffer.concat(stderrChunks).toString('utf8')]
        .filter(Boolean)
        .join('\n');
      throw new Error(
        `Copilot sign-in failed (exit ${exitCode ?? 'signal'}): ${detail || 'no output'}`,
      );
    }
    return { username };
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
}
