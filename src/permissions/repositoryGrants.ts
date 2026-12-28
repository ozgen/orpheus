import { randomUUID } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import type { SecretStore } from '../accounts/secretStore.types.ts';
import type { Agent } from '../agents/agents.types.ts';
import type { Session } from '../sessions/sessions.types.ts';
import { effectiveAgentPermissions } from './agentPermissions.ts';
import {
  type Repository,
  isDrivePath,
  repositoryRoot,
  validateRepositories,
} from './repositories.ts';

type Access = Repository['access'][number];
export type RequestAccess = Access & { path: string; identity: string; alias: string };
export type RepositoryGrant = RequestAccess & { id: string; revision?: string };
export interface RepositoryTicket {
  sessionId: string;
  primary: string;
  revision?: string;
  prompt: string;
  repositories: Repository[];
  requested: RequestAccess[];
  saved: RepositoryGrant[];
}
const key = 'orpheus.repository-grants.v1';

function identity(path: string) {
  const info = statSync(path, { bigint: true });
  return [info.dev, info.ino, info.birthtimeNs].join('/');
}
function covers(g: Access, request: Access) {
  return (
    g.agentId === request.agentId &&
    g.accountId === request.accountId &&
    (g.mode === request.mode || g.mode === 'workspaceWrite')
  );
}
export function matchesGrant(g: RepositoryGrant, r: RequestAccess) {
  return covers(g, r) && g.alias === r.alias && g.path === r.path && g.identity === r.identity;
}

