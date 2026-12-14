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
      codexAdapters: {
        isConnected: () => false,
        mcpReadyFor: () => false,
        mcpFailureReasonFor: () => undefined,
      },
      onChange: async () => {
        refreshed++;
      },
      getDelegationContext: async () => ({ sessionId: 'default', busy: false }),
      previewDelegation: async () => ({ error: 'not used in this test' }),
      requestDelegation: async () => {},
      readOrpheusSettings: () => ({ delegationEnabled: true, mcpDelegationEnabled: false }),
      updateOrpheusSetting: async () => ({}),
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
      codexAdapters: {
        isConnected: () => false,
        mcpReadyFor: () => false,
        mcpFailureReasonFor: () => undefined,
      },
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
        return {};
      },
      readOrpheusSettings: () => ({ delegationEnabled: true, mcpDelegationEnabled: false }),
      updateOrpheusSetting: async () => ({}),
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
      sessionId: 'default',
      fromAlias: 'coder',
      toAlias: 'reviewer',
      token: 7,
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
      assert.equal(previewState.state.delegationPreviewToken, 7);
    }

    await host.handleMessage({
      type: 'submitDelegation',
      sessionId: 'default',
      fromAlias: 'coder',
      toAlias: 'reviewer',
      task: 'Review the diff',
    });
    assert.deepEqual(submitCalls, [['coder', 'reviewer', 'Review the diff']]);
    const submitState = messages.at(-1);
    assert.equal(submitState?.type, 'state');
    if (submitState?.type === 'state') {
      assert.equal(submitState.state.delegationSubmitResult?.ok, true);
      assert.equal(submitState.state.delegationSubmitResult?.error, undefined);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('previewDelegation/submitDelegation reject a stale sessionId instead of silently acting on the wrong session', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-management-host-'));
  try {
    const storage = new FileStorage(dir);
    const accounts = new AccountStore(storage);
    const agents = new AgentStore(storage, accounts);
    const { ManagementPanelProvider } = await loadHostModule<
      typeof import('../../../src/ui/management/managementPanelProvider.ts')
    >(entry, {});
    const messages: ManagementHostMessage[] = [];
    let previewCalled = false;
    let submitCalled = false;
    const provider = new ManagementPanelProvider({
      accounts,
      agents,
      codexAdapters: {
        isConnected: () => false,
        mcpReadyFor: () => false,
        mcpFailureReasonFor: () => undefined,
      },
      onChange: async () => {},
      getDelegationContext: async () => ({ sessionId: 'current-session', busy: false }),
      previewDelegation: async () => {
        previewCalled = true;
        return { error: 'should not be called' };
      },
      requestDelegation: async () => {
        submitCalled = true;
        return {};
      },
      readOrpheusSettings: () => ({ delegationEnabled: true, mcpDelegationEnabled: false }),
      updateOrpheusSetting: async () => ({}),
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
      sessionId: 'stale-session',
      fromAlias: 'coder',
      toAlias: 'reviewer',
      token: 1,
    });
    assert.equal(previewCalled, false);
    const previewState = messages.at(-1);
    if (previewState?.type === 'state') {
      assert.ok(
        previewState.state.delegationPreview && 'error' in previewState.state.delegationPreview,
      );
      assert.equal(previewState.state.delegationPreviewToken, 1);
    }

    await host.handleMessage({
      type: 'submitDelegation',
      sessionId: 'stale-session',
      fromAlias: 'coder',
      toAlias: 'reviewer',
      task: 'Review the diff',
    });
    assert.equal(submitCalled, false);
    const submitState = messages.at(-1);
    if (submitState?.type === 'state') {
      assert.equal(submitState.state.delegationSubmitResult?.ok, false);
      assert.ok(submitState.state.delegationSubmitResult?.error);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('submitDelegation surfaces a failed delegation as delegationSubmitResult.error, never as a thrown exception', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-management-host-'));
  try {
    const storage = new FileStorage(dir);
    const accounts = new AccountStore(storage);
    const agents = new AgentStore(storage, accounts);
    const { ManagementPanelProvider } = await loadHostModule<
      typeof import('../../../src/ui/management/managementPanelProvider.ts')
    >(entry, {});
    const messages: ManagementHostMessage[] = [];
    const provider = new ManagementPanelProvider({
      accounts,
      agents,
      codexAdapters: {
        isConnected: () => false,
        mcpReadyFor: () => false,
        mcpFailureReasonFor: () => undefined,
      },
      onChange: async () => {},
      getDelegationContext: async () => ({ sessionId: 'default', busy: false }),
      previewDelegation: async () => ({ error: 'unused' }),
      requestDelegation: async () => ({ error: 'Delegation to @reviewer was denied' }),
      readOrpheusSettings: () => ({ delegationEnabled: true, mcpDelegationEnabled: false }),
      updateOrpheusSetting: async () => ({}),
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
      type: 'submitDelegation',
      sessionId: 'default',
      fromAlias: 'coder',
      toAlias: 'reviewer',
      task: 'Review the diff',
    });
    const submitState = messages.at(-1);
    if (submitState?.type === 'state') {
      assert.equal(submitState.state.delegationSubmitResult?.ok, false);
      assert.equal(
        submitState.state.delegationSubmitResult?.error,
        'Delegation to @reviewer was denied',
      );
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('buildState tags agents with accountRemoved/accountDisconnected/active and never hides them', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-management-host-'));
  try {
    const storage = new FileStorage(dir);
    const accounts = new AccountStore(storage);
    const agents = new AgentStore(storage, accounts);
    await accounts.create({ id: 'live', label: 'Live', provider: 'codex', credentialHandle: {} });
    await accounts.create({
      id: 'stale',
      label: 'Stale',
      provider: 'codex',
      credentialHandle: {},
    });
    await accounts.create({
      id: 'removed',
      label: 'Removed',
      provider: 'codex',
      credentialHandle: {},
    });
    await agents.create({ id: 'a-active', alias: 'active', accountId: 'live', provider: 'codex' });
    await agents.create({
      id: 'a-disc',
      alias: 'disconnected',
      accountId: 'stale',
      provider: 'codex',
    });
    await agents.create({
      id: 'a-orphan',
      alias: 'orphan',
      accountId: 'removed',
      provider: 'codex',
    });
    await accounts.remove('removed');
    const { ManagementPanelProvider } = await loadHostModule<
      typeof import('../../../src/ui/management/managementPanelProvider.ts')
    >(entry, {});
    const messages: ManagementHostMessage[] = [];
    const provider = new ManagementPanelProvider({
      accounts,
      agents,
      codexAdapters: {
        isConnected: (id: string) => id === 'live',
        mcpReadyFor: () => false,
        mcpFailureReasonFor: () => undefined,
      },
      onChange: async () => {},
      clearAgentThreadRefs: async () => {},
      getDelegationContext: async () => ({ sessionId: 'default', busy: false }),
      previewDelegation: async () => ({ error: 'unused' }),
      requestDelegation: async () => ({}),
      readOrpheusSettings: () => ({ delegationEnabled: true, mcpDelegationEnabled: false }),
      updateOrpheusSetting: async () => ({}),
    } as unknown as ManagementPanelDeps);
    const host = provider as unknown as {
      panel: unknown;
      handleMessage: (message: ManagementWebviewMessage) => Promise<void>;
    };
    host.panel = {
      webview: { postMessage: (message: ManagementHostMessage) => messages.push(message) },
    };
    await host.handleMessage({ type: 'ready' });
    const state = messages.at(-1);
    assert.equal(state?.type, 'state');
    if (state?.type === 'state') {
      const byAlias = Object.fromEntries(state.state.agents.map((a) => [a.alias, a.status]));
      assert.equal(byAlias.active, 'active');
      assert.equal(byAlias.disconnected, 'accountDisconnected');
      assert.equal(byAlias.orphan, 'accountRemoved');
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('buildState marks a connected account quotaUnavailable (not silently blank) when readQuota throws, and logs it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-management-host-'));
  try {
    const storage = new FileStorage(dir);
    const accounts = new AccountStore(storage);
    const agents = new AgentStore(storage, accounts);
    await accounts.create({
      id: 'acc-1',
      label: 'Primary',
      provider: 'codex',
      credentialHandle: {},
    });
    const { ManagementPanelProvider } = await loadHostModule<
      typeof import('../../../src/ui/management/managementPanelProvider.ts')
    >(entry, {});
    const messages: ManagementHostMessage[] = [];
    const logs: string[] = [];
    const provider = new ManagementPanelProvider({
      accounts,
      agents,
      codexAdapters: {
        isConnected: () => true,
        resolve: () => ({ readQuota: async () => Promise.reject(new Error('boom')) }),
        mcpReadyFor: () => false,
        mcpFailureReasonFor: () => undefined,
      },
      onChange: async () => {},
      clearAgentThreadRefs: async () => {},
      log: (message: string) => logs.push(message),
      getDelegationContext: async () => ({ sessionId: 'default', busy: false }),
      previewDelegation: async () => ({ error: 'unused' }),
      requestDelegation: async () => ({}),
      readOrpheusSettings: () => ({ delegationEnabled: true, mcpDelegationEnabled: false }),
      updateOrpheusSetting: async () => ({}),
    } as unknown as ManagementPanelDeps);
    const host = provider as unknown as {
      panel: unknown;
      handleMessage: (message: ManagementWebviewMessage) => Promise<void>;
    };
    host.panel = {
      webview: { postMessage: (message: ManagementHostMessage) => messages.push(message) },
    };
    await host.handleMessage({ type: 'ready' });
    const state = messages.at(-1);
    assert.equal(state?.type, 'state');
    if (state?.type === 'state') {
      const account = state.state.accounts.find((a) => a.id === 'acc-1');
      assert.equal(account?.quota, undefined);
      assert.equal(account?.quotaUnavailable, true);
    }
    assert.ok(logs.some((line) => line.includes('boom')));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('updateAgent on an orphaned agent succeeds, and reassigning its account clears stale thread refs', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-management-host-'));
  try {
    const storage = new FileStorage(dir);
    const accounts = new AccountStore(storage);
    const agents = new AgentStore(storage, accounts);
    await accounts.create({ id: 'new-acc', label: 'New', provider: 'codex', credentialHandle: {} });
    await accounts.create({
      id: 'removed',
      label: 'Removed',
      provider: 'codex',
      credentialHandle: {},
    });
    await agents.create({
      id: 'a-orphan',
      alias: 'orphan',
      accountId: 'removed',
      provider: 'codex',
    });
    await accounts.remove('removed');
    const { ManagementPanelProvider } = await loadHostModule<
      typeof import('../../../src/ui/management/managementPanelProvider.ts')
    >(entry, {});
    const messages: ManagementHostMessage[] = [];
    const cleared: string[] = [];
    const provider = new ManagementPanelProvider({
      accounts,
      agents,
      codexAdapters: {
        isConnected: () => false,
        mcpReadyFor: () => false,
        mcpFailureReasonFor: () => undefined,
      },
      onChange: async () => {},
      clearAgentThreadRefs: async (agentId: string) => {
        cleared.push(agentId);
      },
      getDelegationContext: async () => ({ sessionId: 'default', busy: false }),
      previewDelegation: async () => ({ error: 'unused' }),
      requestDelegation: async () => ({}),
      readOrpheusSettings: () => ({ delegationEnabled: true, mcpDelegationEnabled: false }),
      updateOrpheusSetting: async () => ({}),
    } as unknown as ManagementPanelDeps);
    const host = provider as unknown as {
      panel: unknown;
      handleMessage: (message: ManagementWebviewMessage) => Promise<void>;
    };
    host.panel = {
      webview: { postMessage: (message: ManagementHostMessage) => messages.push(message) },
    };

    const orphan = await agents.get('a-orphan');
    assert.ok(orphan);
    await host.handleMessage({
      type: 'updateAgent',
      agent: { ...orphan, instructions: 'Edited while orphaned' },
    });
    assert.equal((await agents.get('a-orphan'))?.instructions, 'Edited while orphaned');
    assert.deepEqual(cleared, []);

    await host.handleMessage({
      type: 'updateAgent',
      agent: { ...orphan, instructions: 'Edited while orphaned', accountId: 'new-acc' },
    });
    assert.equal((await agents.get('a-orphan'))?.accountId, 'new-acc');
    assert.deepEqual(cleared, ['a-orphan']);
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
      codexAdapters: {
        isConnected: () => false,
        mcpReadyFor: () => false,
        mcpFailureReasonFor: () => undefined,
      },
      onChange: async () => {},
      getDelegationContext: async () => ({ sessionId: 'default', busy: false }),
      previewDelegation: async () => ({ error: 'unused' }),
      requestDelegation: async () => {},
      readOrpheusSettings: () => ({ delegationEnabled: true, mcpDelegationEnabled: false }),
      updateOrpheusSetting: async () => ({}),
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

test('buildState reports configured vs active collaboration mechanism per account, and flags a reconnect when they disagree', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-management-host-'));
  try {
    const storage = new FileStorage(dir);
    const accounts = new AccountStore(storage);
    const agents = new AgentStore(storage, accounts);
    await accounts.create({
      id: 'mcp-ok',
      label: 'MCP OK',
      provider: 'codex',
      credentialHandle: {},
    });
    await accounts.create({
      id: 'mcp-failed',
      label: 'MCP Failed',
      provider: 'codex',
      credentialHandle: {},
    });
    await accounts.create({
      id: 'not-connected',
      label: 'Not Connected',
      provider: 'codex',
      credentialHandle: {},
    });
    const { ManagementPanelProvider } = await loadHostModule<
      typeof import('../../../src/ui/management/managementPanelProvider.ts')
    >(entry, {});
    const messages: ManagementHostMessage[] = [];
    const provider = new ManagementPanelProvider({
      accounts,
      agents,
      codexAdapters: {
        isConnected: (id: string) => id !== 'not-connected',
        mcpReadyFor: (id: string) => id === 'mcp-ok',
        mcpFailureReasonFor: (id: string) =>
          id === 'mcp-failed' ? 'socket bind failed: permission denied' : undefined,
      },
      onChange: async () => {},
      clearAgentThreadRefs: async () => {},
      getDelegationContext: async () => ({ sessionId: 'default', busy: false }),
      previewDelegation: async () => ({ error: 'unused' }),
      requestDelegation: async () => ({}),
      readOrpheusSettings: () => ({ delegationEnabled: true, mcpDelegationEnabled: true }),
      updateOrpheusSetting: async () => ({}),
    } as unknown as ManagementPanelDeps);
    const host = provider as unknown as {
      panel: unknown;
      handleMessage: (message: ManagementWebviewMessage) => Promise<void>;
    };
    host.panel = {
      webview: { postMessage: (message: ManagementHostMessage) => messages.push(message) },
    };
    await host.handleMessage({ type: 'ready' });
    const state = messages.at(-1);
    assert.equal(state?.type, 'state');
    if (state?.type !== 'state') return;
    assert.deepEqual(state.state.settingsValues, {
      delegationEnabled: true,
      mcpDelegationEnabled: true,
    });
    const byId = Object.fromEntries(
      (state.state.accountMechanisms ?? []).map((a) => [a.accountId, a]),
    );
    assert.equal(byId['mcp-ok'].activeMechanism, 'mcp');
    assert.equal(byId['mcp-ok'].configuredMechanism, 'mcp');
    assert.equal(byId['mcp-ok'].reconnectRequired, false);

    assert.equal(byId['mcp-failed'].activeMechanism, 'dynamicTools');
    assert.equal(byId['mcp-failed'].configuredMechanism, 'mcp');
    assert.equal(byId['mcp-failed'].reconnectRequired, true);
    assert.match(byId['mcp-failed'].mcpFailureReason ?? '', /permission denied/);

    assert.equal(byId['not-connected'].activeMechanism, 'notConnected');
    assert.equal(byId['not-connected'].connected, false);
    assert.equal(byId['not-connected'].reconnectRequired, false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('the updateSetting message writes through the injected dep and refreshes shared view state', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-management-host-'));
  try {
    const storage = new FileStorage(dir);
    const accounts = new AccountStore(storage);
    const agents = new AgentStore(storage, accounts);
    const { ManagementPanelProvider } = await loadHostModule<
      typeof import('../../../src/ui/management/managementPanelProvider.ts')
    >(entry, {});
    const messages: ManagementHostMessage[] = [];
    let refreshed = 0;
    const updateCalls: { key: string; value: boolean }[] = [];
    const provider = new ManagementPanelProvider({
      accounts,
      agents,
      codexAdapters: {
        isConnected: () => false,
        mcpReadyFor: () => false,
        mcpFailureReasonFor: () => undefined,
      },
      onChange: async () => {
        refreshed++;
      },
      clearAgentThreadRefs: async () => {},
      getDelegationContext: async () => ({ sessionId: 'default', busy: false }),
      previewDelegation: async () => ({ error: 'unused' }),
      requestDelegation: async () => ({}),
      readOrpheusSettings: () => ({ delegationEnabled: true, mcpDelegationEnabled: false }),
      updateOrpheusSetting: async (key: string, value: boolean) => {
        updateCalls.push({ key, value });
        return {};
      },
    } as unknown as ManagementPanelDeps);
    const host = provider as unknown as {
      panel: unknown;
      handleMessage: (message: ManagementWebviewMessage) => Promise<void>;
    };
    host.panel = {
      webview: { postMessage: (message: ManagementHostMessage) => messages.push(message) },
    };
    await host.handleMessage({ type: 'updateSetting', key: 'mcpDelegationEnabled', value: true });
    assert.deepEqual(updateCalls, [{ key: 'mcpDelegationEnabled', value: true }]);
    assert.equal(refreshed, 1);
    assert.equal(messages.at(-1)?.type, 'state');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a failed updateSetting write surfaces the error instead of silently refreshing as if it succeeded', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-management-host-'));
  try {
    const storage = new FileStorage(dir);
    const accounts = new AccountStore(storage);
    const agents = new AgentStore(storage, accounts);
    const { ManagementPanelProvider } = await loadHostModule<
      typeof import('../../../src/ui/management/managementPanelProvider.ts')
    >(entry, {});
    const messages: ManagementHostMessage[] = [];
    let refreshed = 0;
    const provider = new ManagementPanelProvider({
      accounts,
      agents,
      codexAdapters: {
        isConnected: () => false,
        mcpReadyFor: () => false,
        mcpFailureReasonFor: () => undefined,
      },
      onChange: async () => {
        refreshed++;
      },
      clearAgentThreadRefs: async () => {},
      getDelegationContext: async () => ({ sessionId: 'default', busy: false }),
      previewDelegation: async () => ({ error: 'unused' }),
      requestDelegation: async () => ({}),
      readOrpheusSettings: () => ({ delegationEnabled: true, mcpDelegationEnabled: false }),
      updateOrpheusSetting: async () => ({ error: 'Unable to write user settings' }),
    } as unknown as ManagementPanelDeps);
    const host = provider as unknown as {
      panel: unknown;
      handleMessage: (message: ManagementWebviewMessage) => Promise<void>;
    };
    host.panel = {
      webview: { postMessage: (message: ManagementHostMessage) => messages.push(message) },
    };
    await host.handleMessage({ type: 'updateSetting', key: 'delegationEnabled', value: false });
    assert.equal(refreshed, 0);
    const state = messages.at(-1);
    assert.equal(state?.type, 'state');
    if (state?.type === 'state') assert.equal(state.state.error, 'Unable to write user settings');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
