import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { zstdDecompressSync } from 'node:zlib';
import { createServer } from 'node:https';
import { fileURLToPath } from 'node:url';
import { CodexAdapter } from '../../../src/providers/codex/codexAdapter.ts';
import { JsonRpcClient, JsonRpcError } from '../../../src/providers/codex/jsonRpcClient.ts';
import { resolveCodexBinaryPathForCurrentPlatform } from '../../../src/providers/codex/binaryResolver.ts';

// Windows setup resets machine-wide sandbox-user passwords. Keep all real sandbox
// setup/execution cases in this file so one worker runs their full lifecycles sequentially.
const windowsSandboxArgs = process.platform === 'win32' ? ['-c', 'windows.sandbox="elevated"'] : [];
const offlineArgs = ['-c', 'features.plugins=false'];

async function setupWindowsSandbox(client: JsonRpcClient): Promise<void> {
  if (process.platform !== 'win32') return;
  const completed = once(client, 'windowsSandbox/setupCompleted');
  const result = await client.request<{ started: boolean }>('windowsSandbox/setupStart', {
    mode: 'elevated',
  });
  assert.equal(result.started, true);
  const [notification] = await completed;
  assert.equal(notification.success, true, notification.error);
}

// No authentication and no turn/start: these tests cannot consume inference quota.
for (const experimentalApi of [false, true]) {
  test(`pinned runtime enforces experimentalApi=${experimentalApi} for dynamic tool registration`, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'orpheus-real-protocol-'));
    const client = new JsonRpcClient();
    const env: NodeJS.ProcessEnv = { ...process.env, CODEX_HOME: dir };
    delete env.OPENAI_API_KEY;
    delete env.CODEX_API_KEY;
    delete env.ACCESS_TOKEN;
    client.spawn(
      resolveCodexBinaryPathForCurrentPlatform(),
      ['app-server', ...offlineArgs, ...windowsSandboxArgs],
      env,
      dir,
    );
    try {
      await client.request('initialize', {
        clientInfo: { name: 'orpheus-test', version: '0.0.1' },
        capabilities: { experimentalApi, requestAttestation: false },
      });
      client.notify('initialized');
      if (experimentalApi) await setupWindowsSandbox(client);
      const start = client.request<{
        thread: { id: string };
        activePermissionProfile: { id: string };
      }>('thread/start', {
        cwd: dir,
        ephemeral: true,
        approvalPolicy: 'never',
        permissions: experimentalApi ? 'orpheus-protocol' : undefined,
        config: {
          'permissions.orpheus-protocol': {
            filesystem: { ':root': 'read' },
            network: { enabled: false },
          },
        },
        dynamicTools: [
          {
            type: 'function',
            name: 'delegate_to_agent',
            description: 'Protocol smoke test',
            inputSchema: { type: 'object', properties: {} },
          },
        ],
      });
      if (!experimentalApi)
        await assert.rejects(
          start,
          /error -32600: thread\/start.dynamicTools requires experimentalApi capability/,
        );
      else {
        const result = await start;
        assert.ok(result.thread.id);
        assert.equal(result.activePermissionProfile.id, 'orpheus-protocol');
      }
    } finally {
      await client.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
}

