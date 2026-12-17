import {
  access,
  realpath,
  stat,
  lstat,
  mkdir,
  readdir,
  readFile,
  writeFile,
} from 'node:fs/promises';
import { constants } from 'node:fs';
import { homedir } from 'node:os';
import { posix, win32, join } from 'node:path';
import { createHash } from 'node:crypto';
import type { ChildProcess } from 'node:child_process';
import { execFile } from 'node:child_process';
import type { ModelInfo, QuotaInfo, PromptOptions } from '../provider.contract.ts';

export function assertAntigravityExecutionOptions(options: PromptOptions): void {
  if (
    (options.permissionMode ?? 'readOnly') !== 'readOnly' ||
    (options.networkAccess !== undefined && options.networkAccess !== false) ||
    (options.approvalPolicy !== undefined &&
      !['untrusted', 'on-request', 'never'].includes(options.approvalPolicy)) ||
    options.model ||
    options.reasoningEffort
  )
    throw new Error(
      'Gemini (Antigravity) supports only conversation-only execution with native default model settings; tools, network tools and delegation are disabled.',
    );
}

export const ANTIGRAVITY_EXECUTION_BLOCKED_REASON =
  'Gemini (Antigravity) chat is unavailable until its native tool and billing safeguards are verified.';
export const ANTIGRAVITY_STEERING_UNAVAILABLE_REASON =
  'Gemini (Antigravity) steering is not verified. Queue a follow-up instead.';
export const ANTIGRAVITY_SETTINGS = {
  useG1Credits: false,
  modelProvider: '',
  agentMode: '',
  toolPermission: 'strict',
  enableTerminalSandbox: true,
  allowNonWorkspaceAccess: false,
};

export interface NativeCommandResult {
  code: number;
  stdout: string;
  stderr: string;
}
export type AntigravityCommand = (
  executable: string,
  args: string[],
  signal?: AbortSignal,
) => Promise<NativeCommandResult>;

export const runAntigravityCommand: AntigravityCommand = async (executable, args, signal) =>
  new Promise((resolve, reject) => {
    execFile(
      executable,
      ['--settings', JSON.stringify(ANTIGRAVITY_SETTINGS), ...args],
      {
        env: antigravityEnvironment(),
        shell: false,
        windowsHide: true,
        timeout: 20_000,
        signal,
      },
      (error, stdout, stderr) => {
        if (error && typeof error.code !== 'number') {
          reject(new Error('Native Antigravity command failed or was cancelled'));
          return;
        }
        resolve({ code: typeof error?.code === 'number' ? error.code : 0, stdout, stderr });
      },
    );
  });

export function antigravityEnvironment(
  source: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): NodeJS.ProcessEnv {
  const names = [
    'HOME',
    'USERPROFILE',
    'USER',
    'USERNAME',
    'LOGNAME',
    'SHELL',
    'PATH',
    'TMPDIR',
    'TMP',
    'TEMP',
    'LANG',
    'LC_ALL',
    'LC_CTYPE',
    'TERM',
    ...(platform === 'darwin' ? ['__CF_USER_TEXT_ENCODING'] : []),
    ...(platform === 'win32'
      ? [
          'SystemRoot',
          'WINDIR',
          'ComSpec',
          'PATHEXT',
          'APPDATA',
          'LOCALAPPDATA',
          'HOMEDRIVE',
          'HOMEPATH',
        ]
      : []),
    ...(platform === 'linux'
      ? [
          'DBUS_SESSION_BUS_ADDRESS',
          'XDG_RUNTIME_DIR',
          'XDG_CONFIG_HOME',
          'XDG_DATA_HOME',
          'XDG_CACHE_HOME',
        ]
      : []),
  ];
  const env: NodeJS.ProcessEnv = {};
  const keys = Object.keys(source).sort();
  for (const name of names) {
    const key =
      platform === 'win32'
        ? keys.find((candidate) => candidate.toLowerCase() === name.toLowerCase())
        : name;
    if (key && source[key] !== undefined) env[name] = source[key];
  }
  return env;
}

