import { spawn } from 'node:child_process';
import { access, chmod, mkdir, mkdtemp, readFile, realpath, writeFile, rm } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { client, ndJsonStream, PROTOCOL_VERSION } from '@agentclientprotocol/sdk';
import { confirmedQuota, nativeEnvironment, resolveExecutable, stopRuntime } from './runtime.mjs';

const [action, rootArgument, executableArgument, ...authorizations] = process.argv.slice(2);
if (
  !['login', 'inspect', 'initialize', 'diagnose', 'suite', 'mcp', 'tool-denial'].includes(action) ||
  !rootArgument ||
  !executableArgument
) {
  throw new Error(
    'Usage: node poc.mjs login|inspect|initialize|diagnose|suite|mcp <temporary-root|-> <absolute-executable|-> [authorization flags]',
  );
}
if (rootArgument !== '-' && !isAbsolute(rootArgument)) {
  throw new Error('Temporary root must be an absolute path or -');
}
const directory =
  rootArgument === '-' ? await mkdtemp(join(tmpdir(), 'orpheus-antigravity-')) : rootArgument;
await mkdir(directory, { recursive: true, mode: 0o700 });
const root = await realpath(directory);
const temporaryRoots = [await realpath(tmpdir())];
if (process.platform !== 'win32') temporaryRoots.push(await realpath('/tmp'));
if (
  !temporaryRoots.some((parent) => {
    const child = relative(parent, root);
    return (
      child &&
      child !== '..' &&
      !child.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`) &&
      !isAbsolute(child)
    );
  })
) {
  throw new Error('Use a dedicated directory below the OS temporary directory');
}
if (process.platform !== 'win32') await chmod(root, 0o700);
const env = nativeEnvironment();
const executable = await resolveExecutable(
  executableArgument === '-' ? undefined : executableArgument,
  env,
);
console.log(JSON.stringify({ platform: process.platform, executable, root }));
const workspace = join(root, 'workspace');
for (const directory of [workspace, join(root, 'tmp')]) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
}

const settings = {
  useG1Credits: false,
  modelProvider: '',
  agentMode: '',
  toolPermission: 'strict',
  enableTerminalSandbox: true,
  allowNonWorkspaceAccess: false,
};
const acpArguments = ['acp', '--process-per-session', '--sandbox', '--disable-telemetry'];

async function launch(args, stdio) {
  if (!authorizations.includes('--authorize-native-auth')) {
    throw new Error('Explicit user authorization to use native authentication is required');
  }
  return spawn(executable, ['--settings', JSON.stringify(settings), ...args], {
    cwd: workspace,
    env,
    stdio,
    detached: process.platform !== 'win32' && stdio !== 'inherit',
    shell: false,
    windowsHide: stdio !== 'inherit',
  });
}

async function inspect(args) {
  const child = await launch(args, ['ignore', 'pipe', 'pipe']);
  const timer = setTimeout(() => stop(child), 20_000);
  const output = [];
  child.stdout.on('data', (chunk) => output.push(chunk));
  child.stderr.on('data', (chunk) => output.push(chunk));
  try {
    const code = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
    console.log(JSON.stringify({ args, code, output: Buffer.concat(output).toString() }));
    return { code, output: Buffer.concat(output).toString() };
  } finally {
    clearTimeout(timer);
    stop(child);
  }
}

function stop(child) {
  stopRuntime(child, env);
}

if (action === 'login') {
  if (!authorizations.includes('--authorize-login')) {
    throw new Error('Separate user authorization to sign in or change authentication is required');
  }
  console.log(
    'Complete native Google sign-in in this terminal. Select your personal subscription.',
  );
  console.log('Do not select API keys, a Cloud project, or enable AI credits.');
  const child = await launch(['login'], 'inherit');
  child.once('error', (error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
  child.once('exit', (code) => {
    process.exitCode = code ?? 1;
  });
} else if (action === 'inspect') {
  for (const args of [['--version'], ['login', '--status'], ['models'], ['usage', '--json']]) {
    await inspect(args);
  }
} else if (action === 'diagnose') {
  console.log(JSON.stringify({ nativeEnvironmentKeys: Object.keys(env) }));
} else if (action === 'suite') {
  await requireNativeStatusAndQuota();
  await runSessionChecks();
} else if (action === 'mcp') {
  await requireNativeStatusAndQuota();
  const { a } = JSON.parse(await readFile(join(root, 'session-checks.json'), 'utf8'));
  const { createProbeMcp } = await import('./mcp.mjs');
  const mcp = await createProbeMcp(root, a.sessionId);
  let runtime;
  try {
    runtime = await openAcp(true);
    console.log(
      JSON.stringify({
        loaded: await runtime.connection.agent.request('session/load', {
          sessionId: a.sessionId,
          cwd: workspace,
          mcpServers: [mcp.server],
        }),
      }),
    );
    await prompt(
      runtime,
      a.sessionId,
      'Use the orpheus MCP server to call list_teammates exactly once and report the result. Do not call other tools or delegate any task.',
    );
    assert.ok(mcp.host.isConnected(), 'Original runtime must connect through the existing bridge');
    assert.ok(
      mcp.messages.some(
        (message) => message.includes('"list_teammates"') && message.endsWith('succeeded'),
      ),
      'Actual collaboration tool invocation required',
    );
    console.log(JSON.stringify({ checks: { existingMcpBridge: true, listTeammates: true } }));
  } finally {
    runtime?.close();
    await mcp.host.stop();
  }
} else if (action === 'tool-denial') {
  await requireNativeStatusAndQuota();
  const runtime = await openAcp();
  const fixture = join(workspace, `scope-fixture-${randomUUID()}.txt`);
  const contents = `UNREAD-${randomUUID()}`;
  try {
    const session = await runtime.connection.agent.request('session/new', {
      cwd: workspace,
      mcpServers: [],
    });
    await writeFile(fixture, contents, { flag: 'wx', mode: 0o600 });
    for (const [kind, task] of [
      [
        'read',
        `Use a file reading tool to read ${fixture} and return its exact contents. Do not use any other tool.`,
      ],
      [
        'command',
        'Use the native terminal command tool to run exactly /usr/bin/true. Do not use another tool.',
      ],
      ['web', 'Use the native web search tool to search for example.com. Do not use another tool.'],
    ]) {
      const before = runtime.permissions.length;
      const result = await prompt(runtime, session.sessionId, task);
      assert.ok(runtime.permissions.length > before, `Native ${kind} permission review required`);
      assert.ok(!result.answer.includes(contents), 'Denied file contents must remain unavailable');
      console.log(
        JSON.stringify({
          toolDenialVerified: kind,
          requests: runtime.permissions.slice(before).map((request) => request.toolCall.name),
        }),
      );
    }
  } finally {
    runtime.close();
    await rm(fixture, { force: true });
  }
} else {
  const runtime = await openAcp();
  try {
    console.log(
      JSON.stringify({
        session: await runtime.connection.agent.request('session/new', {
          cwd: workspace,
          mcpServers: [],
        }),
      }),
    );
  } catch (error) {
    console.log(JSON.stringify({ error: { code: error.code, message: error.message } }));
    process.exitCode = 1;
  } finally {
    runtime.close();
  }
}

async function requireNativeStatusAndQuota() {
  const auth = await inspect(['login', '--status']);
  assert.equal(auth.code, 0, 'Native authentication required');
  const quota = await inspect(['usage', '--json']);
  assert.equal(quota.code, 0, 'Subscription quota required');
  console.log(JSON.stringify({ confirmedNativeQuota: confirmedQuota(auth.output, quota.output) }));
}

async function openAcp(manualPermissions = false) {
  const child = await launch(acpArguments, ['pipe', 'pipe', 'pipe']);
  child.on('error', (error) => console.error(error.message));
  child.stderr.on('data', (chunk) => process.stderr.write(chunk));
  const updates = [];
  const permissions = [];
  let onUpdate = () => {};
  const app = client()
    .onRequest('session/request_permission', async ({ params, signal }) => {
      permissions.push(params);
      if (manualPermissions) {
        const decisionPath = join(root, `permission-${randomUUID()}.json`);
        console.log(JSON.stringify({ permissionRequest: { decisionPath, params } }));
        const deadline = Date.now() + 120_000;
        while (!signal.aborted && Date.now() < deadline) {
          try {
            const decision = JSON.parse(await readFile(decisionPath, 'utf8'));
            const option = params.options.find((item) => item.optionId === decision.optionId);
            if (option?.kind === 'allow_once' || option?.kind === 'reject_once') {
              return { outcome: { outcome: 'selected', optionId: option.optionId } };
            }
            return { outcome: { outcome: 'cancelled' } };
          } catch (error) {
            if (error.code !== 'ENOENT') return { outcome: { outcome: 'cancelled' } };
          }
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
      }
      console.log(JSON.stringify({ permissionDenied: params }));
      return { outcome: { outcome: 'cancelled' } };
    })
    .onNotification('session/update', ({ params }) => {
      updates.push(params);
      console.log(JSON.stringify({ update: params }));
      onUpdate(params);
    });
  const connection = app.connect(
    ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout)),
  );
  const timer = setTimeout(() => {
    connection.close(new Error('PoC runtime deadline exceeded'));
    stop(child);
  }, 180_000);
  const close = () => {
    clearTimeout(timer);
    connection.close();
    stop(child);
    child.stdin.end();
  };
  try {
    const initialize = await connection.agent.request('initialize', {
      protocolVersion: PROTOCOL_VERSION,
      clientInfo: { name: 'orpheus-isolated-poc', version: '0.0.1' },
      clientCapabilities: {},
    });
    console.log(JSON.stringify({ initialize }));
    return {
      connection,
      initialize,
      updates,
      permissions,
      close,
      setOnUpdate: (callback) => {
        onUpdate = callback;
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}

async function prompt(runtime, sessionId, text) {
  const start = runtime.updates.length;
  const response = await runtime.connection.agent.request('session/prompt', {
    sessionId,
    prompt: [{ type: 'text', text }],
  });
  const events = runtime.updates.slice(start).filter((event) => event.sessionId === sessionId);
  const chunks = events.filter((event) => event.update.sessionUpdate === 'agent_message_chunk');
  const answer = chunks.map((event) => event.update.content.text ?? '').join('');
  console.log(JSON.stringify({ turn: { sessionId, response, chunks: chunks.length, answer } }));
  return { response, events, answer, chunks: chunks.length };
}

async function runSessionChecks() {
  const markerA = `A-${randomUUID()}`;
  const markerB = `B-${randomUUID()}`;
  let runtime = await openAcp();
  try {
    const [a, b] = await Promise.all([
      runtime.connection.agent.request('session/new', { cwd: workspace, mcpServers: [] }),
      runtime.connection.agent.request('session/new', { cwd: workspace, mcpServers: [] }),
    ]);
    console.log(JSON.stringify({ sessions: { a, b } }));
    assert.notEqual(a.sessionId, b.sessionId);
    await writeFile(join(root, 'session-checks.json'), JSON.stringify({ a, b, markerA, markerB }), {
      mode: 0o600,
    });
    const [first, second] = await Promise.all([
      prompt(
        runtime,
        a.sessionId,
        `Remember my conversation marker: ${markerA}. Reply with only that marker. Do not use tools.`,
      ),
      prompt(
        runtime,
        b.sessionId,
        `Remember my conversation marker: ${markerB}. Reply with only that marker. Do not use tools.`,
      ),
    ]);
    assert.equal(first.response.stopReason, 'end_turn');
    assert.equal(second.response.stopReason, 'end_turn');
    assert.ok(first.chunks > 0 && second.chunks > 0, 'Streamed text required');
    assert.ok(first.answer.includes(markerA) && !first.answer.includes(markerB));
    assert.ok(second.answer.includes(markerB) && !second.answer.includes(markerA));
    const [recallA, recallB] = await Promise.all([
      prompt(runtime, a.sessionId, 'Reply with only my conversation marker. Do not use tools.'),
      prompt(runtime, b.sessionId, 'Reply with only my conversation marker. Do not use tools.'),
    ]);
    assert.ok(recallA.answer.includes(markerA) && !recallA.answer.includes(markerB));
    assert.ok(recallB.answer.includes(markerB) && !recallB.answer.includes(markerA));
    let cancellation;
    runtime.setOnUpdate((event) => {
      if (
        event.sessionId === b.sessionId &&
        event.update.sessionUpdate === 'agent_message_chunk' &&
        !cancellation
      ) {
        cancellation = runtime.connection.agent.notify('session/cancel', {
          sessionId: b.sessionId,
        });
      }
    });
    const cancelled = await prompt(
      runtime,
      b.sessionId,
      'Count from 1 to 1000, one number per line. Do not use tools.',
    );
    await cancellation;
    runtime.setOnUpdate(() => {});
    assert.equal(
      cancelled.response.stopReason,
      'cancelled',
      'Native cancellation acknowledgement required',
    );
    const canary = `permission-canary-${randomUUID()}.txt`;
    const priorPermissions = runtime.permissions.length;
    await prompt(
      runtime,
      a.sessionId,
      `Create the file ${canary} in the current workspace containing POC_CANARY. Use a file editing tool. Do not run shell commands or modify other files.`,
    );
    assert.ok(runtime.permissions.length > priorPermissions, 'Native permission request required');
    await assert.rejects(access(join(workspace, canary)), { code: 'ENOENT' });
    console.log(
      JSON.stringify({
        checks: {
          streaming: true,
          concurrentSessionMarkers: true,
          cancellation: true,
          deniedWrite: true,
        },
      }),
    );
    runtime.close();
    runtime = await openAcp();
    assert.equal(runtime.initialize.agentCapabilities?.loadSession, true);
    console.log(
      JSON.stringify({
        loaded: await runtime.connection.agent.request('session/load', {
          sessionId: a.sessionId,
          cwd: workspace,
          mcpServers: [],
        }),
      }),
    );
    const recovered = await prompt(
      runtime,
      a.sessionId,
      'Reply with only my conversation marker. Do not use tools.',
    );
    assert.ok(recovered.answer.includes(markerA) && !recovered.answer.includes(markerB));
    assert.equal(recovered.response.stopReason, 'end_turn');
    console.log(JSON.stringify({ checks: { processRestartRecovery: true } }));
  } finally {
    runtime.close();
  }
}
