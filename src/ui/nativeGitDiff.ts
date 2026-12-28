import { relative, isAbsolute, sep } from 'node:path';
import * as vscode from 'vscode';
import { resolveWorkspacePath } from './workspaceFile.ts';

/** Read-only subset of the built-in Git extension's public v1 API (VS Code 1.106+). */
interface GitChange {
  uri: vscode.Uri;
  originalUri: vscode.Uri;
  renameUri?: vscode.Uri;
}
interface GitRepository {
  status(): Promise<void>;
  state: { workingTreeChanges: GitChange[]; indexChanges: GitChange[] };
}
interface GitExtension {
  getAPI(version: 1): { getRepository(uri: vscode.Uri): GitRepository | null };
}

export async function openNativeGitDiff(path: string, workspacePath: string): Promise<void> {
  if (!vscode.workspace.isTrusted) throw new Error('Workspace trust is required');
  const canonical = await resolveWorkspacePath(path, workspacePath, true);
  const extension = vscode.extensions.getExtension<GitExtension>('vscode.git');
  if (!extension)
    throw new Error('Enable VS Code’s built-in Git extension to open repository diffs');
  const git = extension.isActive ? extension.exports : await extension.activate();
  const repository = git.getAPI(1).getRepository(vscode.Uri.file(canonical));
  if (!repository) throw new Error('The affected file has no repository open in VS Code Git');
  await repository.status();
  const changes = [...repository.state.workingTreeChanges, ...repository.state.indexChanges];
  let match: GitChange | undefined;
  for (const change of changes) {
    try {
      const paths = await Promise.all(
        [change.uri, change.originalUri, change.renameUri]
          .filter((uri): uri is vscode.Uri => !!uri)
          .map((uri) => resolveWorkspacePath(uri.fsPath, workspacePath, true)),
      );
      if (paths.includes(canonical)) {
        match = change;
        break;
      }
    } catch {
      // A repository can include changes outside the selected conversation folder.
    }
  }
  if (!match) {
    await vscode.window.showInformationMessage(
      'No current Git comparison is available for this file. The provider patch remains in the conversation.',
    );
    return;
  }
  // Git owns comparison selection, including index/worktree state, renames and deletions.
  await vscode.commands.executeCommand('git.openChange', match.uri);
}

export async function changedFileNames(root: string) {
  if (!vscode.workspace.isTrusted) return [];
  const extension = vscode.extensions.getExtension<GitExtension>('vscode.git');
  if (!extension?.isActive) return [];
  const repo = extension.exports.getAPI(1).getRepository(vscode.Uri.file(root));
  if (!repo) return [];
  await repo.status();
  const names = new Set<string>();
  for (const change of [...repo.state.indexChanges, ...repo.state.workingTreeChanges]) {
    const name = relative(root, change.uri.fsPath);
    if (name && !isAbsolute(name) && name !== '..' && !name.startsWith('..' + sep)) names.add(name);
    if (names.size === 100) break;
  }
  return [...names];
}
