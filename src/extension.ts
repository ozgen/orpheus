import type * as vscode from 'vscode';

export function activate(_context: vscode.ExtensionContext): void {
  // Composition root: wires storage/accounts/agents/sessions/orchestration to a
  // real provider adapter once one exists (src/providers/codex, currently
  // blocked on the integration-mechanism decision — see DEVELOPMENT.md).
}

export function deactivate(): void {}