export function antigravityExecutableCandidates(
  configured: string | undefined,
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
  home = homedir(),
): string[] {
  if (!['darwin', 'linux', 'win32'].includes(platform)) {
    throw new Error(`Unsupported Antigravity platform: ${platform}`);
  }
  const path = platform === 'win32' ? win32 : posix;
  const name = platform === 'win32' ? 'agy.exe' : 'agy';
  const absolute = (value: string) =>
    path.isAbsolute(value) && (platform !== 'win32' || path.parse(value).root.length > 1);
  if (configured) {
    const expanded = /^~[/\\]/.test(configured) ? path.join(home, configured.slice(2)) : configured;
    if (!absolute(expanded))
      throw new Error('Configured Antigravity executable must be an absolute path');
    return [path.normalize(expanded)];
  }
  return [
    ...new Set([
      ...(env.PATH ?? '')
        .split(path.delimiter)
        .filter((directory) => absolute(directory))
        .map((directory) => path.join(directory, name)),
      ...(platform === 'win32'
        ? env.LOCALAPPDATA && absolute(env.LOCALAPPDATA)
          ? [path.join(env.LOCALAPPDATA, 'agy', 'bin', name)]
          : []
        : [path.join(home, '.local', 'bin', name)]),
    ]),
  ];
}

export async function resolveAntigravityExecutable(
  configured?: string,
  env = antigravityEnvironment(),
): Promise<string> {
  for (const candidate of antigravityExecutableCandidates(configured, env)) {
    try {
      const target = await realpath(candidate);
      if (process.platform === 'win32' && !target.toLowerCase().endsWith('.exe')) continue;
      if (!(await stat(target)).isFile()) continue;
      await access(target, process.platform === 'win32' ? constants.F_OK : constants.X_OK);
      return candidate;
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? ''))
        throw error;
    }
  }
  throw new Error(
    configured
      ? 'Configured Antigravity executable is unavailable or invalid; no fallback was used'
      : 'Antigravity was not found on PATH or in its native install location; configure its absolute executable path',
  );
}

export function parseAntigravityModels(output: string): ModelInfo[] {
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && line !== 'Fetching available models...')
    .map((line) => {
      const match = /^(\S+)\t(.+)$/.exec(line);
      if (!match) throw new Error('Antigravity returned an unverified model catalog format');
      return { id: match[1], displayName: match[2] };
    });
}

export function parseAntigravityQuota(output: string): QuotaInfo {
  const raw = JSON.parse(output);
  if (
    raw?.status !== 'SUCCESS' ||
    raw?.command?.name !== 'usage' ||
    !Array.isArray(raw?.command?.data?.groups) ||
    !raw.command.data.groups.length
  )
    throw new Error('Antigravity returned unavailable or unverified native quota data');
  const buckets: QuotaInfo['buckets'] = [];
  for (const group of raw.command.data.groups) {
    if (typeof group?.name !== 'string' || !Array.isArray(group.buckets) || !group.buckets.length)
      throw new Error('Antigravity returned unverified quota groups');
    for (const bucket of group.buckets) {
      if (
        typeof bucket?.id !== 'string' ||
        typeof bucket.remaining_fraction !== 'number' ||
        !Number.isFinite(bucket.remaining_fraction) ||
        bucket.remaining_fraction < 0 ||
        bucket.remaining_fraction > 1 ||
        typeof bucket.reset_time !== 'string' ||
        !Number.isFinite(Date.parse(bucket.reset_time))
      )
        throw new Error('Antigravity returned unverified quota buckets');
      buckets.push({
        id: bucket.id,
        name: `${group.name} · ${typeof bucket.name === 'string' ? bucket.name : bucket.id}`,
        primary: {
          remainingPercent: bucket.remaining_fraction * 100,
          usedPercent: (1 - bucket.remaining_fraction) * 100,
          resetsAt: Date.parse(bucket.reset_time) / 1000,
        },
      });
    }
  }
  return { buckets, observedAt: Date.now(), raw };
}

