import { createInterface } from 'node:readline';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const option = (name: string) => args[args.indexOf(name) + 1];
const id = args.includes('--resume') ? option('--resume') : option('--session-id');
const state = join(process.env.CLAUDE_CONFIG_DIR!, `${id}.fixture.json`);
const send = (message: object) =>
  process.stdout.write(JSON.stringify({ session_id: id, ...message }) + '\n');
const result = (message: object = {}) =>
  send({ type: 'result', subtype: 'success', is_error: false, result: 'Hello 🌍', ...message });
const delta = (text: string, index = 0) =>
  send({
    type: 'stream_event',
    event: { type: 'content_block_delta', index, delta: { type: 'text_delta', text } },
  });

process.on('SIGINT', () => {
  result({ subtype: 'error_during_execution', is_error: true, errors: ['interrupted'] });
  process.exit(0);
});

let prompt = '';
process.stdin.setEncoding('utf8');
if (option('--permission-prompts') === 'host') {
  const lines = createInterface({ input: process.stdin });
  lines.on('line', (line) => {
    const frame = JSON.parse(line);
    if (frame.type === 'user') {
      prompt = frame.message.content[0].text;
      send({ type: 'system', subtype: 'init' });
      const request = {
        type: 'control_request',
        request_id: 'req',
        request: {
          subtype: 'can_use_tool',
          tool_name: 'Write',
          tool_use_id: 'write-1',
          input: { file_path: 'decision.md', content: prompt },
          permission_suggestions: [{ type: 'setMode' }],
        },
      };
      send(request);
      if (prompt === 'duplicate') send(request);
      if (prompt === 'cancel') {
        send({ type: 'control_cancel_request', request_id: 'req' });
        result({ result: 'cancelled' });
      }
    } else result({ result: JSON.stringify(frame) });
  });
} else {
  process.stdin.on('data', (text: string) => {
    prompt += text;
  });
  process.stdin.on('end', () => {
    void run();
  });
}
async function run() {
  if (args.includes('--resume')) {
    try {
      readFileSync(state, 'utf8');
    } catch {
      result({ subtype: 'error_during_execution', is_error: true, errors: ['Unknown session'] });
      return;
    }
  }
  writeFileSync(state, JSON.stringify({ id, prompt, args }));
  send({ type: 'system', subtype: 'init' });
  send({ type: 'stream_event', event: { type: 'message_start', message: { id: 'message-1' } } });
  if (prompt === 'offset') {
    delta('Hello ', 1);
    delta('🌍', 1);
    for (const id of ['message-1', 'message-1', 'message-2']) {
      send({ type: 'assistant', message: { id, content: [{ type: 'text', text: 'Hello 🌍' }] } });
    }
    result();
    return;
  }
  if (prompt === 'mismatch') {
    send({ type: 'system', subtype: 'init', session_id: 'wrong' });
    return;
  }
  if (prompt === 'malformed') {
    process.stdout.write('{bad json}\n');
    return;
  }
  if (prompt === 'truncated') {
    process.stdout.write('{"type":');
    return;
  }
  if (prompt === 'missing-result') {
    delta('partial');
    return;
  }
  if (prompt === 'invalid-result') {
    send({ type: 'result', subtype: 'success' });
    return;
  }
  if (prompt === 'permission-denied') {
    result({
      subtype: 'error_during_execution',
      is_error: true,
      errors: ['Permission denied'],
      permission_denials: [{ tool_name: 'Write', tool_use_id: 'denied', tool_input: {} }],
    });
    return;
  }
  if (prompt === 'result-error') {
    result({ subtype: 'error_during_execution', is_error: true, errors: ['Mock runtime failure'] });
    return;
  }
  if (prompt === 'exit-error') {
    result();
    process.exitCode = 7;
    return;
  }
  if (prompt === 'final-only') {
    result();
    return;
  }
  if (prompt === 'hold') {
    delta('partial');
    setInterval(() => {}, 1000);
    return;
  }
  if (prompt === 'mcp') {
    const config = JSON.parse(option('--mcp-config')).mcpServers.orpheus;
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
    const client = new Client({ name: 'fake-claude', version: '1' });
    const transport = new StdioClientTransport(config);
    try {
      await client.connect(transport);
      const tools = await client.listTools();
      const found = await client.callTool({
        name: 'list_teammates',
        arguments: {},
        _meta: { threadId: 'forged' },
      });
      const denied = await client.callTool({ name: 'approve', arguments: {} });
      result({ result: JSON.stringify({ tools: tools.tools.map((t) => t.name), found, denied }) });
    } finally {
      await client.close();
    }
    return;
  }
  if (prompt === 'tools') {
    send({
      type: 'assistant',
      message: {
        id: 'tools',
        content: [
          { type: 'tool_use', id: 'read-1', name: 'Read', input: { file_path: 'fake.txt' } },
        ],
      },
    });
    send({
      type: 'user',
      message: {
        content: [
          { type: 'tool_result', tool_use_id: 'read-1', content: 'mock file', is_error: false },
        ],
      },
    });
  }
  if (prompt === 'subagent') {
    send({
      type: 'assistant',
      parent_tool_use_id: 'agent-1',
      message: { id: 'sub', content: [{ type: 'text', text: 'not the main answer' }] },
    });
  }
  if (prompt === 'chunked') {
    const frame = Buffer.from(
      JSON.stringify({
        type: 'stream_event',
        session_id: id,
        event: {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'text_delta', text: 'Hello 🌍' },
        },
      }) + '\n',
    );
    for (const byte of frame) {
      process.stdout.write(Buffer.from([byte]));
      await new Promise((resolve) => setImmediate(resolve));
    }
  } else delta('Hello 🌍');
  send({
    type: 'assistant',
    message: { id: 'message-1', content: [{ type: 'text', text: 'Hello 🌍' }] },
  });
  result();
  if (prompt === 'late-error') {
    await new Promise((resolve) => setTimeout(resolve, 20));
    result({ subtype: 'error_during_execution', is_error: true, errors: ['Late failure'] });
  }
  if (prompt === 'stderr') process.stderr.write('diagnostic'.repeat(200000));
}
