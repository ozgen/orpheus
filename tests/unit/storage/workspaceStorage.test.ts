import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, readFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  workspaceScope,
  otherConversations,
  workspaceSecrets,
  importLegacyChats,
} from '../../../src/storage/workspaceStorage.ts';
import { FileStorage } from '../../../src/storage/storage.ts';
import { AttachmentStorage } from '../../../src/storage/attachmentStorage.ts';
import { SessionStore } from '../../../src/sessions/sessions.ts';
import { AgentStore } from '../../../src/agents/agents.ts';
import { AccountStore } from '../../../src/accounts/accounts.ts';
import { profileEdits } from '../../../src/storage/profileEdits.ts';
import { reconcileBindings, observeProfile } from '../../../src/storage/profileSync.ts';

async function fixture(t: import('node:test').TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'orpheus-workspaces-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const a = join(root, 'a'),
    b = join(root, 'b');
  await Promise.all([mkdir(a), mkdir(b)]);
  return { root, a, b };
}

test('legacy history follows its folder once, including attachments, with unbound chats in the empty window', async (t) => {
  const { root, a, b } = await fixture(t);
  const legacy = new FileStorage(root);
  const file = await new AttachmentStorage(join(root, 'attachments')).write(
    'default',
    'note.txt',
    Buffer.from('note'),
  );
  for (const [id, path] of [
    ['default', a],
    ['second', b],
    ['general', null],
  ]) {
    await legacy.write('sessions/' + id, {
      id,
      workspacePath: path,
      history: [{ content: 'original', attachments: [{ storagePath: file.path }] }],
    });
  }
  const alias = join(root, 'alias');
  await symlink(a, alias, process.platform === 'win32' ? 'junction' : 'dir');
  const first = await workspaceScope(root, alias);
  assert.equal(first.root, (await workspaceScope(root, a)).root);
  const second = await workspaceScope(root, b),
    general = await workspaceScope(root),
    multi = await workspaceScope(root, a, 'file:///test.code-workspace');
  await Promise.all([first, second, general, multi].map(importLegacyChats));
  for (const [scope, expected] of [
    [first, ['default']],
    [second, ['second']],
    [general, ['general']],
    [multi, []],
  ] as const)
    assert.deepEqual(await new FileStorage(scope.root).list('sessions'), expected);
  const sessions = new SessionStore(new FileStorage(first.root));
  const path = (await sessions.get('default'))!.history[0].attachments![0].storagePath;
  assert.ok(path.startsWith(first.root));
  assert.equal(await readFile(path, 'utf8'), 'note');
  await sessions.remove('default');
  await importLegacyChats(first);
  assert.equal(await sessions.get('default'), undefined);
  assert.ok(await legacy.read('sessions/default'));
});

test('recovery, permissions, history, and orphan cleanup never cross workspace boundaries', async (t) => {
  const { root, a, b } = await fixture(t);
  const x = await workspaceScope(root, a),
    y = await workspaceScope(root, b);
  const one = new FileStorage(x.root),
    two = new FileStorage(y.root);
  for (const storage of [one, two])
    await storage.write('sessions/default', {
      id: 'default',
      history: [],
      tasks: [{ id: 'one', status: 'running' }],
    });
  await new SessionStore(two).recoverInterruptedTasks();
  assert.equal((await new SessionStore(one).get('default'))!.tasks![0].status, 'running');
  assert.equal((await new SessionStore(two).get('default'))!.tasks![0].status, 'interrupted');
  const attachments = new AttachmentStorage(join(x.root, 'attachments'));
  const { id } = await attachments.write('default', 'note', Buffer.from('one'));
  await new AttachmentStorage(join(y.root, 'attachments')).sweepOrphans(new Set());
  assert.equal((await attachments.read('default', id)).toString(), 'one');
  const map = new Map<string, string>();
  const secrets = {
    get: async (k: string) => map.get(k),
    store: async (k: string, v: string) => {
      map.set(k, v);
    },
    delete: async (k: string) => {
      map.delete(k);
    },
  };
  await workspaceSecrets(secrets, x.id).store('grant', 'allowed');
  assert.equal(await workspaceSecrets(secrets, y.id).get('grant'), undefined);
  await workspaceSecrets(secrets, y.id).delete('grant');
  assert.equal(await workspaceSecrets(secrets, x.id).get('grant'), 'allowed');
});

