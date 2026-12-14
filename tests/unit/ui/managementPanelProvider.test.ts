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
      getDelegationContext: async () => ({ sessionId: 'default', busy: false }),
      previewDelegation: async () => ({ error: 'not used in this test' }),
      requestDelegation: async () => {},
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

test('management host routes previewDelegation/submitDelegation through the injected delegation deps, never reimplementing them', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-management-host-'));
  try {
    const storage = new FileStorage(dir);
    const accounts = new AccountStore(storage);
    const agents = new AgentStore(storage, accounts);
    const { ManagementPanelProvider } = await loadHostModule<
      typeof import('../../../src/ui/management/managementPanelProvider.ts')
    >(entry, {});
    const messages: ManagementHostMessage[] = [];
    const previewCalls: Array<[string, string]> = [];
    const submitCalls: Array<[string, string, string]> = [];
    const provider = new ManagementPanelProvider({
      accounts,
      agents,
      codexAdapters: { isConnected: () => false },
      onChange: async () => {},
      getDelegationContext: async () => ({
        sessionId: 'default',
        workspaceLabel: 'my-repo',
        defaultFromAlias: 'coder',
        busy: false,
      }),
      previewDelegation: async (fromAlias: string, toAlias: string) => {
        previewCalls.push([fromAlias, toAlias]);
        return {
          decision: 'ask' as const,
          crossAccount: false,
          alreadyParticipating: true,
          permissionCeiling: {
            permissionMode: 'readOnly',
            approvalPolicy: 'untrusted',
            networkAccess: false,
          },
        };
      },
      requestDelegation: async (fromAlias: string, toAlias: string, task: string) => {
        submitCalls.push([fromAlias, toAlias, task]);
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
      type: 'previewDelegation',
      fromAlias: 'coder',
      toAlias: 'reviewer',
    });
    assert.deepEqual(previewCalls, [['coder', 'reviewer']]);
    const previewState = messages.at(-1);
    assert.equal(previewState?.type, 'state');
    if (previewState?.type === 'state') {
      assert.equal(
        previewState.state.delegationPreview && 'decision' in previewState.state.delegationPreview
          ? previewState.state.delegationPreview.decision
          : undefined,
        'ask',
      );
      assert.equal(previewState.state.delegationContext?.workspaceLabel, 'my-repo');
    }

    await host.handleMessage({
      type: 'submitDelegation',
      fromAlias: 'coder',
      toAlias: 'reviewer',
      task: 'Review the diff',
    });
    assert.deepEqual(submitCalls, [['coder', 'reviewer', 'Review the diff']]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('show("delegation") on an already-open panel posts showSection instead of only revealing', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-management-host-'));
  try {
    const storage = new FileStorage(dir);
    const accounts = new AccountStore(storage);
    const agents = new AgentStore(storage, accounts);
    const revealed: boolean[] = [];
    const { ManagementPanelProvider } = await loadHostModule<
      typeof import('../../../src/ui/management/managementPanelProvider.ts')
    >(entry, {});
    const messages: ManagementHostMessage[] = [];
    const provider = new ManagementPanelProvider({
      accounts,
      agents,
      codexAdapters: { isConnected: () => false },
      onChange: async () => {},
      getDelegationContext: async () => ({ sessionId: 'default', busy: false }),
      previewDelegation: async () => ({ error: 'unused' }),
      requestDelegation: async () => {},
    } as unknown as ManagementPanelDeps);
    const host = provider as unknown as {
      panel: { reveal: () => void } | undefined;
    };
    host.panel = {
      reveal: () => revealed.push(true),
      webview: {
        postMessage: (message: ManagementHostMessage) => {
          messages.push(message);
        },
      },
    } as unknown as { reveal: () => void };
    provider.show('delegation');
    assert.deepEqual(revealed, [true]);
    assert.equal(messages.length, 1);
    assert.equal(messages[0].type, 'showSection');
    assert.equal((messages[0] as { type: 'showSection'; section: string }).section, 'delegation');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
