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

for (const decision of ['approve', 'approve-session'] as const) {
  test(`native Copilot ${decision} has the correct prompt count across create, edit and resume without inference`, async () => {
    const { mkdir, readFile } = await import('node:fs/promises');
    type Client = import('@microsoft/copilot-sdk').CopilotClient;
    type Session = import('@microsoft/copilot-sdk').CopilotSession;
    type Handler = import('@microsoft/copilot-sdk').PermissionHandler;
    const home = await mkdtemp(join(tmpdir(), 'orpheus-copilot-write-approval-'));
    let adapter:
      import('../../../src/providers/copilot/copilotAdapter.ts').CopilotAdapter | undefined;
    let approvals = 0;
    const diagnostics: string[] = [];
    try {
      const { CopilotAdapter } = await loadHostModule<
        typeof import('../../../src/providers/copilot/copilotAdapter.ts')
      >(
        fileURLToPath(new URL('../../../src/providers/copilot/copilotAdapter.ts', import.meta.url)),
        {},
        {
          'node:child_process': {
            ...childProcess,
            spawn: (command: string, args: string[], options: childProcess.SpawnOptions) =>
              childProcess.spawn(command, [...args, '--no-auto-login'], {
                ...options,
                env: {
                  ...options.env,
                  HOME: home,
                  USERPROFILE: home,
                  XDG_CONFIG_HOME: home,
                  XDG_DATA_HOME: home,
                },
              }),
          },
        },
      );
      adapter = new CopilotAdapter(
        async (request) => {
          assert.equal(request.kind, 'write');
          approvals++;
          return decision;
        },
        (message) => diagnostics.push(message),
      );
      await adapter.connect({ copilotHome: home });
      const host = adapter as unknown as {
        client: Client;
        streams: Map<string, { queue: never[]; done: boolean }>;
        onRequestHandler(): Handler;
      };
      const workspace = join(home, 'workspace');
      await mkdir(workspace);
      const permissions = { mode: 'manual' as const, onRequest: host.onRequestHandler() };
      let session: Session = await host.client.createSession({
        workingDirectory: workspace,
        tools: { availableTools: ['create', 'edit'] },
        permissions,
      });
      // Admit direct native tool execution; never call send/submitPrompt or any model.
      host.streams.set(session.sessionId, { queue: [], done: false });
      await session.rpc.tools.initializeAndValidate();
      const execute = async (request: Parameters<Session['rpc']['tools']['execute']>[0]) => {
        const result = await session.rpc.tools.execute(request);
        assert.ok(typeof result === 'object' && result !== null && 'resultType' in result);
        assert.equal(result.resultType, 'success');
      };
      const file = join(workspace, 'first.txt');
      await execute({ name: 'create', arguments: { path: file, file_text: 'before' } });
      for (const [before, after] of [
        ['before', 'after'],
        ['after', 'done'],
      ]) {
        await execute({ name: 'edit', arguments: { path: file, old_str: before, new_str: after } });
      }
      session = await host.client.resumeSession(session.sessionId, { permissions });
      await execute({
        name: 'create',
        arguments: { path: join(workspace, 'second.txt'), file_text: 'second' },
      });
      assert.equal(approvals, decision === 'approve-session' ? 1 : 4);
      assert.equal(await readFile(file, 'utf8'), 'done');
      assert.ok(
        diagnostics.some((line) =>
          line.includes(
            `decision=${decision} result=${decision === 'approve-session' ? 'approve-for-session' : 'approve-once'}`,
          ),
        ),
      );
    } finally {
      await adapter?.shutdown();
      await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });
}
