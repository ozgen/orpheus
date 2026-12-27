import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, symlink, link } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ClaudeFileGrants,
  eligibleFileTool,
  type FileScope,
} from '../../../src/providers/claude/claudeFileGrants.ts';

const scope: FileScope = {
  accountId: 'a',
  agentId: 'cla',
  configuration: 'v1',
  workspace: '/repo',
  tool: 'Edit',
};
function store() {
  const data = new Map<string, string>();
  return {
    get: async (key: string) => data.get(key),
    store: async (key: string, value: string) => {
      data.set(key, value);
    },
    delete: async (key: string) => {
      data.delete(key);
    },
  };
}
test('Claude file consent is specific to the tool, agent, account, runtime and workspace', async () => {
  const secrets = store();
  const grants = new ClaudeFileGrants(secrets);
  await grants.remember(scope, 'chat', 'conversation');
  assert.ok(await grants.find(scope, 'chat'));
  assert.equal(await grants.find(scope, 'other'), undefined);
  assert.deepEqual(await new ClaudeFileGrants(secrets).list(), []);
  await grants.forgetSession('chat');
  assert.deepEqual(await grants.list(), []);
  await Promise.all([
    grants.remember(scope, 'chat', 'workspace'),
    grants.remember(scope, 'chat', 'workspace'),
  ]);
  const restored = new ClaudeFileGrants(secrets);
  assert.equal((await restored.list()).length, 1);
  for (const field of Object.keys(scope))
    assert.equal(await restored.find({ ...scope, [field]: 'other' }, 'chat'), undefined);
  const saved = await restored.find(scope, 'other');
  assert.ok(saved);
  await restored.revoke(saved.id);
  assert.deepEqual(await grants.list(), []);
  await grants.remember(scope, 'chat', 'workspace');
  await grants.remember({ ...scope, tool: 'Read' }, 'chat', 'conversation');
  await grants.invalidate('a');
  assert.deepEqual(await grants.list(), []);
});
test('remembered Claude file permissions reject escapes, hidden paths, links and unrelated tools', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'claude-files-'));
  const repo = join(dir, 'repo');
  try {
    await mkdir(repo);
    const file = join(repo, 'test5.txt');
    await writeFile(file, 'test');
    const check = (tool: string, file_path: string) => eligibleFileTool(tool, { file_path }, repo);
    for (const tool of ['Read', 'Edit', 'Write']) assert.equal(await check(tool, file), tool);
    for (const tool of ['Bash', 'mcp__test__Write', 'Agent', 'NotebookEdit'])
      assert.equal(await check(tool, file), undefined);
    assert.equal(await check('Write', join(repo, 'docs', 'decision.md')), 'Write');
    for (const path of [
      join(dir, 'outside'),
      join(repo, '.claude', 'settings.json'),
      repo,
      'test5.txt',
      repo + '/../repo/test5.txt',
    ])
      assert.equal(await check('Write', path), undefined);
    await symlink(dir, join(repo, 'escape'), 'junction');
    assert.equal(await check('Write', join(repo, 'escape', 'new.md')), undefined);
    await link(file, join(dir, 'shared'));
    assert.equal(await check('Edit', file), undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
