import { initialRepositories } from '../permissions/repositoryGrants.ts';
import * as vscode from 'vscode';
import { basename } from 'node:path';
import type { Agent } from '../agents/agents.types.ts';
import type { Session } from '../sessions/sessions.types.ts';
import { effectiveAgentPermissions } from '../permissions/agentPermissions.ts';
import {
  type Repository,
  repositoryRoot,
  validateRepositories,
} from '../permissions/repositories.ts';

export const repositoryWarning =
  process.platform === 'win32'
    ? 'Windows Codex can read files outside these repositories. Unassigned attached repositories are denied. Writes are limited to approved roots. Use a WSL workspace for stricter read isolation.\n\n'
    : '';

export async function pickRepositories(session: Session, agents: Agent[]) {
  const primary = session.workspacePath;
  if (!primary) throw new Error('Choose a primary Git workspace using Change first.');
  const eligible = agents.filter((a) => a.provider === 'codex');
  if (!eligible.length) throw new Error('Multiple repositories require a Codex agent.');
  const ceiling = (a: Agent) =>
    effectiveAgentPermissions(a, session.agentPermissions?.[a.id]).permissionMode;
  const draft = initialRepositories(session, eligible);
  const mode = (repo: Repository, a: Agent) =>
    repo.access.find((g) => g.agentId === a.id && g.accountId === a.accountId)?.mode;
  const describe = (repo: Repository, a: Agent) =>
    mode(repo, a) === 'workspaceWrite'
      ? ceiling(a) === 'readOnly'
        ? 'Write (shield limits to read)'
        : 'Write'
      : mode(repo, a)
        ? 'Read only'
        : 'No access';
  while (true) {
    const items: {
      label: string;
      detail?: string;
      action: string;
      repo?: Repository;
      agent?: Agent;
    }[] = [
      {
        label: 'Add local repositories…',
        detail: 'Choose Git roots without opening them in VS Code. Only Codex agents can run here.',
        action: 'add',
      },
    ];
    for (const repo of draft) {
      for (const agent of eligible)
        items.push({
          label: basename(repo.path) + ' · @' + agent.alias + ' · ' + describe(repo, agent),
          detail: repo.path,
          action: 'edit',
          repo,
          agent,
        });
      if (repo !== draft[0])
        items.push({
          label: 'Remove ' + basename(repo.path),
          detail: repo.path,
          action: 'remove',
          repo,
        });
    }
    if (draft.length > 1) items.push({ label: 'Save repository access', action: 'save' });
    if (session.repositories) items.push({ label: 'Return to single workspace', action: 'reset' });
    const pick = await vscode.window.showQuickPick(items, {
      title: 'Repositories · ' + draft.length,
      placeHolder: 'Select a row to change permissions, then Save. Esc discards changes.',
    });
    if (!pick?.action) return;
    const { action, repo, agent } = pick;
    if (action === 'add') {
      const folders = await vscode.window.showOpenDialog({
        canSelectFiles: false,
        canSelectFolders: true,
        canSelectMany: true,
        openLabel: 'Add repositories',
      });
      if (!folders?.length) continue;
      try {
        const additions = folders.map((folder) => {
          if (folder.scheme !== 'file') throw new Error('Only local repositories are supported.');
          return { path: repositoryRoot(folder.fsPath), access: [] };
        });
        validateRepositories([...draft, ...additions], primary);
        draft.push(...additions);
      } catch (error) {
        await vscode.window.showErrorMessage(String(error));
      }
    } else if (action === 'remove' && repo) draft.splice(draft.indexOf(repo), 1);
    else if (action === 'edit' && repo && agent) {
      const option = await vscode.window.showQuickPick(
        [
          { label: 'No access', mode: undefined },
          { label: 'Read only', mode: 'readOnly' as const },
          {
            label: 'Read and write',
            mode: 'workspaceWrite' as const,
            detail: 'Requires workspace write on the agent shield. Git metadata stays read-only.',
          },
        ],
        { title: '@' + agent.alias + ' · ' + repo.path },
      );
      if (!option) continue;
      repo.access = repo.access.filter((g) => g.agentId !== agent.id);
      if (option.mode)
        repo.access.push({ agentId: agent.id, accountId: agent.accountId, mode: option.mode });
    } else if (action === 'save' || action === 'reset') {
      const repositories = action === 'save' ? draft : undefined;
      if (repositories) {
        validateRepositories(repositories, primary);
        if (!repositories.some((r) => eligible.some((a) => mode(r, a)))) {
          await vscode.window.showErrorMessage('Assign at least one agent.');
          continue;
        }
      }
      const detail = repositories
        ? repositoryWarning +
          repositories
            .map(
              (r) =>
                r.path +
                '\n' +
                eligible.map((a) => '@' + a.alias + ' · ' + describe(r, a)).join(', '),
            )
            .join('\n\n') +
          '\n\nOnly attach trusted code. These restrictions apply to Codex sandbox commands. External MCP servers have their own permissions.'
        : 'Restore normal agent permissions for ' + primary;
      if (
        (await vscode.window.showWarningMessage(
          'Apply repository changes and start fresh agent threads? Chat history stays visible.',
          { modal: true, detail },
          'Apply',
        )) === 'Apply'
      )
        return { repositories };
      return;
    }
  }
}