test('shared profile serializes duplicate aliases and propagates account updates', async (t) => {
  const { root } = await fixture(t);
  const stores = () => {
    const storage = new FileStorage(root),
      edit = profileEdits(root),
      accounts = new AccountStore(storage, edit);
    return { accounts, agents: new AgentStore(storage, accounts, edit) };
  };
  const a = stores(),
    b = stores();
  await a.accounts.create({ id: 'acct', provider: 'codex', label: 'test', credentialHandle: {} });
  const agent = { accountId: 'acct', alias: 'coder', provider: 'codex' as const };
  const edits = await Promise.allSettled([
    a.agents.create({ ...agent, id: '1' }),
    b.agents.create({ ...agent, id: '2' }),
  ]);
  assert.equal(edits.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal((await b.agents.list()).length, 1);
  await Promise.all([a.accounts.rename('acct', 'new'), b.accounts.authenticationChanged('acct')]);
  assert.equal((await b.accounts.get('acct'))?.label, 'new');
  assert.ok((await a.accounts.get('acct'))?.authRevision);
});

test('a remote binding change invalidates stale threads once, including across restart', async (t) => {
  const { root, a } = await fixture(t);
  const local = new FileStorage(a);
  const accounts = new AccountStore(new FileStorage(root));
  await accounts.create({ id: 'acct', provider: 'codex', label: 'test', credentialHandle: {} });
  const changed: string[] = [];
  const invalidate = async (id: string) => {
    changed.push(id);
  };
  const agent = { id: 'a', provider: 'codex' as const, accountId: 'acct', alias: 'coder' };
  const sync = async () =>
    reconcileBindings(local, await accounts.list(), [agent], invalidate, invalidate);
  await sync();
  await accounts.rename('acct', 'another');
  await sync();
  assert.deepEqual(changed, []);
  await accounts.authenticationChanged('acct');
  agent.accountId = 'new';
  await sync();
  await sync();
  assert.deepEqual(changed, ['acct', 'a']);
  const profile = new FileStorage(root);
  await profile.write('profile-change', 'first');
  const signal = new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Missing profile change')), 5000);
    const listener = observeProfile(root, async () => resolve(), reject);
    t.after(() => {
      clearTimeout(timeout);
      listener.dispose();
    });
  });
  await profile.write('profile-change', 'changed');
  await signal;
});

test('cross-window writers can work independently, but overlapping and unrestricted writes conflict', async (t) => {
  const { root, a, b } = await fixture(t);
  const { repositoryWriters } = await import('../../../src/storage/repositoryWriters.ts');
  const first = repositoryWriters(root),
    second = repositoryWriters(root);
  const done = await first([a], false);
  try {
    await assert.rejects(second([join(a, 'sub')], false), /conflict/);
    await assert.rejects(second([b], true), /conflict/);
    const independent = await second([b], false);
    await independent();
  } finally {
    await done();
  }
  const unrestricted = await second([b], true);
  try {
    await assert.rejects(first([a], false), /conflict/);
  } finally {
    await unrestricted();
  }
});

test('profile history separates identical IDs, skips broken files and never revives imported backups', async (t) => {
  const { root, a, b } = await fixture(t);
  const x = await workspaceScope(root, a),
    y = await workspaceScope(root, b);
  const legacy = new FileStorage(root);
  const chat = (path: string, content: string) => ({
    id: 'default',
    workspacePath: path,
    participatingAgentIds: [],
    history: [{ content }],
  });
  await legacy.write('sessions/default', chat(b, 'old'));
  await new FileStorage(x.root).write('sessions/default', chat(a, 'local'));
  const list = async () => {
    const result = [];
    for await (const entry of otherConversations(x)) result.push(entry);
    return result;
  };
  assert.deepEqual(
    (await list()).map((entry) => entry.owner),
    ['legacy'],
  );
  await importLegacyChats(y);
  const store = new FileStorage(y.root);
  await store.write('sessions/default', chat(b, 'new'));
  await store.write('sessions/broken', { id: 'broken' });
  const entries = await list();
  assert.deepEqual(
    entries.map((entry) => entry.owner),
    [y.id],
  );
  assert.equal((await entries[0].read())?.history[0].content, 'new');
  await store.remove('sessions/default');
  assert.equal(await entries[0].read(), undefined);
  assert.deepEqual(await list(), []);
});

test('History edits lock the owner, reject stale or untrusted actions and isolate duplicate IDs', async (t) => {
  const { root, a, b } = await fixture(t);
  const x = await workspaceScope(root, a),
    y = await workspaceScope(root, b);
  const local = new FileStorage(x.root),
    remote = new FileStorage(y.root);
  const key = 'sessions/default';
  const chat = { id: 'default', title: 'Original', history: [], participatingAgentIds: [] };
  await local.write(key, chat);
  await remote.write(key, chat);
  const attach = (dir: string) =>
    new AttachmentStorage(join(dir, 'attachments')).write(
      'default',
      'sample.txt',
      Buffer.from('test'),
    );
  const here = await attach(x.root),
    there = await attach(y.root);
  let held = true;
  const claim = async (directory: string) => {
    assert.equal(directory, y.root);
    if (held) return;
    held = true;
    return {
      close() {
        held = false;
      },
    };
  };
  const lookup = async () => {
    for await (const entry of otherConversations(x, claim)) return entry;
    throw Error('Missing chat');
  };
  const first = await lookup();
  await assert.rejects(
    first.edit({ delete: true }, () => true),
    /another VS Code window/,
  );
  assert.deepEqual(await remote.read(key), chat);
  held = false;
  await assert.rejects(
    first.edit({ delete: true }, () => false),
    /changed/,
  );
  await first.edit({ title: 'Updated' }, () => true);
  assert.deepEqual(await remote.read(key), { ...chat, title: 'Updated' });
  await assert.rejects(
    first.edit({ delete: true }, () => true),
    /changed/,
  );
  assert.equal(await readFile(there.path, 'utf8'), 'test');
  await (await lookup()).edit({ delete: true }, () => true);
  assert.equal(held, false);
  assert.equal(await remote.read(key), undefined);
  await assert.rejects(readFile(there.path), { code: 'ENOENT' });
  assert.deepEqual(await local.read(key), chat);
  assert.equal(await readFile(here.path, 'utf8'), 'test');
});
