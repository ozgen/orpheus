const { createHash } = require('node:crypto');
const { createReadStream, createWriteStream } = require('node:fs');
const { pipeline } = require('node:stream/promises');
const { Transform } = require('node:stream');
const { join } = require('node:path');
const manifest = require('./manifest.json');
const target = process.platform + '-' + process.arch;
function request(url, signal) {
  return new Promise((resolve, reject) => {
    const req = require('node:https').get(url, { signal }, (res) => {
      if (res.statusCode !== 200) {
        res.destroy();
        reject(Error('Registry HTTP ' + res.statusCode));
      } else resolve(res);
    });
    req.on('error', reject);
    signal.addEventListener(
      'abort',
      () => {
        reject(signal.reason);
        req.destroy();
      },
      { once: true },
    );
    req.setTimeout(30000, () => req.destroy(Error('Registry timed out')));
  });
}
async function download(provider, dir, signal, log = () => {}, local = false) {
  const entry = manifest[target]?.[provider];
  if (!entry || new URL(entry.url).origin !== 'https://registry.npmjs.org')
    throw Error('Unsupported runtime or source');
  const archive = join(dir, provider + '.tgz');
  const hash = createHash('sha512');
  const response = local
    ? createReadStream(
        join(__dirname, '../../experiments/runtime-poc/.vscode-test', provider + '.tgz'),
      )
    : await request(
        entry.url,
        AbortSignal.any([AbortSignal.timeout(180000), ...(signal ? [signal] : [])]),
      );
  let bytes = 0;
  await pipeline(
    response,
    new Transform({
      transform(chunk, _, next) {
        if (!bytes) log(provider + ' receiving archive');
        bytes += chunk.length;
        if (bytes > 256 * 1024 * 1024) return next(Error('Unexpected archive size'));
        hash.update(chunk);
        next(null, chunk);
      },
    }),
    createWriteStream(archive, { flags: 'wx', mode: 0o600 }),
    { signal },
  );
  if ('sha512-' + hash.digest('base64') !== entry.integrity)
    throw Error(provider + ' integrity mismatch');
  return { archive, bytes, version: entry.version };
}
module.exports = { download, target };
