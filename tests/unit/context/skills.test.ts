import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { discoverSkills, resolveSkills, skillPrompt } from '../../../src/context/skills.ts';

test('personal skills support directory links, prefer Codex, and reject invalid or stale selections', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'orpheus-skills-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const roots = [join(root, 'codex'), join(root, 'shared')];
  const install = async (dir: string, name: string, body: string) => {
    await mkdir(dir, { recursive: true });
    await writeFile(
      join(dir, 'SKILL.md'),
      '---\r\nname: "' + name + '"\r\ndescription: >-\r\n  My skill\r\n  summary\r\n---\r\n' + body,
    );
  };
  await install(join(roots[0], 'review'), 'review-it', 'Look for bugs');
  await install(join(roots[1], 'review'), 'review-it', 'Other instructions');
  await install(join(roots[1], '.hidden'), 'hidden', 'Hidden');
  await install(join(roots[0], 'invalid'), '../escape', 'Bad');
  await install(join(roots[0], 'huge'), 'large', 'x'.repeat(131073));
  await install(join(root, 'linked'), 'teach-it', 'Explain');
  await symlink(
    join(root, 'linked'),
    join(roots[1], 'linked'),
    process.platform === 'win32' ? 'junction' : 'dir',
  );
  const catalog = await discoverSkills(roots);
  assert.deepEqual([...catalog.keys()], ['review-it', 'teach-it']);
  const review = catalog.get('review-it')!;
  assert.equal(review.description, 'My skill summary');
  const choice = { name: review.name, digest: review.digest };
  const text = '$review-it $teach-it help';
  const resolved = await resolveSkills([choice, catalog.get('teach-it')!], text, roots);
  assert.deepEqual(resolved, [
    { name: 'review-it', instructions: 'Look for bugs' },
    { name: 'teach-it', instructions: 'Explain' },
  ]);
  assert.equal(skillPrompt(text), text);
  assert.match(skillPrompt(text, resolved), /Look for bugs[\s\S]*Explain/);
  await assert.rejects(resolveSkills([choice], '$review-it-more', roots), /changed/);
  await assert.rejects(resolveSkills([choice, choice], text, roots), /changed/);
  await install(join(roots[0], 'review'), 'review-it', 'Changed');
  await assert.rejects(resolveSkills([choice], text, roots), /changed/);
});

test('extension skills work offline and preserve personal overrides through selection', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'orpheus-personal-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const extension = process.cwd();
  const catalog = await discoverSkills([], extension);
  assert.equal(catalog.size, 15);
  for (const [name, choice] of catalog) {
    const [resolved] = await resolveSkills([choice], '$' + name, [], extension);
    assert.equal(resolved.instructions, choice.instructions);
  }
  const install = join(root, 'review-it');
  await mkdir(install);
  await writeFile(join(install, 'SKILL.md'), '---\nname: review-it\n---\nMy own review');
  const mixed = await discoverSkills([root], extension);
  assert.equal(mixed.get('review-it')?.instructions, 'My own review');
  const alias = mixed.get('engineering-review-it')!;
  assert.equal(alias.digest, catalog.get('review-it')?.digest);
  assert.equal(
    (await resolveSkills([alias], '$engineering-review-it', [root], extension))[0].instructions,
    alias.instructions,
  );
  await assert.rejects(
    resolveSkills([catalog.get('review-it')!], '$review-it', [root], extension),
    /changed/,
  );
  const same = await discoverSkills(
    [join(extension, 'resources', 'engineering-skills', 'skills')],
    extension,
  );
  assert.equal(same.size, 15);
});
