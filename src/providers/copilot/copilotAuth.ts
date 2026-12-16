import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createRequire } from 'node:module';
import path from 'node:path';

// Env vars the CLI itself checks for an ambient token (see copilotAdapter.ts) — stripped
// here too so sign-in always produces a fresh credential in the given isolated home,
// never silently reusing one found in the host environment.
const AMBIENT_TOKEN_ENV_VARS = [
  'COPILOT_GITHUB_TOKEN',
  'GH_TOKEN',
  'GITHUB_TOKEN',
  'GITHUB_COPILOT_TOKEN',
];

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
  const env: Record<string, string | undefined> = { ...process.env, COPILOT_HOME: copilotHome };
  for (const key of AMBIENT_TOKEN_ENV_VARS) delete env[key];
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
      child.on('exit', (code) => resolve(code));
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