test('pinned native filesystem policy reads its directory and denies an unrelated repository (no inference)', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-native-boundary-'));
  const home = join(dir, 'runtime');
  const conversation = join(dir, 'conversation');
  const privateRepo = join(dir, 'private-repo');
  const writable = join(dir, 'second repository');
  await mkdir(join(writable, '.git'), { recursive: true });
  await Promise.all([home, conversation, privateRepo].map((path) => mkdir(path)));
  await writeFile(join(conversation, 'allowed.txt'), 'allowed');
  const opensslConfig = join(conversation, 'openssl.cnf');
  await writeFile(opensslConfig, '');
  await writeFile(join(privateRepo, 'denied.txt'), 'private');
  const client = new JsonRpcClient();
  const env: NodeJS.ProcessEnv = { ...process.env, CODEX_HOME: home };
  delete env.OPENAI_API_KEY;
  delete env.CODEX_API_KEY;
  delete env.ACCESS_TOKEN;
  const binary = resolveCodexBinaryPathForCurrentPlatform();
  // Linux re-executes Codex inside its sandbox before launching the reader.
  const reads = [conversation, binary, process.execPath];
  const filesystem =
    process.platform === 'win32'
      ? `{":root"="read",${JSON.stringify(privateRepo)}="deny",${JSON.stringify(writable)}="write",${JSON.stringify(join(writable, '.git'))}="read"}`
      : `{":minimal"="read",${JSON.stringify(writable)}="write",${JSON.stringify(join(writable, '.git'))}="read",${reads.map((path) => `${JSON.stringify(path)}="read"`).join(',')}}`;
  client.spawn(
    binary,
    [
      'app-server',
      ...offlineArgs,
      ...windowsSandboxArgs,
      '-c',
      'default_permissions="orpheus-conversation"',
      '-c',
      `permissions.orpheus-conversation.filesystem=${filesystem}`,
      '-c',
      'permissions.orpheus-conversation.network.enabled=false',
    ],
    env,
    conversation,
  );
  try {
    await client.request('initialize', {
      clientInfo: { name: 'orpheus-test', version: '0.0.1' },
      capabilities: { experimentalApi: true, requestAttestation: false },
    });
    client.notify('initialized');
    await setupWindowsSandbox(client);
    if (process.platform === 'win32') {
      await client.request('thread/start', {
        cwd: conversation,
        ephemeral: true,
        approvalPolicy: 'never',
        permissions: 'orpheus-repos-write-offline',
        config: {
          'windows.sandbox': 'elevated',
          default_permissions: 'orpheus-repos-write-offline',
          'permissions.orpheus-repos-write-offline': {
            filesystem: {
              ':root': 'read',
              [privateRepo]: 'deny',
              [conversation]: 'read',
              [writable]: 'write',
              [join(writable, '.git')]: 'read',
            },
            network: { enabled: false },
          },
        },
      });
      // The pinned elevated sandbox rejects default-deny reads; verify it fails closed.
      await assert.rejects(
        client.request('thread/start', {
          cwd: conversation,
          ephemeral: true,
          approvalPolicy: 'never',
          permissions: 'orpheus-minimal',
          config: {
            'permissions.orpheus-minimal': {
              filesystem: { ':minimal': 'read', [conversation]: 'read' },
              network: { enabled: false },
            },
          },
        }),
        /elevated Windows sandbox requires effective `:root` read access/,
      );
    }
    const read = (file: string) => [
      process.execPath,
      `--openssl-config=${opensslConfig}`,
      '-e',
      'process.stdout.write(require("node:fs").readFileSync(process.argv[1]))',
      file,
    ];
    const allowed = await client.request<{ exitCode: number; stdout: string; stderr: string }>(
      'command/exec',
      {
        command: read(join(conversation, 'allowed.txt')),
        cwd: conversation,
      },
    );
    assert.equal(allowed.exitCode, 0, allowed.stderr);
    assert.equal(allowed.stdout, 'allowed');
    const write = async (path: string) =>
      client.request<{ exitCode: number; stderr: string }>('command/exec', {
        cwd: conversation,
        command: [
          process.execPath,
          `--openssl-config=${opensslConfig}`,
          '-e',
          'require("node:fs").writeFileSync(process.argv[1],"ok")',
          path,
        ],
      });
    const changed = await write(join(writable, 'result.txt'));
    assert.equal(changed.exitCode, 0, changed.stderr);
    assert.equal(await readFile(join(writable, 'result.txt'), 'utf8'), 'ok');
    for (const path of [join(conversation, 'denied.txt'), join(writable, '.git', 'denied.txt')]) {
      if (process.platform === 'win32') {
        await assert.rejects(
          write(path),
          (error) =>
            error instanceof JsonRpcError &&
            /EPERM|EACCES/.test(error.message) &&
            error.message.includes(path),
        );
      } else {
        assert.notEqual((await write(path)).exitCode, 0);
      }
      await assert.rejects(readFile(path), { code: 'ENOENT' });
    }
    const deniedFile = join(privateRepo, 'denied.txt');
    const denied = client.request<{ exitCode: number; stdout: string }>('command/exec', {
      command: read(deniedFile),
      cwd: conversation,
    });
    if (process.platform === 'win32') {
      await assert.rejects(denied, (error) => {
        assert.ok(error instanceof JsonRpcError);
        assert.equal(error.code, -32603);
        assert.match(error.message, /sandbox denied exec error, exit code: 1, stdout: , stderr:/);
        assert.ok(error.message.includes(`EPERM: operation not permitted, open '${deniedFile}'`));
        return true;
      });
    } else {
      const result = await denied;
      assert.notEqual(result.exitCode, 0);
      assert.equal(result.stdout, '');
    }
  } finally {
    await client.close();
    await rm(dir, { recursive: true, force: true });
  }
});

