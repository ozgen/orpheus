import { createServer } from 'node:net';

// Spike only: the harness supplies the same endpoint to both independent processes.
export async function acquire(port) {
  const server = createServer((socket) => socket.destroy());
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen({ host: '127.0.0.1', port, exclusive: true, reusePort: false }, resolve);
    });
  } catch (error) {
    if (error.code === 'EADDRINUSE') return undefined;
    throw error;
  }
  let released;
  return {
    release: () =>
      (released ??= new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      )),
  };
}
