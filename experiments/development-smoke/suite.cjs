const vscode = require('vscode');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

// Run only with an isolated --user-data-dir and ORPHEUS_SMOKE_STATE.
exports.run = async () => {
  const statePath = process.env.ORPHEUS_SMOKE_STATE;
  if (!statePath) throw new Error('ORPHEUS_SMOKE_STATE must point to a disposable test checkpoint');
  const state = JSON.parse(await fs.readFile(statePath, 'utf8'));
  const extension = vscode.extensions.getExtension('ozgen.orpheus');
  assert.ok(extension, 'development extension is installed');
  await extension.activate();
  assert.ok(extension.isActive);
  const commands = await vscode.commands.getCommands(true);
  for (const command of ['orpheus.openChat', 'orpheus.manageAgents', 'orpheus.newChat'])
    assert.ok(commands.includes(command));
  await vscode.commands.executeCommand('orpheus.openChat');
  await vscode.commands.executeCommand('orpheus.manageAgents', 'accounts');
  await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
  await vscode.commands.executeCommand('orpheus.newChat');
  const storage = path.join(state.profile, 'User', 'globalStorage', 'ozgen.orpheus');
  const scopes = await fs.readdir(path.join(storage, 'workspaces'));
  assert.equal(scopes.length, 1);
  const sessions = (
    await fs.readdir(path.join(storage, 'workspaces', scopes[0], 'sessions'))
  ).filter((name) => name.endsWith('.json'));
  for (const old of state.sessions ?? [])
    assert.ok(sessions.includes(old), 'reload preserves conversations');
  // The rejected gate must remain inert even with an invalid/unfinished legacy marker.
  const legacy = path.join(storage, 'execution-ownership', 'obsolete-smoke', '0');
  await fs.mkdir(legacy, { recursive: true });
  await fs.writeFile(path.join(legacy, 'owner.json'), '{unfinished');
  state.sessions = sessions;
  state.steps ??= [];
  state.steps.push({
    cycle: state.cycle,
    phase: state.phase,
    active: true,
    sessionCount: sessions.length,
  });
  if (state.phase === 'start') {
    state.phase = 'reload';
    await fs.writeFile(statePath, JSON.stringify(state, null, 2));
    await vscode.commands.executeCommand('workbench.action.reloadWindow');
    await new Promise(() => {});
  } else {
    state.phase = 'passed';
    await fs.writeFile(statePath, JSON.stringify(state, null, 2));
  }
};
