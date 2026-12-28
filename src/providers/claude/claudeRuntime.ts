import { access, realpath, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { delimiter, isAbsolute, join, normalize } from 'node:path';
import { homedir } from 'node:os';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import type { ClaudeAccountHandle, ClaudeRuntimeLauncher } from './claudeAdapter.ts';

export class ClaudeNotInstalled extends Error {}
export async function resolveClaudeExecutable(
  options: {
    executable?: string;
    path?: string;
    home?: string;
    platform?: NodeJS.Platform;
    log?(message: string): void;
  } = {},
): Promise<string> {
  const platform = options.platform ?? process.platform;
  const name = platform === 'win32' ? 'claude.exe' : 'claude';
  const home = options.home ?? homedir();
  const configured = options.executable?.startsWith('~/')
    ? join(home, options.executable.slice(2))
    : options.executable;
  if (configured && !isAbsolute(configured))
    throw new Error('Select the absolute path to the user-installed Claude Code executable');
  const candidates = configured
    ? [configured]
    : [
        ...(options.path ?? process.env.PATH ?? '')
          .split(delimiter)
          .filter((dir) => isAbsolute(dir))
          .map((dir) => join(dir, name)),
        join(home, '.local', 'bin', name),
        ...(platform === 'darwin' ? ['/opt/homebrew/bin/claude', '/usr/local/bin/claude'] : []),
      ];
  options.log?.(
    `[claude] extension host home=${home} PATH=${options.path ?? process.env.PATH ?? ''}`,
  );
  const failures: string[] = [];
  for (const candidate of new Set(candidates)) {
    try {
      const path = await realpath(candidate);
      if (platform === 'win32' && !path.toLowerCase().endsWith('.exe')) continue;
      if (!(await stat(path)).isFile()) continue;
      await access(path, constants.X_OK);
      options.log?.(`[claude] executable=${candidate} target=${path}`);
      return normalize(candidate);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? 'unknown';
      options.log?.(`[claude] ${candidate}: ${code}`);
      if (code !== 'ENOENT' && code !== 'ENOTDIR') failures.push(`${candidate}: ${code}`);
    }
  }
  if (failures.length)
    throw new Error(`Could not access Claude Code executable (${failures.join('; ')})`);
  const Failure = configured ? Error : ClaudeNotInstalled;
  throw new Failure(
    configured
      ? 'Configured Claude Code executable is not a valid executable file. Check orpheus.claudeExecutablePath; no fallback was used.'
      : 'Claude Code was not found in the extension host PATH or standard installation locations, including ~/.local/bin/claude. If already installed, set orpheus.claudeExecutablePath to its native executable. Otherwise install Claude Code separately. Windows .cmd wrappers are unsupported.',
  );
}

export async function readClaudeVersion(
  executable: string,
  run: (executable: string) => Promise<string> = async (file) =>
    (await promisify(execFile)(file, ['--version'], { timeout: 10_000 })).stdout,
): Promise<string> {
  if (!isAbsolute(executable)) throw new Error('Claude executable must be an absolute path');
  let output: string;
  try {
    output = (await run(executable)).trim();
  } catch {
    throw new Error('Claude Code --version failed; check the configured executable');
  }
  const match = /^(\d+)\.(\d+)\.(\d+) \(Claude Code\)$/.exec(output);
  if (!match) throw new Error('The selected executable did not report a Claude Code version');
  const [, major, minor, patch] = match.map(Number);
  if (major < 2 || (major === 2 && (minor < 1 || (minor === 1 && patch < 268))))
    throw new Error('Claude Code 2.1.268 or later is required for account-directory verification');
  return output;
}

// Env vars the Claude CLI itself ranks above directory-backed subscription login, in
// precedence order (see https://code.claude.com/docs/en/authentication#authentication-precedence).
// ANTHROPIC_API_KEY in particular is always used over subscription login in print mode (-p),
// which this adapter always uses. Stripped on every spawn so a connected account can only ever
// use its own isolated CLAUDE_CONFIG_DIR subscription login, never an ambient credential or
// billing backend inherited from the host environment.
export const AMBIENT_CREDENTIAL_ENV_VARS = [
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_BASE_URL',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'ANTHROPIC_PROFILE',
  'ANTHROPIC_FEDERATION_RULE_ID',
  'ANTHROPIC_ORGANIZATION_ID',
  'ANTHROPIC_IDENTITY_TOKEN_FILE',
];

export function claudeEnvironment(
  configDirectory: string,
  source: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of Object.keys(source).sort()) {
    const name = key.toUpperCase();
    if (AMBIENT_CREDENTIAL_ENV_VARS.includes(name) || name === 'CLAUDE_CONFIG_DIR') continue;
    const target = platform === 'win32' ? name : key;
    if (!(target in env)) env[target] = source[key];
  }
  env.CLAUDE_CONFIG_DIR = configDirectory;
  return env;
}

export function createClaudeRuntimeLauncher(checkAccess: () => void): ClaudeRuntimeLauncher {
  return (invocation) => {
    checkAccess();
    if (!isAbsolute(invocation.executable))
      throw new Error('Claude executable must be an absolute path');
    return spawn(invocation.executable, invocation.args, {
      cwd: invocation.cwd,
      env: claudeEnvironment(invocation.configDirectory),
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: false,
    });
  };
}

export interface ClaudeAuthStatus {
  authMethod: string;
  configDirectory: string;
  // ISO-8601 upper bound on the stored login's remaining validity, or undefined if unknown.
  loginExpiresAt?: string;
}

export class ClaudeAuthenticationRequiredError extends Error {}

export async function readClaudeAuthStatus(
  handle: ClaudeAccountHandle,
  launch: ClaudeRuntimeLauncher,
  signal?: AbortSignal,
): Promise<ClaudeAuthStatus> {
  signal?.throwIfAborted();
  const child = launch({ ...handle, args: ['auth', 'status'] });
  let output = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (text: string) => {
    output += text;
  });
  child.stderr.resume();
  child.stdin.on('error', () => {});
  child.stdin.end();
  const abort = () => {
    child.kill('SIGINT');
  };
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  try {
    const code = await new Promise<number | null>((accept, reject) => {
      child.once('error', reject);
      child.once('close', accept);
    });
    signal?.throwIfAborted();
    if (code === 1)
      throw new ClaudeAuthenticationRequiredError('Native Claude Code authentication is required');
    if (code !== 0)
      throw new Error('Complete native Claude Code authentication before connecting this account');
    let status: Record<string, unknown>;
    try {
      status = JSON.parse(output);
    } catch {
      throw new Error('Claude Code returned an invalid authentication status');
    }
    if (status?.authMethod === 'none')
      throw new ClaudeAuthenticationRequiredError('Native Claude Code authentication is required');
    if (
      !status ||
      typeof status !== 'object' ||
      !['claude.ai', 'oauth_token', 'api_key', 'api_key_helper', 'third_party'].includes(
        String(status.authMethod),
      ) ||
      typeof status.configDirectory !== 'string' ||
      (await realpath(status.configDirectory).catch(() => '')) !==
        (await realpath(handle.configDirectory))
    )
      throw new Error('Claude Code did not confirm authentication in this account directory');
    return {
      authMethod: String(status.authMethod),
      configDirectory: status.configDirectory,
      loginExpiresAt: typeof status.loginExpiresAt === 'string' ? status.loginExpiresAt : undefined,
    };
  } finally {
    signal?.removeEventListener('abort', abort);
  }
}
