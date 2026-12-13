import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadHostModule } from '../../fixtures/vscode/loadModule.ts';
import { FileStorage } from '../../../src/storage/storage.ts';
import { AccountStore } from '../../../src/accounts/accounts.ts';
import { AgentStore } from '../../../src/agents/agents.ts';
import type { ManagementPanelDeps } from '../../../src/ui/management/managementPanelProvider.ts';
import type {
  ManagementHostMessage,
  ManagementWebviewMessage,
} from '../../../src/ui/management/managementProtocol.ts';

const entry = fileURLToPath(
  new URL('../../../src/ui/management/managementPanelProvider.ts', import.meta.url),
);

test('management host creates, edits, duplicates, deletes and renames with shared-view refresh', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-management-host-'));
  try {
    const storage = new FileStorage(dir);
    const accounts = new AccountStore(storage);
    const agents = new AgentStore(storage, accounts);
    await accounts.create({
      id: 'account',
      label: 'Before',
      provider: 'codex',
      credentialHandle: {},
    });
    const { ManagementPanelProvider } = await loadHostModule<
      typeof import('../../../src/ui/management/managementPanelProvider.ts')
    >(entry, {
      window: { showWarningMessage: async () => 'Delete', showInputBox: async () => 'After' },
    });
    let refreshed = 0;
    const messages: ManagementHostMessage[] = [];
    const provider = new ManagementPanelProvider({
      accounts,
      agents,
      codexAdapters: { isConnected: () => false },
      onChange: async () => {
        refreshed++;
      },
    } as unknown as ManagementPanelDeps);
    const host = provider as unknown as {
      panel: unknown;
      handleMessage: (message: ManagementWebviewMessage) => Promise<void>;
    };
    host.panel = {
      webview: {
        postMessage: (message: ManagementHostMessage) => {
          messages.push(message);
        },
      },
    };
    await host.handleMessage({
      type: 'createAgent',
      agent: {
        alias: 'coder',
        accountId: 'account',
        provider: 'codex',
        executionTimeoutSeconds: 0,
      },
    });
    const agent = (await agents.list())[0];
    assert.equal(agent.alias, 'coder');
    assert.equal(
      messages.some((message) => message.type === 'agentSaved'),
      true,
    );
    await host.handleMessage({
      type: 'updateAgent',
      agent: { ...agent, provider: 'codex', instructions: 'Updated' },
    });
    await host.handleMessage({ type: 'duplicateAgent', id: agent.id });
    const duplicate = (await agents.list()).find((entry) => entry.id !== agent.id);
    assert.equal(duplicate?.instructions, 'Updated');
    assert.equal(duplicate?.executionTimeoutSeconds, 0);
    await host.handleMessage({ type: 'deleteAgent', id: agent.id });
    assert.equal(await agents.get(agent.id), undefined);
    await host.handleMessage({ type: 'renameAccount', id: 'account' });
    assert.equal((await accounts.get('account'))?.label, 'After');
    assert.equal(refreshed, 5);
    assert.equal(messages.at(-1)?.type, 'state');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
