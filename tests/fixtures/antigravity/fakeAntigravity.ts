import { Readable, Writable } from 'node:stream';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { agent, ndJsonStream, PROTOCOL_VERSION } from '@agentclientprotocol/sdk';
const pending = new Map<string, () => void>();
const file = (id: string) => join(process.env.FIXTURE_HISTORY!, id + '.json');
const entitlement = { antigravity: { tier: { id: process.env.FIXTURE_TIER ?? 'free-tier' } } };
const app = agent()
  .onRequest('initialize', () => ({
    protocolVersion: PROTOCOL_VERSION,
    agentInfo: { name: 'agy-fixture', version: process.env.FIXTURE_VERSION ?? '1.5.32' },
    agentCapabilities: { loadSession: true },
  }))
  .onRequest('session/new', async () => {
    const sessionId = randomUUID();
    await writeFile(file(sessionId), '[]');
    return { sessionId, _meta: entitlement };
  })
  .onRequest('session/load', async ({ params, client }) => {
    await readFile(file(params.sessionId), 'utf8');
    await client.notify('session/update', {
      sessionId: params.sessionId,
      update: {
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: 'HISTORY_REPLAY_MUST_NOT_DUPLICATE' },
      },
    });
    return { _meta: entitlement };
  })
  .onRequest('session/prompt', async ({ params, client }) => {
    const text = params.prompt
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('');
    const history = JSON.parse(await readFile(file(params.sessionId), 'utf8')) as string[];
    history.push(text);
    await writeFile(file(params.sessionId), JSON.stringify(history));
    const notify = async (text: string) =>
      client.notify('session/update', {
        sessionId: params.sessionId,
        update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } },
      });
    if (text === 'capacity-retry' || text === 'cancel-during-retry') {
      const cancelled = new Promise<void>((resolve) => pending.set(params.sessionId, resolve));
      process.stderr.write(
        'Native log: Run: attempt 1 failed (Unavailable, HTTP 503): No capacity available for model fixture, retrying in 18.156641148s\n',
      );
      if (text === 'cancel-during-retry') {
        await cancelled;
        return { stopReason: 'cancelled' };
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 30));
      await client.notify('session/update', {
        sessionId: params.sessionId,
        update: {
          sessionUpdate: 'agent_thought_chunk',
          content: { type: 'text', text: 'PRIVATE_REASONING_MUST_NOT_BE_EXPOSED' },
        },
      });
      await notify('Recovered response');
    } else if (text === 'permission') {
      const permission = await client.request('session/request_permission', {
        sessionId: params.sessionId,
        toolCall: { toolCallId: 'native-request', title: 'Unverified MCP', kind: 'other' },
        options: [
          { optionId: 'always', name: 'Always', kind: 'allow_always' },
          { optionId: 'once', name: 'Once', kind: 'allow_once' },
        ],
      });
      await notify(JSON.stringify(permission));
    } else if (text === 'unexpected-tool') {
      await client.notify('session/update', {
        sessionId: params.sessionId,
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'unsafe',
          title: 'Unexpected file read',
          kind: 'read',
          status: 'in_progress',
        },
      });
      await new Promise<void>((resolve) => setTimeout(resolve, 200));
    } else if (text === 'cancel') {
      const cancelled = new Promise<void>((resolve) => pending.set(params.sessionId, resolve));
      await notify('first chunk');
      await cancelled;
      return { stopReason: 'cancelled' };
    } else {
      await notify(text === 'recall' ? history[0] : text);
      await client.notify('session/update', {
        sessionId: 'different-session',
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: 'WRONG_SESSION' },
        },
      });
      await notify(' 🌍');
    }
    return { stopReason: 'end_turn' };
  })
  .onNotification('session/cancel', ({ params }) => pending.get(params.sessionId)?.());
app.connect(
  ndJsonStream(
    Writable.toWeb(process.stdout),
    Readable.toWeb(process.stdin) as Parameters<typeof ndJsonStream>[1],
  ),
);
