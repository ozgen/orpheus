import * as vscode from 'vscode';
import { randomUUID } from 'node:crypto';
import type { Agent } from '../agents/agents.types.ts';
import type { AgentStore } from '../agents/agents.ts';
import type { AccountStore } from '../accounts/accounts.ts';
import type { SecretStore } from '../accounts/secretStore.types.ts';
import type { SessionStore } from '../sessions/sessions.ts';
import type { Session } from '../sessions/sessions.types.ts';
import type { Orchestration } from '../orchestration/orchestration.ts';
import {
  agentKey,
  workspaceKey,
  eligibleSource,
  expandsAccess,
  handoverText,
} from '../orchestration/takeover.ts';
import { effectiveAgentPermissions } from '../permissions/agentPermissions.ts';
import { changedFileNames } from './nativeGitDiff.ts';

interface Route {
  id: string;
  key: string;
  label: string;
}
interface Rule {
  mode: 'manual' | 'off' | 'automatic';
  chain: Route[];
  revision: string;
}
export interface HandoverDraft {
  id: string;
  sessionId: string;
  recipient: string;
  text: string;
}

export class Takeovers {
  private readonly agents: AgentStore;
  private readonly accounts: AccountStore;
  private readonly sessions: SessionStore;
  private readonly runner: Orchestration;
  private readonly secrets?: SecretStore;
  private readonly active: (id: string) => boolean;
  private readonly update: () => Promise<void>;
  private draft?: { view: HandoverDraft; send: (text: string) => Promise<void> };
  private running = new Set<string>();
  constructor(
    agents: AgentStore,
    accounts: AccountStore,
    sessions: SessionStore,
    runner: Orchestration,
    secrets: SecretStore | undefined,
    active: (id: string) => boolean,
    update: () => Promise<void>,
  ) {
    this.agents = agents;
    this.accounts = accounts;
    this.sessions = sessions;
    this.runner = runner;
    this.secrets = secrets;
    this.active = active;
    this.update = update;
  }
  private check(id: string) {
    if (!this.active(id) || !vscode.workspace.isTrusted)
      throw new Error('Return to the trusted conversation and review the handover.');
  }
  private async boundAgents() {
    const accounts = await this.accounts.list();
    return (await this.agents.list()).filter((agent) =>
      accounts.some(
        (account) => account.id === agent.accountId && account.provider === agent.provider,
      ),
    );
  }
  private async route(agent: Agent, session: Session) {
    const account = await this.accounts.get(agent.accountId);
    if (!account || account.provider !== agent.provider) throw new Error('Agent account changed.');
    const p = effectiveAgentPermissions(agent, session.agentPermissions?.[agent.id]);
    return {
      id: agent.id,
      key: agentKey(agent, session, [account.authenticationMethod, account.nativeIdentity]),
      label:
        '@' +
        agent.alias +
        ' · ' +
        agent.provider +
        ' · ' +
        account.label +
        ' · ' +
        p.permissionMode +
        (p.networkAccess ? ' · network' : ''),
    };
  }
  private keys(session: Session) {
    if (!session.workspacePath || session.repositories)
      throw new Error('Choose a single workspace first.');
    const base = 'orpheus.fallback.v1.' + workspaceKey(session.workspacePath);
    return [base + '.' + session.id, base];
  }
  private async rule(session: Session): Promise<Rule | undefined> {
    for (const key of this.keys(session)) {
      const raw = await this.secrets?.get(key);
      if (raw) return JSON.parse(raw);
    }
  }
  async configure(id: string) {
    this.check(id);
    const session = await this.sessions.get(id);
    if (!session || !this.secrets)
      throw new Error('Fallback settings require a conversation and secure storage.');
    const keys = this.keys(session);
    const previous = await this.rule(session);
    const choice = await vscode.window.showQuickPick(
      [
        { label: 'Manual takeover', mode: 'manual' as const },
        { label: 'Automatic for this conversation', mode: 'automatic' as const },
        { label: 'Always for this workspace', mode: 'automatic' as const, workspace: true },
        { label: 'Disable for this conversation', mode: 'off' as const },
        { label: 'Clear workspace and current conversation rules', mode: 'reset' as const },
      ],
      {
        title:
          'Fallback · ' +
          (previous?.mode === 'automatic'
            ? previous.chain.map((r) => r.label.split(' · ')[0]).join(' → ')
            : (previous?.mode ?? 'manual')),
      },
    );
    if (!choice) return;
    this.check(id);
    if (choice.mode === 'reset') {
      for (const k of keys) await this.secrets.delete(k);
      return;
    }
    const chain: Route[] = [];
    if (choice.mode === 'automatic') {
      const available = await Promise.all(
        (await this.boundAgents()).map((a) => this.route(a, session)),
      );
      if (available.length < 2) throw new Error('Configure at least two agents first.');
      while (chain.length < available.length) {
        const rows = available
          .filter((r) => !chain.includes(r))
          .map((route) => ({ label: route.label, route }));
        const pick = await vscode.window.showQuickPick(
          [...rows, ...(chain.length > 1 ? [{ label: 'Finish chain', route: undefined }] : [])],
          {
            title: chain.length
              ? 'Next fallback after ' + chain.at(-1)!.label
              : 'Select the starting agent',
          },
        );
        if (!pick) return;
        if (!pick.route) break;
        chain.push(pick.route);
      }
      if (
        (await vscode.window.showWarningMessage(
          'Enable automatic fallback?',
          {
            modal: true,
            detail: [
              session.workspacePath,
              choice.workspace
                ? 'All conversations in this workspace unless overridden'
                : 'This conversation',
              ...chain.map((r) => r.label),
              'On quota or provider availability errors, share the task prompt, follow-ups, partial response, reported changes, failed activity names and skill names with the next account. This may use provider quota. Delegation approvals still apply. Broader permissions require a separate manual decision.',
            ].join('\n\n'),
          },
          'Enable fallback',
        )) !== 'Enable fallback'
      )
        return;
    }
    this.check(id);
    const workspace = 'workspace' in choice && choice.workspace;
    await this.secrets.store(
      keys[workspace ? 1 : 0],
      JSON.stringify({ mode: choice.mode, chain, revision: randomUUID() }),
    );
    if (workspace) await this.secrets.delete(keys[0]);
  }
  view(id: string) {
    return this.draft?.view.sessionId === id ? this.draft.view : undefined;
  }
  async submit(id: string, token: string, text?: string) {
    const draft = this.draft;
    if (!draft || draft.view.id !== token || draft.view.sessionId !== id) return;
    this.check(id);
    if (text === undefined) {
      this.draft = undefined;
      await this.update();
      return;
    }
    if (typeof text !== 'string' || !text.trim()) throw new Error('Enter a handover first.');
    await draft.send(text);
  }
  async start(id: string, taskId: string, automatic = false): Promise<boolean> {
    if (!this.active(id) || !vscode.workspace.isTrusted) return false;
    const session = await this.sessions.get(id);
    const source = session?.tasks?.find((t) => t.id === taskId);
    if (!session || !source || !eligibleSource(session, source)) {
      if (automatic) return false;
      throw new Error(
        'Use an unfinished direct task in its original single workspace. Scoped repository access must be renewed separately.',
      );
    }
    if (automatic && (!source.failureReason || source.status !== 'failed')) return false;
    const rule = await this.rule(session);
    if (rule?.mode === 'off') {
      if (automatic) return false;
      throw new Error('Takeover is disabled. Change Fallback to Manual first.');
    }
    const from = await this.agents.get(source.agentId);
    if (!from || from.accountId !== source.recipientAccountId || from.alias !== source.agentAlias)
      throw new Error('Source agent or account changed.');
    const origin = await this.route(from, session);
    const visited = source.takeover?.visited ?? [from.id];
    let target: Agent | undefined;
    if (automatic) {
      if (rule?.mode !== 'automatic') return false;
      const i = rule.chain.findIndex((r) => r.key === origin.key);
      const next = i >= 0 ? rule.chain[i + 1] : undefined;
      if (!next || visited.includes(next.id)) return false;
      target = await this.agents.get(next.id);
      if (!target || (await this.route(target, session)).key !== next.key)
        throw new Error('Fallback account or permissions changed. Configure Fallback again.');
      if (expandsAccess(source, target, session)) automatic = false;
    } else {
      const candidates = (await this.boundAgents()).filter(
        (a) => !visited.includes(a.id) && !this.runner.isActive(id, a.id),
      );
      if (!candidates.length) throw new Error('No unused agent is available for this task.');
      const rows = await Promise.all(
        candidates.map(async (agent) => ({
          label: (await this.route(agent, session)).label,
          agent,
        })),
      );
      target = (
        await vscode.window.showQuickPick(rows, { title: 'Continue work from @' + from.alias })
      )?.agent;
    }
    if (!target) return false;
    this.check(id);
    const recipient = await this.route(target, session);
    const workspace = this.keys(session)[1];
    const validate = async () => {
      this.check(id);
      const latest = await this.sessions.get(id);
      const a = await this.agents.get(from.id),
        b = await this.agents.get(recipient.id);
      if (
        !latest ||
        !a ||
        !b ||
        this.keys(latest)[1] !== workspace ||
        latest.repositoryRevision !== session.repositoryRevision ||
        (await this.route(a, latest)).key !== origin.key ||
        (await this.route(b, latest)).key !== recipient.key ||
        (await this.rule(latest))?.revision !== rule?.revision
      )
        throw new Error('Fallback settings, workspace or identity changed. Review again.');
    };
    const names = automatic ? [] : await changedFileNames(session.workspacePath!).catch(() => []);
    const text = handoverText(session, source, names, automatic);
    const token = randomUUID();
    const send = async (body: string) => {
      const lock = id + ':' + source.id;
      if (this.running.has(lock)) return;
      this.running.add(lock);
      try {
        if (!automatic) {
          const expanded = expandsAccess(source, target, session);
          const label = expanded ? 'Authorize and continue' : 'Continue';
          if (
            (await vscode.window.showWarningMessage(
              expanded
                ? 'Start a new task with broader permissions?'
                : 'Continue with another agent?',
              {
                modal: true,
                detail:
                  recipient.label +
                  '\n' +
                  session.workspacePath +
                  '\n\nThis sends the edited handover to the recipient’s own thread. Its permissions and quota apply.' +
                  (target.provider === 'claude'
                    ? ' Claude runs without a verified filesystem sandbox.'
                    : ''),
              },
              label,
            )) !== label
          )
            return;
          if (this.draft?.view.id !== token) return;
        }
        await validate();
        let failure: string | undefined;
        try {
          for await (const event of this.runner.takeover(id, target, body, {
            source,
            link: {
              sourceId: source.id,
              from: from.alias,
              visited: [...visited, target.id],
              automatic,
            },
            validate,
          })) {
            if (event.type === 'error') failure = event.message;
          }
        } catch (error) {
          failure = error instanceof Error ? error.message : String(error);
        }
        const next = (await this.sessions.get(id))?.tasks?.find(
          (t) => t.takeover?.sourceId === source.id,
        );
        if (next && this.draft?.view.id === token) this.draft = undefined;
        if (
          next?.status === 'failed' &&
          next.failureReason &&
          (await this.start(id, next.id, true))
        )
          return;
        if (failure) throw new Error(failure);
      } finally {
        this.running.delete(lock);
        await this.update();
      }
    };
    if (automatic) {
      await send(text);
      return true;
    }
    await validate();
    this.draft = { view: { sessionId: id, id: token, recipient: recipient.label, text }, send };
    await this.update();
    return false;
  }
}
