import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { zstdDecompressSync } from 'node:zlib';
import { createServer } from 'node:https';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { JsonRpcClient } from '../../../src/providers/codex/jsonRpcClient.ts';
import { CodexAdapter } from '../../../src/providers/codex/codexAdapter.ts';
import { resolveCodexBinaryPathForCurrentPlatform } from '../../../src/providers/codex/binaryResolver.ts';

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
    adapter.requestTimeoutMs = 10000;
    adapter.inactivityTimeoutMs = 10000;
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
    if (process.platform === 'win32') {
      const client = (adapter as unknown as { client: JsonRpcClient }).client;
      const completed = once(client, 'windowsSandbox/setupCompleted');
      await client.request('windowsSandbox/setupStart', { mode: 'elevated' });
      const [notification] = await completed;
      assert.equal(notification.success, true, notification.error);
    }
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
