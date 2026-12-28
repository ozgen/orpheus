const vscode = require('vscode');
const { run } = require('./run.cjs');
exports.activate = (context) => {
  const out = vscode.window.createOutputChannel('Orpheus Runtime Probe');
  let busy = false;
  context.subscriptions.push(
    out,
    vscode.commands.registerCommand('orpheusProbe.run', async () => {
      if (busy || !vscode.workspace.isTrusted) return;
      const ok = await vscode.window.showInformationMessage(
        'Download and test Codex, Copilot and Claude Code (about 500 MB) in temporary folders? No prompts will be sent.',
        { modal: true },
        'Run checks',
        'Use local archives',
      );
      if (!ok || busy) return;
      busy = true;
      out.show();
      out.appendLine(
        ok === 'Run checks'
          ? 'Registry download test'
          : 'Local archives only — registry download skipped',
      );
      try {
        await vscode.window.withProgress(
          {
            location: vscode.ProgressLocation.Notification,
            title: 'Orpheus runtime checks',
            cancellable: true,
          },
          async (progress, token) => {
            const controller = new AbortController();
            const cancel = token.onCancellationRequested(() => controller.abort());
            try {
              await run(
                (message) => {
                  out.appendLine(message);
                  progress.report({ message });
                },
                AbortSignal.any([controller.signal, AbortSignal.timeout(600000)]),
                ok === 'Use local archives',
              );
            } finally {
              cancel.dispose();
            }
          },
        );
        out.appendLine('All signed-out checks passed.');
      } catch (error) {
        out.appendLine(error.message);
      } finally {
        busy = false;
      }
    }),
  );
};