// Public test-only TLS credentials, valid December 2026–December 2036.
const tlsRoot = fileURLToPath(new URL('../../fixtures/codex/tls/', import.meta.url));

// Only the loopback backend receives these synthetic credentials. No live login or inference.
test('pinned native runtime streams and resumes with retained credential-protection profiles', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orpheus-native-routing-'));
  const home = join(root, 'native');
  const conversation = join(root, 'conversation');
  await Promise.all([home, conversation].map((path) => mkdir(path)));
  const payload = {
    email: 'fixture@example.com',
    exp: Math.floor(Date.now() / 1000) + 3600,
    'https://api.openai.com/auth': {
      chatgpt_account_id: 'selected',
      chatgpt_user_id: 'fixture-user',
      chatgpt_plan_type: 'pro',
    },
  };
  const token = [
    Buffer.from('{"alg":"RS256","typ":"JWT"}').toString('base64url'),
    Buffer.from(JSON.stringify(payload)).toString('base64url'),
    'fixture',
  ].join('.');
  await writeFile(
    join(home, 'auth.json'),
    JSON.stringify({
      auth_mode: 'chatgpt',
      OPENAI_API_KEY: null,
      tokens: {
        id_token: token,
        access_token: token,
        refresh_token: 'fixture-refresh',
        account_id: 'selected',
      },
      last_refresh: new Date().toISOString(),
    }),
  );
  const allowed = join(conversation, 'allowed.txt');
  const openssl = join(conversation, 'openssl.cnf');
  await writeFile(allowed, 'ALLOWED_FILE');
  await writeFile(openssl, '');
  const reader = `const fs=require('node:fs');console.log(fs.readFileSync(process.argv[1],'utf8'));try{fs.readFileSync(process.argv[2]);console.log('CREDENTIAL_VISIBLE')}catch(e){console.log('CREDENTIAL_DENIED:'+e.code)}`;
  const quote = (arg: string) =>
    process.platform === 'win32'
      ? "'" + arg.replaceAll("'", "''") + "'"
      : "'" + arg.replaceAll("'", "'\\''") + "'";
  const command =
    (process.platform === 'win32' ? '& ' : '') +
    [
      process.execPath,
      '--openssl-config=' + openssl,
      '-e',
      reader,
      allowed,
      join(home, 'auth.json'),
    ]
      .map(quote)
      .join(' ');
  const outputs: string[] = [];
  const fixtureErrors: unknown[] = [];
  let routingChecks = 0;
  let responses = 0;
  const server = createServer(
    {
      key: await readFile(join(tlsRoot, 'server-key.pem')),
      cert: await readFile(join(tlsRoot, 'server.pem')),
    },
    (req, res) => {
      if (req.url?.includes('/responses')) {
        // Exercise the built-in native provider and its supported HTTP fallback.
        if (req.method === 'GET') {
          res.writeHead(426).end();
          return;
        }
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => {
          chunks.push(chunk);
        });
        req.on('end', () => {
          try {
            const bytes = Buffer.concat(chunks);
            const body = JSON.parse(
              (req.headers['content-encoding'] === 'zstd'
                ? zstdDecompressSync(bytes)
                : bytes
              ).toString(),
            );
            const output = body.input.find(
              (item: { type: string }) => item.type === 'custom_tool_call_output',
            );
            if (output) outputs.push(JSON.stringify(output.output));
            responses++;
            res.setHeader('content-type', 'text/event-stream');
            const item = output
              ? {
                  type: 'message',
                  id: 'fixture-message',
                  role: 'assistant',
                  content: [{ type: 'output_text', text: 'fixture reply' }],
                }
              : {
                  type: 'custom_tool_call',
                  id: 'fixture-tool',
                  call_id: 'fixture-call',
                  name: 'exec',
                  namespace: 'functions',
                  input: `text(await tools.exec_command(${JSON.stringify({ cmd: command, login: false, max_output_tokens: 1000 })}))`,
                };
            for (const event of [
              { type: 'response.created', response: { id: 'fixture-response' } },
              { type: 'response.output_item.done', item },
              {
                type: 'response.completed',
                response: {
                  id: 'fixture-response',
                  usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
                },
              },
            ])
              res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
            res.end();
          } catch (error) {
            fixtureErrors.push(error);
            res.writeHead(500).end();
          }
        });
        return;
      }
      res.setHeader('content-type', 'application/json');
      if (req.url?.includes('/accounts/check')) {
        routingChecks++;
        res.end(
          JSON.stringify({
            accounts: [
              {
                id: 'selected',
                workspace_backend_origin: 'NO_CONSTRAINT',
                account_routing_override: 'NO_CONSTRAINT',
              },
            ],
          }),
        );
      } else res.end('{}');
    },
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const baseUrl = `https://127.0.0.1:${address.port}/backend-api`;
  const previousCa = process.env.SSL_CERT_FILE;
  process.env.SSL_CERT_FILE = join(tlsRoot, 'ca.pem');
  const make = () => {
    const adapter = new CodexAdapter(() => ({
      command: resolveCodexBinaryPathForCurrentPlatform(),
      args: [
        'app-server',
        '-c',
        'cli_auth_credentials_store="file"',
        '-c',
        `chatgpt_base_url=${JSON.stringify(baseUrl)}`,
        '-c',
        `openai_base_url=${JSON.stringify(baseUrl + '/codex')}`,
        '-c',
        'features.plugins=false',
        '-c',
        'features.apps=false',
        ...(process.platform === 'win32' ? ['-c', 'windows.sandbox="elevated"'] : []),
      ],
    }));
    // Windows additionally provisions an elevated sandbox user for this real pinned
    // binary; that startup cost needs more headroom than a plain loopback round-trip.
    adapter.requestTimeoutMs = 30000;
    adapter.inactivityTimeoutMs = 30000;
    return adapter;
  };
  let adapter = make();
  const connect = async () => {
    await adapter.connect({
      authenticationMethod: 'native',
      codexHome: home,
      conversationDirectory: conversation,
      protectedPaths: [home],
    });
    if (process.platform === 'win32')
      await setupWindowsSandbox((adapter as unknown as { client: JsonRpcClient }).client);
  };
  const checkReply = async (threadRef?: string) => {
    const result = await adapter.submitPrompt(threadRef, 'fixture prompt', {
      cwd: conversation,
      permissionMode: 'readOnly',
    });
    const events = [];
    for await (const event of adapter.streamResponse(result.threadRef)) events.push(event);
    assert.equal(events.at(-1)?.type, 'done', JSON.stringify(events));
    assert.ok(events.some((event) => event.type === 'message' && event.text === 'fixture reply'));
    return result.threadRef;
  };
  try {
    await connect();
    assert.deepEqual(await adapter.readNativeIdentity(), {
      userId: 'fixture-user',
      accountId: 'selected',
    });
    const thread = await checkReply();
    await adapter.shutdown();
    adapter = make();
    await connect();
    await adapter.resumeSession(thread);
    assert.equal(await checkReply(thread), thread);
    assert.ok(routingChecks >= 2);
    assert.equal(responses, 3);
    assert.deepEqual(fixtureErrors, []);
    assert.ok(outputs.length >= 1);
    assert.match(outputs[0], /ALLOWED_FILE/);
    assert.match(outputs[0], /CREDENTIAL_DENIED:(EACCES|EPERM)/);
    assert.doesNotMatch(outputs[0], /CREDENTIAL_VISIBLE|fixture-refresh/);
  } finally {
    await adapter.shutdown();
    if (previousCa === undefined) delete process.env.SSL_CERT_FILE;
    else process.env.SSL_CERT_FILE = previousCa;
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

// T019/T015 regression: confirms the real pinned app-server accepts the adapter's
// translated localImage input item without protocol rejection, and that the non-image
// attachment's content is actually inlined into the sent request body — not referenced via
// a "mention" item, which was found live (2026-12-22) to never be read by the model at all
// (it only discovers files via its own cwd exploration; a mentioned path outside cwd, true
// of every Orpheus-managed attachment, silently goes unread). See docs/provider-capabilities.md.
test('pinned native runtime delivers attachments inline and returns structured user answers', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orpheus-attachment-protocol-'));
  const home = join(root, 'native');
  const conversation = join(root, 'conversation');
  const attachments = join(root, 'attachments');
  await Promise.all([home, conversation, attachments].map((path) => mkdir(path)));
  const payload = {
    email: 'fixture@example.com',
    exp: Math.floor(Date.now() / 1000) + 3600,
    'https://api.openai.com/auth': {
      chatgpt_account_id: 'selected',
      chatgpt_user_id: 'fixture-user',
      chatgpt_plan_type: 'pro',
    },
  };
  const token = [
    Buffer.from('{"alg":"RS256","typ":"JWT"}').toString('base64url'),
    Buffer.from(JSON.stringify(payload)).toString('base64url'),
    'fixture',
  ].join('.');
  await writeFile(
    join(home, 'auth.json'),
    JSON.stringify({
      auth_mode: 'chatgpt',
      OPENAI_API_KEY: null,
      tokens: {
        id_token: token,
        access_token: token,
        refresh_token: 'fixture-refresh',
        account_id: 'selected',
      },
      last_refresh: new Date().toISOString(),
    }),
  );
  const imagePath = join(attachments, 'swatch.png');
  const textPath = join(attachments, 'notes.txt');
  // 1x1 solid-red PNG.
  await writeFile(
    imagePath,
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR4nGP4z8AAAAMBAQAY3Y2wAAAAAElFTkSuQmCC',
      'base64',
    ),
  );
  await writeFile(textPath, 'fixture attachment text');
  let responses = 0;
  const requestBodies: string[] = [];
  const server = createServer(
    {
      key: await readFile(join(tlsRoot, 'server-key.pem')),
      cert: await readFile(join(tlsRoot, 'server.pem')),
    },
    (req, res) => {
      if (req.url?.includes('/responses')) {
        if (req.method === 'GET') {
          res.writeHead(426).end();
          return;
        }
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => {
          const bytes = Buffer.concat(chunks);
          requestBodies.push(
            (req.headers['content-encoding'] === 'zstd'
              ? zstdDecompressSync(bytes)
              : bytes
            ).toString('utf8'),
          );
          responses++;
          res.setHeader('content-type', 'text/event-stream');
          const item =
            responses === 1
              ? {
                  type: 'function_call',
                  name: 'request_user_input',
                  call_id: 'ask-context',
                  id: 'fixture-question',
                  arguments: JSON.stringify({
                    questions: [
                      {
                        id: 'context',
                        header: 'Policy',
                        question: 'Which context?',
                        options: [
                          { label: 'Optional', description: 'Default' },
                          { label: 'Required', description: 'Always explicit' },
                        ],
                      },
                    ],
                  }),
                }
              : {
                  type: 'message',
                  id: 'fixture-message',
                  role: 'assistant',
                  content: [{ type: 'output_text', text: 'fixture reply' }],
                };
          for (const event of [
            { type: 'response.created', response: { id: 'fixture-response' } },
            { type: 'response.output_item.done', item },
            {
              type: 'response.completed',
              response: {
                id: 'fixture-response',
                usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
              },
            },
          ])
            res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
          res.end();
        });
        return;
      }
      res.setHeader('content-type', 'application/json');
      if (req.url?.includes('/accounts/check')) {
        res.end(
          JSON.stringify({
            accounts: [
              {
                id: 'selected',
                workspace_backend_origin: 'NO_CONSTRAINT',
                account_routing_override: 'NO_CONSTRAINT',
              },
            ],
          }),
        );
      } else res.end('{}');
    },
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const baseUrl = `https://127.0.0.1:${address.port}/backend-api`;
  const previousCa = process.env.SSL_CERT_FILE;
  process.env.SSL_CERT_FILE = join(tlsRoot, 'ca.pem');
  const adapter = new CodexAdapter(() => ({
    command: resolveCodexBinaryPathForCurrentPlatform(),
    args: [
      'app-server',
      '-c',
      'cli_auth_credentials_store="file"',
      '-c',
      `chatgpt_base_url=${JSON.stringify(baseUrl)}`,
      '-c',
      `openai_base_url=${JSON.stringify(baseUrl + '/codex')}`,
      '-c',
      'features.plugins=false',
      '-c',
      'features.apps=false',
      '-c',
      'features.default_mode_request_user_input=true',
      ...(process.platform === 'win32' ? ['-c', 'windows.sandbox="elevated"'] : []),
    ],
  }));
  adapter.requestTimeoutMs = 30000;
  adapter.inactivityTimeoutMs = 30000;
  try {
    await adapter.connect({
      authenticationMethod: 'native',
      codexHome: home,
      conversationDirectory: conversation,
      protectedPaths: [home],
    });
    if (process.platform === 'win32')
      await setupWindowsSandbox((adapter as unknown as { client: JsonRpcClient }).client);
    const result = await adapter.submitPrompt(undefined, 'fixture prompt', {
      cwd: conversation,
      permissionMode: 'readOnly',
      planQuestions: true,
      answerQuestions: async (questions, _signal, blocking) => {
        assert.equal(blocking, true);
        return {
          [questions[0].id]: { answers: ['fixture selected context'] },
        };
      },
      attachments: [
        { path: imagePath, originalName: 'swatch.png', mimeType: 'image/png', kind: 'image' },
        { path: textPath, originalName: 'notes.txt', mimeType: 'text/plain', kind: 'text' },
      ],
    });
    const events = [];
    for await (const event of adapter.streamResponse(result.threadRef)) events.push(event);
    assert.equal(events.at(-1)?.type, 'done', JSON.stringify(events));
    assert.ok(
      events.every((event) => event.type !== 'error'),
      JSON.stringify(events),
    );
    assert.ok(responses >= 1);
    const sent = requestBodies.join('\n');
    const reply = JSON.parse(requestBodies.at(-1)!).input.find(
      (item: { type: string; call_id: string }) =>
        item.type === 'function_call_output' && item.call_id === 'ask-context',
    );
    assert.ok(reply, 'Missing request_user_input result');
    assert.deepEqual(JSON.parse(reply.output), {
      answers: { context: { answers: ['fixture selected context'] } },
    });
    assert.match(sent, /fixture attachment text/, 'attachment content must be inlined verbatim');
    assert.doesNotMatch(
      sent,
      /"type":"mention"/,
      'a mention item is never actually read by the model and must not be sent for non-image attachments',
    );
    // The app-server translates the RPC-level localImage item into its own outbound image
    // shape for the real Responses API wire format; only the RPC-level shape is Orpheus's to
    // verify, and that path/translation is unchanged and still covered by its own live probe.
  } finally {
    await adapter.shutdown();
    if (previousCa === undefined) delete process.env.SSL_CERT_FILE;
    else process.env.SSL_CERT_FILE = previousCa;
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});
