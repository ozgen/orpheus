// Send a newline-terminated token, then relay raw NDJSON between stdio and the socket.
// Exit on stdin EOF so a killed parent cannot leave an orphan bridge.
import { connect } from 'node:net';

const ipcPath = process.argv[2];
const token = process.env.ORPHEUS_MCP_TOKEN;

if (!ipcPath || !token) {
  process.stderr.write('orpheus mcp bridge: missing ipc path or token\n');
  process.exit(1);
}

const socket = connect(ipcPath);

function shutdown(): void {
  socket.destroy();
  process.exit(0);
}

socket.on('connect', () => {
  socket.write(token + '\n');
  process.stdin.pipe(socket);
  socket.pipe(process.stdout);
});

socket.on('close', shutdown);
socket.on('error', shutdown);
process.stdin.on('end', shutdown);
process.stdin.on('close', shutdown);
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