export const ANTIGRAVITY_CONVERSATION_AGENT = `---
name: orpheus-conversation
description: Orpheus conversation profile
mainAgent: true
subagent: false
excludeDefaultComponents: true
tools: []
skills: []
plugins: []
rules: []
agents: []
hooks: []
mcpServers: []
---
You are a conversational assistant. Respond to the user.
`;

export const ANTIGRAVITY_CONVERSATION_SETTINGS = {
  ...ANTIGRAVITY_SETTINGS,
  permissions: {
    deny: [
      'read_file(*)',
      'write_file(*)',
      'command(*)',
      'unsandboxed(*)',
      'read_url(*)',
      'execute_url(*)',
      'mcp(*)',
    ],
  },
};

export async function assertAntigravityNativeConfiguration(): Promise<void> {
  for (const name of ['hooks.json', 'mcp_config.json', 'agents.json']) {
    try {
      if ((await stat(join(homedir(), '.gemini', 'config', name))).size > 0)
        throw new Error(
          `Gemini (Antigravity) conversation-only chat does not support native ${name}. Existing configuration was retained.`,
        );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  for (const name of ['plugins', 'agents']) {
    try {
      if ((await readdir(join(homedir(), '.gemini', 'config', name))).length)
        throw new Error(
          `Gemini (Antigravity) conversation-only chat does not support global native ${name}. Existing configuration was retained.`,
        );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
}

async function ownFile(root: string, parts: string[], contents: string): Promise<void> {
  await mkdir(root, { recursive: true, mode: 0o700 });
  let directory = root;
  for (const part of parts.slice(0, -1)) {
    directory = join(directory, part);
    try {
      await mkdir(directory, { mode: 0o700 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    if (!(await lstat(directory)).isDirectory())
      throw new Error('Orpheus-owned Antigravity profile directories must not be symbolic links');
  }
  const file = join(directory, parts.at(-1)!);
  try {
    if (!(await lstat(file)).isFile())
      throw new Error('Unverified Orpheus-owned Antigravity profile file');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  try {
    await writeFile(file, contents, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  if ((await readFile(file, 'utf8')) !== contents)
    throw new Error(
      'The Orpheus-owned Antigravity execution profile changed; execution is blocked.',
    );
}

export async function prepareAntigravityProfile(
  runtimeRoot: string,
  cwd?: string,
): Promise<string> {
  await assertAntigravityNativeConfiguration();
  const name = `orpheus-${createHash('sha256').update(runtimeRoot).digest('hex').slice(0, 20)}`;
  await ownFile(
    homedir(),
    ['.gemini', name, 'cli', 'settings.json'],
    JSON.stringify(ANTIGRAVITY_CONVERSATION_SETTINGS),
  );
  if (cwd)
    await ownFile(
      cwd,
      ['.agents', 'agents', 'orpheus-conversation.md'],
      ANTIGRAVITY_CONVERSATION_AGENT,
    );
  return name;
}

export async function stopAntigravityProcess(child: ChildProcess): Promise<void> {
  if (!child.pid) return;
  if (process.platform === 'win32') {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const env = antigravityEnvironment();
    const root = env.SystemRoot ?? env.WINDIR;
    if (!root || !win32.isAbsolute(root))
      throw new Error('Native Windows SystemRoot is required for cleanup');
    try {
      await new Promise<void>((resolve, reject) =>
        execFile(
          win32.join(root, 'System32', 'taskkill.exe'),
          ['/PID', String(child.pid), '/T', '/F'],
          { env, windowsHide: true, timeout: 5000 },
          (error) => (error ? reject(error) : resolve()),
        ),
      );
    } catch (error) {
      if (child.exitCode === null && child.signalCode === null) throw error;
    }
  } else {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
    }
  }
}
