const { createHash, randomUUID } = require('node:crypto');
const {
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  rmdir,
  writeFile,
} = require('node:fs/promises');
const { join, sep } = require('node:path');
const exec = require('node:util').promisify(require('node:child_process').execFile);
const { target } = require('./download.cjs');
const manifest = require('./manifest.json');

function directory(provider, entry = manifest[target][provider]) {
  const id = createHash('sha256').update(entry.integrity).digest('hex').slice(0, 16);
  return [provider, target, entry.version, id].join('-');
}

async function stamp(stage, provider) {
  await writeFile(join(stage, 'managed.json'), JSON.stringify(manifest[target][provider]), {
    flag: 'wx',
    mode: 0o600,
  });
}

// Only adopt a legacy directory after its exact pin has passed the normal
// package check. Older hosts cannot register, so wait for a different boot.
function boot() {
  const identity = require('../storage/executionOwnership.ts').nativeBootIdentity();
  if (!identity) throw Error('Cannot identify this boot');
  return createHash('sha256').update(identity).digest('hex');
}

async function adopt(dest, provider) {
  const receipt = join(dest, 'managed.json');
  try {
    await lstat(receipt);
  } catch (error) {
    if (error.code !== 'ENOENT') return;
    try {
      const entry = { ...manifest[target][provider], legacyBoot: boot() };
      await writeFile(receipt, JSON.stringify(entry), { flag: 'wx', mode: 0o600 });
    } catch {
      // If the boot cannot be verified leave the old cache unmanaged.
    }
  }
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code !== 'ESRCH';
  }
}

// Publish interest before looking for a retiring writer. The writer does
// the reverse. A failed lookup during retirement must never return a path.
async function reserve(dest, pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) throw Error('Invalid runtime owner');
  const marker = join(dest, 'use-' + pid);
  try {
    await writeFile(marker, '', { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  if (!(await lstat(marker)).isFile()) throw Error('Invalid runtime reservation');
  const guard = await lstat(join(dest, '.retiring')).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (guard || !(await lstat(marker)).isFile())
    throw Error('Runtime update in progress. Try again.');
}

// A provider process can briefly outlive its extension host. Check executable
// paths only, never process arguments, environment variables or credentials.
async function running(dir) {
  dir = await realpath(dir);
  if (process.platform === 'linux') {
    // Linux comm is only a short name.
    const { readlink } = require('node:fs/promises');
    for (const pid of await readdir('/proc')) {
      if (!/^\d+$/.test(pid)) continue;
      try {
        if ((await readlink('/proc/' + pid + '/exe')).startsWith(dir + sep)) return true;
      } catch (error) {
        if (error.code === 'ENOENT') continue;
        if (
          ['EACCES', 'EPERM'].includes(error.code) &&
          (await lstat('/proc/' + pid)).uid !== process.getuid()
        )
          continue;
        throw error;
      }
    }
    return false;
  }
  const options = { timeout: 5000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 };
  const win = process.platform === 'win32';
  const { stdout } = win
    ? await exec(
        join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
        ['-NoProfile', '-NonInteractive', '-Command', '(Get-Process).Path'],
        options,
      )
    : await exec('/bin/ps', ['-A', '-ww', '-o', 'comm='], options);
  if (!stdout.trim()) throw Error('Cannot verify running executables');
  const prefix = (dir + sep).toLowerCase();
  return stdout.toLowerCase().includes(prefix);
}

function older(version, current) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) return false;
  const before = version.split('.').map(Number);
  const after = current.split('.').map(Number);
  const i = before.findIndex((n, i) => n !== after[i]);
  return i >= 0 && before[i] < after[i];
}

async function retire(root, name, provider, fingerprint, signal, inUse) {
  const dir = join(root, name);
  if (!(await lstat(dir)).isDirectory()) return false;
  const files = await readdir(dir);
  if (!files.includes('managed.json') || !files.includes('checksum') || !files.includes('package'))
    return false;
  if (
    files.some(
      (file) =>
        !['managed.json', 'checksum', 'package'].includes(file) && !/^use-[1-9]\d*$/.test(file),
    )
  )
    return false;
  const receipt = join(dir, 'managed.json');
  const checksum = join(dir, 'checksum');
  if (!(await lstat(receipt)).isFile() || !(await lstat(checksum)).isFile()) return false;
  const entry = JSON.parse(await readFile(receipt, 'utf8'));
  if (
    !older(entry.version, manifest[target][provider].version) ||
    !/^sha512-[A-Za-z0-9+/]{86}==$/.test(entry.integrity) ||
    directory(provider, entry) !== name
  )
    return false;
  if (
    entry.legacyBoot !== undefined &&
    (!/^[a-f0-9]{64}$/.test(entry.legacyBoot) || entry.legacyBoot === boot())
  )
    return false;
  const guard = join(dir, '.retiring');
  await mkdir(guard);
  let moved = false;
  try {
    for (const file of await readdir(dir)) {
      if (file.startsWith('use-')) {
        const info = await lstat(join(dir, file));
        if (!info.isFile() || info.size !== 0 || alive(Number(file.slice(4)))) return true;
      }
    }
    if (await inUse(dir)) return true;
    if ((await fingerprint(join(dir, 'package'), signal)) !== (await readFile(checksum, 'utf8')))
      return false;
    signal.throwIfAborted();
    const trash = join(root, '.retired-' + randomUUID());
    await rename(dir, trash);
    moved = true;
    await rm(trash, { recursive: true, force: true, maxRetries: 3 });
    return false;
  } finally {
    if (!moved) await rmdir(guard);
  }
}

async function cleanup(root, provider, fingerprint, signal, inUse = running) {
  if (!(await lstat(root)).isDirectory()) return false;
  const current = join(root, directory(provider));
  if (!(await lstat(current)).isDirectory()) return false;
  let busy = false;
  for (const name of await readdir(root)) {
    if (!name.startsWith(provider + '-' + target + '-') || name === directory(provider)) continue;
    signal.throwIfAborted();
    try {
      if (await retire(root, name, provider, fingerprint, signal, inUse)) busy = true;
    } catch (error) {
      signal.throwIfAborted();
      if (['EBUSY', 'EPERM', 'EACCES'].includes(error.code)) busy = true;
    }
  }
  return busy;
}
module.exports = { directory, stamp, reserve, cleanup, adopt };
