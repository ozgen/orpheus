import { createHash, randomUUID } from 'node:crypto';
import { realpathSync } from 'node:fs';
import type { SecretStore } from '../accounts/secretStore.types.ts';
import type { AccountStore } from '../accounts/accounts.ts';
import type { Agent } from '../agents/agents.types.ts';
import type { AgentStore } from '../agents/agents.ts';
import type { SessionStore } from '../sessions/sessions.ts';

export interface DelegationGrant {
  id: string;
  fromAgentId: string;
  toAgentId: string;
  fromAccountId: string;
  toAccountId: string;
  fromProvider: string;
  toProvider: string;
  scope: 'session' | 'workspace';
  sessionId?: string;
  workspace: string | null;
  configuration: string;
  sessionPolicy: string;
  createdAt: string;
  revokedAt?: string;
  reason?: string;
}
export interface DelegationAdmission {
  grantId?: string;
  signal: AbortSignal;
  validate(): Promise<void>;
  release(): void;
}
const KEY = 'orpheus.delegation-authorizations.v1';
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function delegationSecurity(agent: Agent): unknown {
  return [
    agent.id,
    agent.accountId,
    agent.provider,
    agent.instructions ?? '',
    agent.role ?? '',
    agent.model ?? null,
    agent.reasoningEffort ?? null,
    agent.permissionMode ?? 'readOnly',
    agent.approvalPolicy ?? 'on-request',
    agent.networkAccess ?? false,
    agent.delegationAuthorization ?? 'ask',
  ];
}
interface Pending {
  from: string;
  to: string;
  sessionId: string;
  workspace?: string | null;
  fromAccount?: string;
  toAccount?: string;
  grantId?: string;
  admitted?: boolean;
  controller: AbortController;
}

