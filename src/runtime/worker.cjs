const { createHash } = require('node:crypto');
const { createReadStream } = require('node:fs');
const {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} = require('node:fs/promises');
const { join } = require('node:path');
const exec = require('node:util').promisify(require('node:child_process').execFile);
const { download, target } = require('./download.cjs');
const manifest = require('./manifest.json');
const { directory, stamp, reserve, cleanup, adopt } = require('./retirement.cjs');

// Verify helpers as well as the main executable. Never follow links out of the installation.
async function fingerprint(dir, signal) {
  const hash = createHash('sha512');
  async function visit(path) {
    signal.throwIfAborted();
    const info = await lstat(path);
    if (info.isDirectory()) {
      hash.update('[');
      for (const name of (await readdir(path)).sort()) {
        hash.update(JSON.stringify(name));
        await visit(join(path, name));
      }
      hash.update(']');
    } else if (info.isFile()) {
      hash.update(String(info.size) + ':');
      for await (const chunk of createReadStream(path, { signal })) hash.update(chunk);
    } else throw Error('Unexpected runtime link or special file');
  }
  await visit(dir);
  return hash.digest('hex');
}

async function executable(root, provider) {
  let dir = join(root, 'package');
  if (provider === 'codex') {
    const vendor = join(dir, 'vendor');
    const triples = await readdir(vendor);
    if (triples.length !== 1) throw Error('Unexpected Codex archive layout');
    dir = join(vendor, triples[0], 'bin');
  }
  const bin = join(dir, provider + (process.platform === 'win32' ? '.exe' : ''));
  const info = await lstat(bin);
  if (!info.isFile() || !info.size || (process.platform !== 'win32' && !(info.mode & 0o100)))
    throw Error('Invalid runtime executable');
  return bin;
}

async function install(root, provider, allowDownload, signal, fetchArchive = download) {
  const entry = manifest[target]?.[provider];
  if (!entry?.integrity) throw Error('Unsupported runtime or host: ' + target);
  signal.throwIfAborted();
  const dest = join(root, directory(provider));
  const existing = await lstat(dest).catch((e) => {
    if (e.code !== 'ENOENT') throw e;
  });
  if (existing) {
    if (!existing.isDirectory()) throw Error('Invalid runtime directory');
    const expected = await readFile(join(dest, 'checksum'), 'utf8');
    if ((await fingerprint(join(dest, 'package'), signal)) !== expected)
      throw Error('Runtime cache changed. Remove ' + dest + ' and retry.');
    return executable(dest, provider);
  }
  if (!allowDownload) return null;
  await mkdir(root, { recursive: true, mode: 0o700 });
  const stage = await mkdtemp(join(root, '.install-'));
  try {
    const { archive } = await fetchArchive(provider, stage, signal);
    const tar =
      process.platform === 'win32'
        ? join(process.env.SystemRoot, 'System32', 'tar.exe')
        : '/usr/bin/tar';
    await exec(tar, ['-xzf', archive, '-C', stage], { signal, timeout: 60000, windowsHide: true });
    await rm(archive);
    await executable(stage, provider);
    await writeFile(join(stage, 'checksum'), await fingerprint(join(stage, 'package'), signal), {
      flag: 'wx',
      mode: 0o600,
    });
    signal.throwIfAborted();
    await stamp(stage, provider);
    try {
      await rename(stage, dest);
    } catch (error) {
      // Another window may have installed the same pin during the download.
      if (!['EEXIST', 'ENOTEMPTY', 'EPERM'].includes(error.code)) throw error;
      const winner = await install(root, provider, false, signal);
      if (!winner) throw error;
      return winner;
    }
    return executable(dest, provider);
  } finally {
    await rm(stage, { recursive: true, force: true, maxRetries: 5 });
  }
}
async function prepare(root, provider, mode, signal, pid) {
  if (!Object.hasOwn(manifest[target] ?? {}, provider))
    throw Error('Unsupported runtime or host: ' + target);
  const dest = join(root, directory(provider));
  if (mode === 'cleanup') {
    const busy = await cleanup(root, provider, fingerprint, signal);
    return { path: null, busy };
  }
  const path = await install(root, provider, mode === 'download', signal);
  if (path) {
    await reserve(dest, pid);
    await adopt(dest, provider);
  }
  return { path };
}
module.exports = { install, prepare, fingerprint };
if (require.main === module) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  process.once('message', abort);
  process.once('disconnect', abort);
  const [root, provider, mode, host] = process.argv.slice(2);
  prepare(root, provider, mode, controller.signal, Number(host ?? process.ppid))
    .then((result) => {
      if (process.connected) process.send(result);
    })
    .catch((error) => {
      if (process.connected) process.send({ error: error.message });
    })
    .finally(() => {
      if (process.connected) process.disconnect();
    });
}
