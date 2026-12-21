import * as net from 'node:net';

// Model extension-host exit without terminating the test worker.
export function ownershipHost() {
  const listeners: net.Server[] = [];
  return {
    modules: {
      'node:net': {
        ...net,
        createServer: (...args: Parameters<typeof net.createServer>) => {
          const server = net.createServer(...args);
          listeners.push(server);
          return server;
        },
      },
    },
    async exit() {
      await Promise.all(
        listeners
          .filter((server) => server.listening)
          .map(
            (server) =>
              new Promise<void>((resolve, reject) =>
                server.close((error) => (error ? reject(error) : resolve())),
              ),
          ),
      );
    },
  };
}
