exports.run = async () => {
  const vscode = require('vscode');
  const ext = vscode.extensions.getExtension('orpheus-local.orpheus-runtime-probe');
  if (!ext) throw Error('Missing development extension');
  await ext.activate();
  await require('./run.cjs').run();
};