export class DelegationAuthorization {
  private tail: Promise<unknown> = Promise.resolve();
  private readonly changing = new Set<{
    agentId?: string;
    accountId?: string;
    sessionId?: string;
  }>();
  private readonly pending = new Set<Pending>();
  private failed: Error | undefined;
  private readonly secrets: SecretStore;
  private readonly agents: AgentStore;
  private readonly sessions: SessionStore;
  private readonly accounts?: AccountStore;
  constructor(
    secrets: SecretStore,
    agents: AgentStore,
    sessions: SessionStore,
    accounts?: AccountStore,
  ) {
    this.secrets = secrets;
    this.agents = agents;
    this.sessions = sessions;
    this.accounts = accounts;
  }
  private async exclusive<T>(action: () => Promise<T>): Promise<T> {
    const next = this.tail
      .catch(() => {})
      .then(async () => {
        if (this.failed) throw this.failed;
        return action();
      });
    this.tail = next;
    return next;
  }
  private async load(): Promise<DelegationGrant[]> {
    try {
      const raw = await this.secrets.get(KEY);
      if (raw === undefined) return [];
      const value = JSON.parse(raw) as { version: number; grants: DelegationGrant[] };
      if (
        value.version !== 1 ||
        !Array.isArray(value.grants) ||
        value.grants.some(
          (g) =>
            !g ||
            ![
              'id',
              'fromAgentId',
              'toAgentId',
              'fromAccountId',
              'toAccountId',
              'fromProvider',
              'toProvider',
              'configuration',
              'sessionPolicy',
              'createdAt',
            ].every((k) => typeof (g as unknown as Record<string, unknown>)[k] === 'string') ||
            !['session', 'workspace'].includes(g.scope) ||
            (g.workspace !== null && typeof g.workspace !== 'string') ||
            (g.scope === 'session' && typeof g.sessionId !== 'string') ||
            (g.scope === 'workspace' && !g.workspace) ||
            (g.revokedAt !== undefined && typeof g.revokedAt !== 'string') ||
            (g.reason !== undefined && typeof g.reason !== 'string'),
        )
      )
        throw new Error('Invalid authorization records');
      if (new Set(value.grants.map((g) => g.id)).size !== value.grants.length)
        throw new Error('Duplicate grants');
      return value.grants;
    } catch {
      this.fail();
      throw this.failed;
    }
  }
  private fail(): void {
    this.failed = new Error(
      'Delegation authorization storage is unavailable or invalid; execution blocked',
    );
    for (const entry of this.pending) entry.controller.abort(this.failed);
  }
  private async save(grants: DelegationGrant[]): Promise<void> {
    try {
      await this.secrets.store(KEY, JSON.stringify({ version: 1, grants }));
    } catch {
      this.fail();
      throw this.failed;
    }
  }
  private async context(sessionId: string, from: string, to: string) {
    const [session, a, b] = await Promise.all([
      this.sessions.get(sessionId),
      this.agents.get(from),
      this.agents.get(to),
    ]);
    if (!session || !a || !b || from === to) throw new Error('Delegation scope is unavailable');
    this.checkChanging(sessionId, a, b);
    await this.agents.validateBinding(a);
    await this.agents.validateBinding(b);
    const workspace = session.workspacePath ? realpathSync(session.workspacePath) : null;
    const accountIdentity = async (id: string) => {
      const account = await this.accounts?.get(id);
      return account
        ? [
            account.id,
            account.provider,
            account.authenticationMethod ?? 'siwc',
            account.nativeIdentity ?? null,
          ]
        : null;
    };
    const configuration = hash([
      delegationSecurity(a),
      delegationSecurity(b),
      await accountIdentity(a.accountId),
      await accountIdentity(b.accountId),
    ]);
    const sessionPolicy = hash([
      ...(session.repositoryRevision ? [session.repositoryRevision] : []),
      session.agentPermissions?.[a.id] ?? null,
      session.agentPermissions?.[b.id] ?? null,
    ]);
    return { a, b, workspace, configuration, sessionPolicy };
  }
  private matches(
    g: DelegationGrant,
    sessionId: string,
    from: string,
    to: string,
    context: Awaited<ReturnType<DelegationAuthorization['context']>>,
  ) {
    return (
      !g.revokedAt &&
      g.fromAgentId === from &&
      g.toAgentId === to &&
      g.workspace === context.workspace &&
      (g.scope === 'workspace' || g.sessionId === sessionId) &&
      g.fromAccountId === context.a.accountId &&
      g.toAccountId === context.b.accountId &&
      g.fromProvider === context.a.provider &&
      g.toProvider === context.b.provider &&
      g.configuration === context.configuration &&
      g.sessionPolicy === context.sessionPolicy
    );
  }
  async list(): Promise<DelegationGrant[]> {
    return this.exclusive(() => this.load());
  }
  async evaluation(
    sessionId: string,
    from: string,
    to: string,
  ): Promise<{ decision: 'allow' | 'ask' | 'deny'; grantId?: string }> {
    const context = await this.context(sessionId, from, to);
    if (!['allow', 'ask', undefined].includes(context.b.delegationAuthorization))
      return { decision: 'deny' };
    return this.exclusive(async () => {
      const grants = await this.load();
      await this.expire(grants, sessionId, from, to, context);
      const grant = grants.find((g) => this.matches(g, sessionId, from, to, context));
      return { decision: grant ? 'allow' : 'ask', grantId: grant?.id };
    });
  }
  async decision(sessionId: string, from: string, to: string): Promise<'allow' | 'ask' | 'deny'> {
    return (await this.evaluation(sessionId, from, to)).decision;
  }
  private async reviewToken(
    sessionId: string,
    from: string,
    targets: string[],
    scope: string,
    bidirectional: boolean,
    grants: DelegationGrant[],
  ): Promise<string> {
    const contexts = [];
    for (const to of [...new Set(targets)].sort())
      contexts.push(await this.context(sessionId, from, to));
    return hash([
      sessionId,
      from,
      [...new Set(targets)].sort(),
      scope,
      bidirectional,
      contexts.map((c) => [c.workspace, c.configuration, c.sessionPolicy]),
      grants,
    ]);
  }
  async review(
    sessionId: string,
    from: string,
    targets: string[],
    scope: 'session' | 'workspace',
    bidirectional: boolean,
  ): Promise<string> {
    if ((await this.sessions.get(sessionId))?.workspacePath === undefined)
      throw new Error('Select a workspace or General conversation before authorizing delegation');
    return this.exclusive(async () =>
      this.reviewToken(sessionId, from, targets, scope, bidirectional, await this.load()),
    );
  }
  private async expire(
    grants: DelegationGrant[],
    sessionId: string,
    from: string,
    to: string,
    c: Awaited<ReturnType<DelegationAuthorization['context']>>,
  ): Promise<void> {
    let changed = false;
    for (const grant of grants)
      if (
        !grant.revokedAt &&
        grant.fromAgentId === from &&
        grant.toAgentId === to &&
        grant.workspace === c.workspace &&
        (grant.scope === 'workspace' || grant.sessionId === sessionId) &&
        !this.matches(grant, sessionId, from, to, c)
      ) {
        grant.revokedAt = new Date().toISOString();
        grant.reason = 'Security configuration changed';
        changed = true;
        for (const entry of this.pending)
          if (entry.grantId === grant.id) entry.controller.abort(new Error(grant.reason));
      }
    if (changed) await this.save(grants);
  }
  async grant(
    sessionId: string,
    from: string,
    targets: string[],
    scope: 'session' | 'workspace',
    bidirectional: boolean,
    reviewToken?: string,
  ): Promise<void> {
    if (!['session', 'workspace'].includes(scope) || !targets.length || targets.includes(from))
      throw new Error('Select distinct teammates and a valid scope');
    if ((await this.sessions.get(sessionId))?.workspacePath === undefined)
      throw new Error('Select a workspace or General conversation before authorizing delegation');
    await this.exclusive(async () => {
      const grants = await this.load();
      if (
        reviewToken &&
        reviewToken !==
          (await this.reviewToken(sessionId, from, targets, scope, bidirectional, grants))
      )
        throw new Error('Authorization review is stale; review the scope again');
      for (const to of new Set(targets))
        for (const [a, b] of bidirectional
          ? [
              [from, to],
              [to, from],
            ]
          : [[from, to]]) {
          const c = await this.context(sessionId, a, b);
          if (!['allow', 'ask', undefined].includes(c.b.delegationAuthorization))
            throw new Error('Receiving agent denies delegation');
          if (scope === 'workspace' && !c.workspace)
            throw new Error('Persistent authorization requires a workspace');
          if (grants.some((g) => g.scope === scope && this.matches(g, sessionId, a, b, c)))
            continue;
          grants.push({
            id: randomUUID(),
            fromAgentId: a,
            toAgentId: b,
            fromAccountId: c.a.accountId,
            toAccountId: c.b.accountId,
            fromProvider: c.a.provider,
            toProvider: c.b.provider,
            scope,
            sessionId: scope === 'session' ? sessionId : undefined,
            workspace: c.workspace,
            configuration: c.configuration,
            sessionPolicy: c.sessionPolicy,
            createdAt: new Date().toISOString(),
          });
        }
      await this.save(grants);
    });
  }
  async revoke(id: string): Promise<void> {
    await this.exclusive(async () => {
      const grants = await this.load(),
        grant = grants.find((g) => g.id === id);
      if (!grant) throw new Error('Authorization no longer exists');
      grant.revokedAt = new Date().toISOString();
      grant.reason = 'Revoked by user';
      for (const entry of this.pending)
        if (
          entry.grantId === id ||
          (!entry.admitted &&
            entry.from === grant.fromAgentId &&
            entry.to === grant.toAgentId &&
            (grant.scope === 'session'
              ? entry.sessionId === grant.sessionId
              : entry.workspace === undefined || entry.workspace === grant.workspace))
        )
          entry.controller.abort(new Error('Delegation authorization revoked'));
      await this.save(grants);
    });
  }
  async beginChange(
    filter: { agentId?: string; accountId?: string; sessionId?: string },
    reason: string,
  ): Promise<() => void> {
    this.changing.add(filter);
    try {
      await this.invalidate(filter, reason);
    } catch (error) {
      this.changing.delete(filter);
      throw error;
    }
    return () => {
      this.changing.delete(filter);
    };
  }
  private checkChanging(sessionId: string, from: Agent, to: Agent): void {
    if (
      [...this.changing].some(
        (f) =>
          (!f.sessionId || f.sessionId === sessionId) &&
          (!f.agentId || [from.id, to.id].includes(f.agentId)) &&
          (!f.accountId || [from.accountId, to.accountId].includes(f.accountId)),
      )
    )
      throw new Error('Delegation security configuration is changing; retry after it completes');
  }
  async invalidate(
    filter: { agentId?: string; accountId?: string; sessionId?: string },
    reason: string,
  ): Promise<void> {
    await this.exclusive(async () => {
      const grants = await this.load();
      const workspace = filter.sessionId
        ? (await this.sessions.get(filter.sessionId))?.workspacePath
        : undefined;
      const canonical = workspace ? realpathSync(workspace) : null;
      const affected = (g: DelegationGrant) =>
        (!filter.agentId || [g.fromAgentId, g.toAgentId].includes(filter.agentId)) &&
        (!filter.accountId || [g.fromAccountId, g.toAccountId].includes(filter.accountId)) &&
        (!filter.sessionId ||
          g.sessionId === filter.sessionId ||
          (reason !== 'Conversation removed' &&
            g.scope === 'workspace' &&
            g.workspace === canonical));
      const ids = new Set<string>();
      for (const grant of grants)
        if (!grant.revokedAt && affected(grant)) {
          grant.revokedAt = new Date().toISOString();
          grant.reason = reason;
          ids.add(grant.id);
        }
      for (const entry of this.pending)
        if (
          (entry.grantId && ids.has(entry.grantId)) ||
          ((!filter.agentId || [entry.from, entry.to].includes(filter.agentId)) &&
            (!filter.accountId ||
              [entry.fromAccount, entry.toAccount].includes(filter.accountId)) &&
            (!filter.sessionId || entry.sessionId === filter.sessionId))
        )
          entry.controller.abort(new Error(reason));
      await this.save(grants);
    });
  }
  async acquire(
    sessionId: string,
    from: string,
    to: string,
    approve: (signal: AbortSignal) => Promise<boolean>,
    parent: AbortSignal,
  ): Promise<DelegationAdmission> {
    const entry: Pending = { sessionId, from, to, controller: new AbortController() };
    const abort = () => entry.controller.abort(parent.reason);
    parent.addEventListener('abort', abort, { once: true });
    if (parent.aborted) abort();
    this.pending.add(entry);
    const release = () => {
      this.pending.delete(entry);
      parent.removeEventListener('abort', abort);
    };
    try {
      const original = await this.context(sessionId, from, to);
      entry.workspace = original.workspace;
      entry.fromAccount = original.a.accountId;
      entry.toAccount = original.b.accountId;
      if (!['allow', 'ask', undefined].includes(original.b.delegationAuthorization))
        throw new Error('Receiving agent denies delegation');
      await this.exclusive(async () => {
        entry.controller.signal.throwIfAborted();
        const grants = await this.load();
        await this.expire(grants, sessionId, from, to, original);
        entry.grantId = grants.find((g) => this.matches(g, sessionId, from, to, original))?.id;
      });
      if (!entry.grantId) {
        const allowed = await new Promise<boolean>((resolve, reject) => {
          const cancelled = () => reject(entry.controller.signal.reason);
          entry.controller.signal.addEventListener('abort', cancelled, { once: true });
          if (entry.controller.signal.aborted) cancelled();
          Promise.resolve()
            .then(() => {
              entry.controller.signal.throwIfAborted();
              return approve(entry.controller.signal);
            })
            .then(resolve, reject)
            .finally(() => entry.controller.signal.removeEventListener('abort', cancelled));
        });
        if (!allowed) throw new Error('Delegation was denied');
      }
      const validate = async () => {
        entry.controller.signal.throwIfAborted();
        const current = await this.context(sessionId, from, to);
        if (
          current.configuration !== original.configuration ||
          current.sessionPolicy !== original.sessionPolicy ||
          current.workspace !== original.workspace
        )
          throw new Error('Delegation identity or authorization changed');
        await this.exclusive(async () => {
          entry.controller.signal.throwIfAborted();
          const grants = await this.load();
          if (
            entry.grantId &&
            !grants.some(
              (g) => g.id === entry.grantId && this.matches(g, sessionId, from, to, current),
            )
          )
            throw new Error('Delegation authorization is no longer valid');
        });
      };
      await validate();
      entry.admitted = true;
      return { grantId: entry.grantId, signal: entry.controller.signal, validate, release };
    } catch (error) {
      release();
      throw error;
    }
  }
}
