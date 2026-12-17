import { access, realpath, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { homedir } from 'node:os';
import { posix, win32 } from 'node:path';
import { execFileSync } from 'node:child_process';

export function confirmedQuota(authOutput, quotaOutput) {
  if (!authOutput.includes('(Google OAuth)')) {
    throw new Error('Native Google OAuth authentication was not confirmed');
  }
  const quota = JSON.parse(quotaOutput);
  const groups = quota.command?.data?.groups;
  if (
    quota.status !== 'SUCCESS' ||
    quota.command?.name !== 'usage' ||
    !Array.isArray(groups) ||
    groups.length === 0
  ) {
    throw new Error('Native subscription quota discovery was not confirmed');
  }
  for (const group of groups) {
    if (!Array.isArray(group.buckets) || group.buckets.length === 0) {
      throw new Error('Native quota buckets are unavailable');
    }
    for (const bucket of group.buckets) {
      if (
        typeof bucket.id !== 'string' ||
        typeof bucket.remaining_fraction !== 'number' ||
        !Number.isFinite(bucket.remaining_fraction) ||
        bucket.remaining_fraction <= 0 ||
        bucket.remaining_fraction > 1 ||
        typeof bucket.reset_time !== 'string' ||
        !Number.isFinite(Date.parse(bucket.reset_time))
      ) {
        throw new Error('Native quota is unavailable, exhausted or has an unverified shape');
      }
    }
  }
  return groups;
}

export function nativeEnvironment(source = process.env, platform = process.platform) {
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
  const env = {};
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

export function executableCandidates(
  configured,
  env,
  platform = process.platform,
  home = homedir(),
) {
  if (!['darwin', 'linux', 'win32'].includes(platform)) {
    throw new Error(`Unsupported Antigravity platform: ${platform}`);
  }
  const path = platform === 'win32' ? win32 : posix;
  const name = platform === 'win32' ? 'agy.exe' : 'agy';
  const absolute = (value) =>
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

export async function resolveExecutable(configured, env) {
  for (const candidate of executableCandidates(configured, env)) {
    try {
      const target = await realpath(candidate);
      if (process.platform === 'win32' && !target.toLowerCase().endsWith('.exe')) continue;
      if (!(await stat(target)).isFile()) continue;
      await access(target, process.platform === 'win32' ? constants.F_OK : constants.X_OK);
      return candidate;
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR', 'EACCES'].includes(error.code)) throw error;
    }
  }
  throw new Error(
    configured
      ? 'Configured Antigravity executable is unavailable or invalid; no fallback was used'
      : 'Antigravity was not found on PATH or in its native install location; configure its absolute executable path',
  );
}

export function windowsTermination(pid, env) {
  if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error('Invalid runtime PID');
  const systemRoot = env.SystemRoot ?? env.WINDIR;
  if (!systemRoot || !win32.isAbsolute(systemRoot) || win32.parse(systemRoot).root.length <= 1)
    throw new Error('Native Windows SystemRoot is required for runtime tree cleanup');
  return {
    executable: win32.join(systemRoot, 'System32', 'taskkill.exe'),
    args: ['/PID', String(pid), '/T', '/F'],
  };
}

export function stopRuntime(child, env) {
  if (!child.pid) return;
  if (process.platform === 'win32') {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const command = windowsTermination(child.pid, env);
    try {
      execFileSync(command.executable, command.args, {
        shell: false,
        windowsHide: true,
        stdio: 'ignore',
        timeout: 5000,
        env,
      });
    } catch (error) {
      if (child.exitCode === null && child.signalCode === null) throw error;
    }
  } else {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  }
}
