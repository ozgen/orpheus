import { AccountStore } from '../../src/accounts/accounts.ts';
import { AgentStore } from '../../src/agents/agents.ts';
import { SessionStore } from '../../src/sessions/sessions.ts';
import { Orchestration } from '../../src/orchestration/orchestration.ts';
import { createFakeCodexAdapter } from '../../tests/unit/orchestration/fakes/fakeCodexAdapter.ts';
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { acquire } from './mutex.mjs';
import { FileStorage } from '../../src/storage/storage.ts';
import { ExecutionOwnership } from '../../src/storage/executionOwnership.ts';

const [directory, port] = process.argv.slice(2);
const storage = new FileStorage(directory);
let gate, owner, conversation;
const send = (value) => process.send(value);
process.on('message', async (request) => {
  const respond = (value) => send({ id: request.id, ...value });
  try {
    if (request.action === 'hold') {
      gate = await acquire(Number(port));
      respond({ held: !!gate });
    } else if (request.action === 'release') {
      await gate?.release();
      respond({ released: true });
    } else if (request.action === 'mutate') {
      for (let i = 0; i < request.count; i++) {
        let lock;
        while (!(lock = await acquire(Number(port))))
          await new Promise((resolve) => setTimeout(resolve, 2));
        try {
          const state = await storage.read('metadata');
          await new Promise((resolve) => setImmediate(resolve));
          state.count++;
          if (request.revoke) state.revoked = true;
          if (request.grant) state.grants.push(request.grant);
          await storage.write('metadata', state);
        } finally {
          await lock.release();
        }
      }
      respond({ complete: true });
    } else if (request.action === 'publish') {
      gate = await acquire(Number(port));
      if (!gate) throw new Error('test writer did not acquire the endpoint');
      if (request.commit)
        await storage.write('metadata', { count: 10, revoked: false, grants: [] });
      else await writeFile(join(directory, `metadata.json.${randomUUID()}.tmp`), '{partial');
      respond({ prepared: true });
    } else if (request.action === 'own') {
      conversation = request.conversation;
      owner = ExecutionOwnership.acquire(
        join(directory, 'conversations', conversation),
        'spike-boot',
      );
      if (owner) {
        const previous = await storage.read(`sessions/${conversation}`);
        await owner.guard(storage).write(`sessions/${conversation}`, {
          id: conversation,
          participatingAgentIds: [],
          providerThreadRefs: {},
          history: [],
          ...previous,
          owner: process.pid,
        });
      }
      respond({ owned: !!owner });
    } else if (request.action === 'agents') {
      if (!owner) throw new Error('conversation is read only');
      const ownedStorage = owner.guard(storage);
      const accounts = new AccountStore(ownedStorage);
      const agents = new AgentStore(ownedStorage, accounts);
      const sessions = new SessionStore(ownedStorage);
      await accounts.create({
        id: conversation,
        provider: 'codex',
        label: 'Synthetic',
        credentialHandle: {},
      });
      const aliases = ['first', 'second'].map((name) => `${conversation}-${name}`);
      for (const alias of aliases)
        await agents.create({ id: alias, alias, accountId: conversation, provider: 'codex' });
      const adapter = createFakeCodexAdapter();
      let running = 0,
        maximum = 0,
        started = 0,
        release;
      const both = new Promise((resolve) => {
        release = resolve;
      });
      adapter.streamResponse = async function* () {
        maximum = Math.max(maximum, ++running);
        if (++started === 2) release();
        await both;
        running--;
        yield { type: 'done' };
      };
      const core = new Orchestration(
        agents,
        sessions,
        () => adapter,
        async () => [],
      );
      await Promise.all(
        aliases.map(async (alias) => {
          for await (const event of core.handlePrompt(
            conversation,
            alias,
            'Synthetic fixture task',
          ))
            if (event.type === 'error') throw new Error(event.message);
        }),
      );
      if (
        (await sessions.get(conversation)).tasks.filter((task) => task.status === 'completed')
          .length !== 2
      )
        throw new Error('independent agent tasks did not both complete');
      respond({ maximum });
    } else if (request.action === 'view') {
      respond({ value: await storage.read(`sessions/${request.conversation}`) });
    } else if (request.action === 'write') {
      if (!owner) {
        respond({ denied: true });
        return;
      }
      await owner.guard(storage).write(`sessions/${conversation}`, { history: ['owned'] });
      respond({ written: true });
    } else if (request.action === 'closeConversation') {
      await owner.close();
      respond({ closed: true });
    } else if (request.action === 'staleWrite') {
      try {
        await owner.guard(storage).write(`sessions/${conversation}`, { stale: true });
      } catch {
        respond({ fenced: true });
        return;
      }
      throw new Error('stale writer was admitted');
    } else throw new Error('unknown spike action');
  } catch (error) {
    respond({ error: error.message });
  }
});
send({ ready: true });
