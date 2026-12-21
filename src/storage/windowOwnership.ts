import { createHash } from 'node:crypto';
import { mkdir, realpath } from 'node:fs/promises';
import { createServer, type Server } from 'node:net';

export const WINDOW_OWNERSHIP_WARNING =
  'Orpheus is inactive: another VS Code window may already be using its shared data. Close that window, then retry.';

export async function acquireWindowOwnership(storage: string): Promise<Server | undefined> {
  await mkdir(storage, { recursive: true });
  let canonical = await realpath(storage);
  if (process.platform === 'win32' || process.platform === 'darwin')
    canonical = canonical.toLowerCase();
  const hash = createHash('sha256').update(canonical).digest();
  const port = 49152 + (hash.readUInt32BE(0) % 16384);
  const server = createServer((socket) => socket.destroy());
  return new Promise((resolve, reject) => {
    const failed = (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE') resolve(undefined);
      else reject(error);
    };
    server.once('error', failed);
    server.listen({ host: '127.0.0.1', port, exclusive: true }, () => {
      server.removeListener('error', failed);
      // The OS releases ownership only when this host exits, after all its work stops.
      server.unref();
      resolve(server);
    });
  });
}
