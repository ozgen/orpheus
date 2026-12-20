import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import * as childProcess from 'node:child_process';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadHostModule } from '../../fixtures/vscode/loadModule.ts';

test('bundled Copilot starts without process.report in an isolated home (no authentication or inference)', async () => {
  const home = await mkdtemp(join(tmpdir(), 'orpheus-copilot-runtime-'));
  const report = Object.getOwnPropertyDescriptor(process, 'report');
  const override = process.env.COPILOT_CLI_PATH;
  let adapter:
    import('../../../src/providers/copilot/copilotAdapter.ts').CopilotAdapter | undefined;
  const launched: string[] = [];
  let checkOverride = false;
  try {
    Object.defineProperty(process, 'report', { value: undefined, configurable: true });
    delete process.env.COPILOT_CLI_PATH;
    const { CopilotAdapter } = await loadHostModule<
      typeof import('../../../src/providers/copilot/copilotAdapter.ts')
    >(
      fileURLToPath(new URL('../../../src/providers/copilot/copilotAdapter.ts', import.meta.url)),
      {},
      {
        'node:child_process': {
          ...childProcess,
          spawn: (command: string, args: string[], options: childProcess.SpawnOptions) => {
            launched.push(command);
            if (checkOverride) throw new Error('Explicit runtime override selected');
            // Disable ambient account loading in the real SDK runtime used by this fixture.
            return childProcess.spawn(command, [...args, '--no-auto-login'], options);
          },
        },
      },
    );
    adapter = new CopilotAdapter();
    await adapter.connect({ copilotHome: home });
    assert.equal(adapter.isConnected, true);
    assert.equal(launched.length, 1);
    assert.equal(
      basename(launched[0]),
      process.platform === 'win32' ? 'copilot-runtime.exe' : 'copilot-runtime',
    );
    await adapter.shutdown();
    assert.equal(adapter.isConnected, false);
    process.env.COPILOT_CLI_PATH = process.execPath;
    checkOverride = true;
    adapter = new CopilotAdapter();
    await assert.rejects(
      () => adapter!.connect({ copilotHome: home }),
      /Explicit runtime override selected/,
    );
    assert.equal(launched.at(-1), process.execPath);
  } finally {
    await adapter?.shutdown();
    if (report) Object.defineProperty(process, 'report', report);
    if (override === undefined) delete process.env.COPILOT_CLI_PATH;
    else process.env.COPILOT_CLI_PATH = override;
    await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});
