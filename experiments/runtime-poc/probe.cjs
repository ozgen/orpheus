const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createInterface } = require('node:readline');
const { join } = require('node:path');
const { mkdir, readdir } = require('node:fs/promises');
const execute = promisify(execFile);

function isolated(home) {
  const win = process.platform === 'win32';
  const system = process.env.SystemRoot;
  return {
    HOME: home,
    USERPROFILE: home,
    TEMP: home,
    TMP: home,
    TMPDIR: home,
    ...(win
      ? { SystemRoot: system, PATH: join(system, 'System32'), APPDATA: home, LOCALAPPDATA: home }
      : { PATH: '/usr/bin:/bin' }),
    CODEX_HOME: home,
    CLAUDE_CONFIG_DIR: home,
    COPILOT_HOME: home,
    DISABLE_AUTOUPDATER: '1',
    DISABLE_TELEMETRY: '1',
  };
}
async function handshake(bin, options, codex) {
  const child = spawn(
    bin,
    codex
      ? ['app-server']
      : [
          '-p',
          '--input-format',
          'stream-json',
          '--output-format',
          'stream-json',
          '--verbose',
          '--tools',
          '',
        ],
    { ...options, stdio: ['pipe', 'pipe', 'ignore'] },
  );
  const closed = new Promise((resolve) => child.once('close', resolve));
  const lines = createInterface({ input: child.stdout });
  const send = (m) => child.stdin.write(JSON.stringify(m) + '\n');
  child.stdin.on('error', () => child.kill());
  child.once('error', () => lines.close());
  try {
    send(
      codex
        ? {
            id: 1,
            method: 'initialize',
            params: {
              clientInfo: { name: 'orpheus', title: 'Orpheus', version: '0.0.1' },
              capabilities: { experimentalApi: true, requestAttestation: false },
            },
          }
        : { type: 'control_request', request_id: 'probe', request: { subtype: 'initialize' } },
    );
    for await (const line of lines) {
      const m = JSON.parse(line);
      if (codex && m.id === 1 && m.result?.userAgent) {
        send({ method: 'initialized' });
        send({ id: 2, method: 'account/read', params: { refreshToken: false } });
      } else if (codex && m.id === 2 && m.result?.account === null) return;
      else if (
        !codex &&
        m.type === 'control_response' &&
        m.response?.request_id === 'probe' &&
        m.response.subtype === 'success'
      )
        return;
      if (m.error || m.response?.subtype === 'error') throw Error('Protocol rejected');
    }
    throw Error('Missing handshake or unexpected credentials');
  } finally {
    lines.close();
    child.kill();
    const timer = setTimeout(() => child.kill('SIGKILL'), 3000);
    await closed;
    clearTimeout(timer);
  }
}
async function probe(provider, root, version, bin) {
  const home = join(root, 'home');
  await mkdir(home, { recursive: true });
  const opts = { env: isolated(home), cwd: home, timeout: 30000, windowsHide: true };
  if (!bin) {
    let dir = join(root, 'package');
    if (provider === 'codex') {
      const [triple] = await readdir(join(dir, 'vendor'));
      dir = join(dir, 'vendor', triple, 'bin');
    }
    bin = join(dir, provider + (process.platform === 'win32' ? '.exe' : ''));
  }
  const { stdout } = await execute(bin, ['--version'], opts);
  if (!stdout.split(/\s/).some((s) => s === version || s === version + '.'))
    throw Error('Version mismatch');
  if (provider === 'copilot') {
    const { CopilotClient, RuntimeConnection } = require('@microsoft/copilot-sdk');
    const help = await execute(bin, ['login', '--help'], opts);
    if (!help.stdout.includes('--device-code')) throw Error('Device login missing');
    const client = new CopilotClient({
      mode: 'coding-agent',
      runtime: RuntimeConnection.forSpawnedStdio({ path: bin, baseDirectory: home, env: opts.env }),
    });
    try {
      await client.start();
      const pong = await client.ping('probe');
      if (!pong.message.includes('probe')) throw Error('Missing SDK ping');
      if ((await client.getAuthStatus()).isAuthenticated !== false)
        throw Error('Unexpected credentials');
    } finally {
      await client.stop();
    }
  } else {
    if (provider === 'claude') {
      const status = await execute(bin, ['auth', 'status'], opts).catch((e) => {
        if (e.code === 1) return e;
        throw e;
      });
      if (JSON.parse(status.stdout).loggedIn !== false) throw Error('Unexpected credentials');
    }
    await handshake(bin, opts, provider === 'codex');
  }
}
module.exports = { probe };
