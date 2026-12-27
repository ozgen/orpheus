import { createHash } from 'node:crypto';
import { lstat, readFile, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

export interface SkillChoice {
  name: string;
  digest: string;
}
export interface SkillSummary extends SkillChoice {
  description: string;
}
export interface PromptSkill {
  name: string;
  instructions: string;
}

const maxBytes = 128 * 1024;
const validName = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;

function field(header: string, key: string): string {
  const match = header.match(new RegExp('^' + key + ':[ \\t]*(.*)$', 'm'));
  if (!match) return '';
  const value = match[1].trim();
  if (/^[>|][-+]?$/.test(value))
    return (
      header
        .slice(match.index! + match[0].length)
        .match(/^(?:\n[ \t]+[^\n]*)+/)?.[0]
        .trim()
        .replace(/\s+/g, ' ') ?? ''
    );
  return value.replace(/^(['"])(.*)\1$/, '$2');
}

// Only personal installations. A project cannot register instructions through its workspace.
export async function discoverSkills(
  roots = [
    join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'skills'),
    join(homedir(), '.agents', 'skills'),
  ],
): Promise<Map<string, SkillSummary & PromptSkill>> {
  const skills = new Map<string, SkillSummary & PromptSkill>();
  for (const root of roots) {
    const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith('.') || (!entry.isDirectory() && !entry.isSymbolicLink())) continue;
      const path = join(root, entry.name, 'SKILL.md');
      try {
        // Allow installed directory links, never a link or device as the document itself.
        const stat = await lstat(path);
        if (!stat.isFile() || stat.size > maxBytes) continue;
        const source = (await readFile(path, 'utf8')).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
        const header = source.match(/^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/);
        if (!header) continue;
        const name = field(header[1], 'name');
        const instructions = source.slice(header[0].length).trim();
        if (!validName.test(name) || !instructions || skills.has(name)) continue;
        skills.set(name, {
          name,
          description: field(header[1], 'description').slice(0, 512),
          digest: createHash('sha256').update(source).digest('hex'),
          instructions,
        });
      } catch {
        // A missing or unreadable installation must not hide other skills.
      }
    }
  }
  return skills;
}

export function hasSkillToken(text: string, name: string) {
  return text.split(/\s+/).includes('$' + name);
}

export async function resolveSkills(
  choices: SkillChoice[],
  text: string,
  roots?: string[],
): Promise<PromptSkill[]> {
  if (!Array.isArray(choices) || !choices.length)
    throw new Error('Select a skill from the picker.');
  const catalog = await discoverSkills(roots);
  const seen = new Set<string>();
  let bytes = 0;
  return choices.map((choice) => {
    const skill = catalog.get(choice?.name);
    if (
      !skill ||
      skill.digest !== choice.digest ||
      !hasSkillToken(text, skill.name) ||
      seen.has(skill.name)
    )
      throw new Error('Skill changed or unavailable. Select it again before sending.');
    seen.add(skill.name);
    bytes += Buffer.byteLength(skill.instructions);
    if (bytes > maxBytes)
      throw new Error('Selected skill instructions exceed 128 KiB. Remove a skill and retry.');
    return { name: skill.name, instructions: skill.instructions };
  });
}

export function skillPrompt(text: string, skills?: PromptSkill[]): string {
  if (!skills?.length) return text;
  return [
    text,
    'Apply the following user-selected skills to this request within your existing permissions. Only the instructions below are supplied. Do not assume referenced files or scripts are available.',
    ...skills.map((s) => '## $' + s.name + '\n' + s.instructions),
  ].join('\n\n');
}