// Match only literal local roots. Never evaluate shell syntax, search a drive or
// turn a path inside a repository into a grant for its parent.
export function promptRoots(text: string) {
  const paths = new Set<string>();
  const tokens =
    /(?:^|[\s(])(?:["'`]((?:~?\/|[a-zA-Z]:[\\/])[^"'`\r\n]+)["'`]|((?:~?\/|[a-zA-Z]:[\\/])[^\s"'\x60,;)]*))/gu;
  for (const match of text.matchAll(tokens)) {
    const value = match[1] ?? match[2].replace(/[.!?]+$/, '');
    if (
      value.startsWith('//') ||
      value.split(/[\\/]/).includes('..') ||
      /[\u0000-\u001f]/.test(value)
    )
      continue;
    const path = value.startsWith('~/') ? join(homedir(), value.slice(2)) : value;
    if (process.platform === 'win32' && !isDrivePath(path)) continue;
    if (isAbsolute(path) && existsSync(join(path, '.git'))) paths.add(repositoryRoot(path));
  }
  return [...paths];
}

export function initialRepositories(session: Session, agents: Agent[]): Repository[] {
  if (session.repositories)
    return session.repositories.map((r) => ({ ...r, access: [...r.access] }));
  return [
    {
      path: repositoryRoot(session.workspacePath!),
      access: agents
        .filter((a) => a.provider === 'codex')
        .map((a) => ({
          agentId: a.id,
          accountId: a.accountId,
          mode:
            effectiveAgentPermissions(a, session.agentPermissions?.[a.id]).permissionMode ===
            'readOnly'
              ? 'readOnly'
              : 'workspaceWrite',
        })),
    },
  ];
}

export function buildRequest(
  session: Session,
  agents: Agent[],
  sender: Agent,
  text: string,
  paths: string[],
  recipient?: string,
) {
  if (!session.workspacePath)
    throw new Error('Choose a primary Git workspace before requesting repository access.');
  const primary = repositoryRoot(session.workspacePath);
  const external = paths.filter((p) => p !== primary);
  if (!external.length) return;
  const participants = [sender];
  if (recipient) {
    const target = agents.find((a) => a.alias === recipient);
    if (!target) throw new Error('Unknown delegation recipient @' + recipient);
    participants.push(target);
  } else if (/\b(delegate|assign|ask|handoff|hand off)\b/i.test(text)) {
    for (const m of text.matchAll(/(?:^|\s)@([\w.-]+)/g)) {
      const alias = m[1].replace(/\.$/, '');
      const recipient = agents.find((a) => a.alias === alias);
      if (!recipient) throw new Error('Unknown delegation recipient @' + alias);
      if (!participants.some((p) => p.id === recipient.id)) participants.push(recipient);
    }
  }
  if (participants.some((a) => a.provider !== 'codex'))
    throw new Error('Multiple repositories require Codex agents.');
  const repositories = initialRepositories(session, agents);
  const requested: RequestAccess[] = [];
  const write =
    /\b(update|edit|change|write|create|add|fix|implement|modify|remove|delete|refactor|patch|rename|migrate|sync)\b/i.test(
      text,
    );
  for (const path of external) {
    let repo = repositories.find((r) => r.path === path);
    if (!repo) {
      repo = { path, access: [] };
      repositories.push(repo);
    }
    for (const a of participants) {
      const access: Access = {
        agentId: a.id,
        accountId: a.accountId,
        mode: write ? 'workspaceWrite' : 'readOnly',
      };
      if (repo.access.some((g) => covers(g, access))) continue;
      requested.push({ ...access, path, identity: identity(path), alias: a.alias });
      repo.access = repo.access.filter((g) => g.agentId !== a.id);
      repo.access.push(access);
    }
  }
  if (!requested.length) return;
  validateRepositories(repositories, primary);
  return {
    sessionId: session.id,
    primary,
    revision: session.repositoryRevision,
    prompt: text,
    repositories,
    requested,
    saved: [],
  } as RepositoryTicket;
}

export class RepositoryGrants {
  private readonly secrets?: SecretStore;
  private tail: Promise<unknown> = Promise.resolve();
  constructor(secrets?: SecretStore) {
    this.secrets = secrets;
  }
  private async read(): Promise<RepositoryGrant[]> {
    const raw = await this.secrets?.get(key);
    if (raw === undefined) return [];
    const grants = JSON.parse(raw);
    if (
      !Array.isArray(grants) ||
      !grants.every(
        (g) =>
          g &&
          ['readOnly', 'workspaceWrite'].includes(g.mode) &&
          ['agentId', 'accountId', 'id', 'path', 'alias', 'identity'].every(
            (k) => typeof g[k] === 'string' && g[k],
          ),
      )
    )
      throw new Error('Invalid repository grants.');
    return grants;
  }
  async list() {
    await this.tail;
    return this.read();
  }
  private update(fn: (grants: RepositoryGrant[]) => RepositoryGrant[]) {
    const next = this.tail.then(async () => {
      const old = await this.read();
      const grants = fn(old);
      if (grants === old) return;
      if (!this.secrets) throw new Error('Secure storage unavailable.');
      await this.secrets.store(key, JSON.stringify(grants));
    });
    this.tail = next.catch(() => {});
    return next;
  }
  remember(requests: RequestAccess[], revision?: string) {
    return this.update((grants) => {
      const keep = grants.filter(
        (g) =>
          !requests.some(
            (r) => r.path === g.path && r.agentId === g.agentId && r.accountId === g.accountId,
          ),
      );
      return [...keep, ...requests.map((r) => ({ ...r, id: randomUUID(), revision }))];
    });
  }
  remove(predicate: (g: RepositoryGrant) => boolean) {
    return this.update((grants) =>
      grants.some(predicate) ? grants.filter((g) => !predicate(g)) : grants,
    );
  }
  async validate(ticket: RepositoryTicket, session: Session, agents: Agent[]) {
    const grants = ticket.saved.length ? await this.list() : [];
    if (
      session.id !== ticket.sessionId ||
      !session.workspacePath ||
      repositoryRoot(session.workspacePath) !== ticket.primary ||
      session.repositoryRevision !== ticket.revision ||
      ticket.requested.some(
        (r) =>
          identity(r.path) !== r.identity ||
          !agents.some(
            (a) =>
              a.provider === 'codex' &&
              a.id === r.agentId &&
              a.alias === r.alias &&
              a.accountId === r.accountId,
          ),
      ) ||
      ticket.saved.some((s) => !grants.some((g) => g.id === s.id && matchesGrant(g, s)))
    )
      throw new Error('Repository access changed. Review and resubmit the prompt.');
    validateRepositories(ticket.repositories, session.workspacePath);
  }
}
