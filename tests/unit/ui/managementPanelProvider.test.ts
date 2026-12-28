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
import { ClaudeAdapterRegistry } from '../../../src/providers/claude/claudeAdapterRegistry.ts';
import type { ManagementPanelDeps } from '../../../src/ui/management/managementPanelProvider.ts';
import type {
  ManagementHostMessage,
  ManagementRenderState,
  ManagementWebviewMessage,
} from '../../../src/ui/management/managementProtocol.ts';

const entry = fileURLToPath(
  new URL('../../../src/ui/management/managementPanelProvider.ts', import.meta.url),
);

test('stored Claude accounts report execution blocked and missing management wiring never reaches other providers', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-claude-management-'));
  try {
    const accounts = new AccountStore(new FileStorage(dir)),
      agents = new AgentStore(new FileStorage(dir), accounts);
    await accounts.create({
      id: 'claude',
      provider: 'claude',
      label: 'Offline',
      credentialHandle: {},
      authenticationMethod: 'native',
    });
    await agents.create({ id: 'c', alias: 'claude', provider: 'claude', accountId: 'claude' });
    const { ManagementPanelProvider } = await loadHostModule<
      typeof import('../../../src/ui/management/managementPanelProvider.ts')
    >(entry, {});
    const unexpected = new Proxy(
      {},
      {
        get: () => {
          throw new Error('Other provider or credential access');
        },
      },
    );
    const messages: ManagementHostMessage[] = [];
    const provider = new ManagementPanelProvider({
      accounts,
      agents,
      codexAdapters: unexpected,
      copilotAdapters: unexpected,
      claudeAdapters: new ClaudeAdapterRegistry(),
      credentials: unexpected,
      chooseProvider: async () => 'claude',
      buildSignInDeps: () => {
        throw new Error('Authentication must not start');
      },
      getDelegationContext: async () => ({ sessionId: 's', busy: false }),
      readOrpheusSettings: () => ({ delegationEnabled: true, mcpDelegationEnabled: false }),
    } as unknown as ManagementPanelDeps);
    const host = provider as unknown as {
      panel: unknown;
      handleMessage(message: ManagementWebviewMessage): Promise<void>;
      registryFor(provider: string): unknown;
    };
    host.panel = {
      webview: { postMessage: (message: ManagementHostMessage) => messages.push(message) },
    };
    await host.handleMessage({ type: 'ready' });
    const state = (messages.at(-1) as { state: ManagementRenderState }).state;
    assert.equal(state.agents[0].status, 'executionBlocked');
    assert.match(state.agents[0].blockingReason!, /trusted installed or development host/);
    assert.equal(state.accounts[0].connected, false);
    assert.equal(state.accounts[0].authenticationMethod, undefined);
    assert.equal(state.accountMechanisms?.[0].configuredMechanism, 'unavailable');
    await assert.rejects(
      host.handleMessage({ type: 'createAccount' }),
      /account management is unavailable/,
    );
    await assert.rejects(
      host.handleMessage({ type: 'reauthenticateAccount', id: 'claude' }),
      /authentication is not configured/,
    );
    await assert.rejects(
      host.handleMessage({ type: 'logoutAccount', id: 'claude' }),
      /sign-out action/,
    );
    await assert.rejects(
      host.handleMessage({ type: 'connectAccount', id: 'claude' }),
      /trusted installed or development host/,
    );
    await host.handleMessage({ type: 'loadModels', accountId: 'claude' });
    await host.handleMessage({ type: 'refreshQuota', accountId: 'claude' });
    assert.throws(() => host.registryFor('unknown'), /Unsupported provider/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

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
        quotaFor: () => ({ status: 'unavailable', refreshing: false }),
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
        speed: 'fast',
      },
    });
    const agent = (await agents.list())[0];
    assert.equal(agent.alias, 'coder');
    assert.equal(agent.speed, 'fast');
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
    assert.equal(duplicate?.speed, 'fast');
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
        quotaFor: () => ({ status: 'unavailable', refreshing: false }),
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
        quotaFor: () => ({ status: 'unavailable', refreshing: false }),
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
        quotaFor: () => ({ status: 'unavailable', refreshing: false }),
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
    await accounts.create({
      id: 'native-acc',
      label: 'Native',
      provider: 'codex',
      credentialHandle: undefined,
      authenticationMethod: 'native',
      nativeIdentity: { userId: 'user', accountId: 'workspace' },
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
    await agents.create({
      id: 'a-native',
      alias: 'native',
      accountId: 'native-acc',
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
        quotaFor: () => ({ status: 'unavailable', refreshing: false }),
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
      assert.equal(byAlias.native, 'accountDisconnected');
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('buildState displays unavailable quota from the shared account cache without reading the provider', async () => {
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
        resolve: () => assert.fail('Rendering must not issue quota RPCs'),
        mcpReadyFor: () => false,
        mcpFailureReasonFor: () => undefined,
        quotaFor: () => ({ status: 'unavailable', refreshing: false, error: 'boom' }),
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
      assert.equal(account?.quota?.status, 'unavailable');
      assert.equal(account?.quota?.error, 'boom');
    }
    assert.equal(logs.length, 0);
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
        quotaFor: () => ({ status: 'unavailable', refreshing: false }),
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
        quotaFor: () => ({ status: 'unavailable', refreshing: false }),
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
    await accounts.create({
      id: 'copilot-connected',
      label: 'GitHub',
      provider: 'copilot',
      credentialHandle: {},
    });
    const { ManagementPanelProvider } = await loadHostModule<
      typeof import('../../../src/ui/management/managementPanelProvider.ts')
    >(entry, {});
    const messages: ManagementHostMessage[] = [];
    const provider = new ManagementPanelProvider({
      accounts,
      agents,
      copilotAdapters: {
        isConnected: () => true,
        quotaFor: () => ({ status: 'unavailable', refreshing: false }),
        collaborationFor: () => ({ active: 'mcpPending' }),
      },
      codexAdapters: {
        isConnected: (id: string) => id !== 'not-connected',
        mcpReadyFor: (id: string) => id === 'mcp-ok',
        quotaFor: () => ({ status: 'unavailable', refreshing: false }),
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
    assert.equal(byId['copilot-connected'].configuredMechanism, 'mcp');
    assert.equal(byId['copilot-connected'].activeMechanism, 'mcpPending');
    assert.equal(byId['copilot-connected'].reconnectRequired, false);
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
        quotaFor: () => ({ status: 'unavailable', refreshing: false }),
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
        quotaFor: () => ({ status: 'unavailable', refreshing: false }),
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

test('account rendering uses shared cached quota and refreshes only valid accounts on explicit request', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-quota-host-'));
  try {
    const storage = new FileStorage(dir);
    const accounts = new AccountStore(storage);
    const agents = new AgentStore(storage, accounts);
    await accounts.create({ id: 'one', label: 'Primary', provider: 'codex', credentialHandle: {} });
    for (const id of ['coder', 'reviewer'])
      await agents.create({ id, alias: id, provider: 'codex', accountId: 'one' });
    const { ManagementPanelProvider } = await loadHostModule<
      typeof import('../../../src/ui/management/managementPanelProvider.ts')
    >(entry, {});
    const reads: string[] = [];
    const messages: ManagementHostMessage[] = [];
    const provider = new ManagementPanelProvider({
      accounts,
      agents,
      codexAdapters: {
        isConnected: () => true,
        quotaFor: () => ({
          status: 'available',
          refreshing: false,
          info: {
            buckets: [{ primary: { usedPercent: 25, remainingPercent: 75 } }],
            observedAt: 123,
            raw: { private: 'not for webview' },
          },
        }),
        refreshQuota: async (accountId: string) => {
          reads.push(accountId);
        },
        mcpReadyFor: () => false,
        mcpFailureReasonFor: () => undefined,
      },
      getDelegationContext: async () => ({ sessionId: 'default', busy: false }),
      readOrpheusSettings: () => ({ delegationEnabled: true, mcpDelegationEnabled: false }),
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
    await host.handleMessage({ type: 'ready' });
    await provider.refresh();
    assert.deepEqual(reads, []);
    const latest = messages.at(-1);
    assert.equal(latest?.type, 'state');
    if (latest?.type === 'state') {
      assert.equal(latest.state.accounts.length, 1);
      assert.equal(latest.state.accounts[0].agentCount, 2);
      assert.equal(latest.state.accounts[0].quota?.info?.buckets[0].primary?.remainingPercent, 75);
      assert.equal('raw' in latest.state.accounts[0].quota!.info!, false);
    }
    await host.handleMessage({ type: 'refreshQuota', accountId: 'unknown' });
    assert.deepEqual(reads, []);
    await host.handleMessage({ type: 'refreshQuota', accountId: 'one' });
    assert.deepEqual(reads, ['one']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('management offers native authentication and separates provider stop, logout and removal', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-native-management-'));
  try {
    const accounts = new AccountStore(new FileStorage(dir));
    const agents = new AgentStore(new FileStorage(dir), accounts);
    const { ManagementPanelProvider } = await loadHostModule<
      typeof import('../../../src/ui/management/managementPanelProvider.ts')
    >(entry, {
      window: { showWarningMessage: async (...args: unknown[]) => args.at(-1) },
    });
    const calls: string[] = [];
    let method: 'native' | undefined;
    const provider = new ManagementPanelProvider({
      accounts,
      agents,
      codexAdapters: {
        isConnected: () => false,
        mcpReadyFor: () => false,
        mcpFailureReasonFor: () => undefined,
        quotaFor: () => ({ status: 'unavailable', refreshing: false }),
        shutdown: async (id: string) => {
          calls.push('stop:' + id);
        },
        logoutNative: async (id: string) => {
          calls.push('logout:' + id);
        },
        ensureConnected: async (id: string) => {
          calls.push('connect:' + id);
        },
      },
      chooseProvider: async () => 'codex',
      buildSignInDeps: () => ({
        openExternal: () => {},
        chooseAuthenticationMethod: async () => method,
        nativeSignIn: async () => {
          calls.push('native-login');
          return { userId: 'user', accountId: 'workspace' };
        },
      }),
      credentials: {},
      disconnectAccount: async (id: string) => {
        calls.push('remove:' + id);
        await accounts.remove(id);
      },
      onChange: async () => {},
      clearAgentThreadRefs: async () => {},
      getDelegationContext: async () => ({ sessionId: 'default', busy: false }),
      previewDelegation: async () => ({}),
      requestDelegation: async () => ({}),
      readOrpheusSettings: () => ({ delegationEnabled: true, mcpDelegationEnabled: false }),
      updateOrpheusSetting: async () => ({}),
    } as never);
    const host = provider as unknown as {
      handleMessage: (message: unknown) => Promise<void>;
      buildState: () => Promise<ManagementRenderState>;
    };
    await host.handleMessage({ type: 'createAccount' });
    assert.deepEqual(await accounts.list(), []);
    assert.deepEqual(calls, []);
    method = 'native';
    await host.handleMessage({ type: 'createAccount' });
    const [account] = await accounts.list();
    assert.equal(account.authenticationMethod, 'native');
    assert.equal((await host.buildState()).accounts[0].authenticationMethod, 'native');
    await host.handleMessage({ type: 'stopAccountProvider', id: account.id });
    assert.ok(await accounts.get(account.id));
    await host.handleMessage({ type: 'connectAccount', id: account.id });
    await host.handleMessage({ type: 'logoutAccount', id: account.id });
    assert.ok(await accounts.get(account.id));
    await host.handleMessage({ type: 'disconnectAccount', id: account.id });
    assert.equal(await accounts.get(account.id), undefined);
    assert.deepEqual(calls, [
      'native-login',
      'connect:' + account.id,
      'stop:' + account.id,
      'connect:' + account.id,
      'logout:' + account.id,
      'remove:' + account.id,
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("reauthenticateAccount migrates a legacy SIWC account to Native Codex and clears its agents' stale thread references", async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-codex-migration-'));
  try {
    const accounts = new AccountStore(new FileStorage(dir));
    const agents = new AgentStore(new FileStorage(dir), accounts);
    await accounts.create({
      id: 'legacy',
      provider: 'codex',
      label: 'Old ChatGPT Account',
      credentialHandle: {},
    });
    await accounts.create({
      id: 'elsewhere',
      provider: 'codex',
      label: 'Unrelated account',
      credentialHandle: {},
      authenticationMethod: 'native',
    });
    await agents.create({ id: 'a1', alias: 'cox', provider: 'codex', accountId: 'legacy' });
    await agents.create({ id: 'a2', alias: 'coxreviewer', provider: 'codex', accountId: 'legacy' });
    await agents.create({ id: 'a3', alias: 'other', provider: 'codex', accountId: 'elsewhere' });

    const { ManagementPanelProvider } = await loadHostModule<
      typeof import('../../../src/ui/management/managementPanelProvider.ts')
    >(entry, {
      window: {
        showInformationMessage: (..._args: unknown[]) => Promise.resolve(undefined),
      },
    });
    const calls: string[] = [];
    const cleared: string[] = [];
    const provider = new ManagementPanelProvider({
      accounts,
      agents,
      codexAdapters: {
        isConnected: () => false,
        mcpReadyFor: () => false,
        mcpFailureReasonFor: () => undefined,
        quotaFor: () => ({ status: 'unavailable', refreshing: false }),
        disconnect: (id: string) => calls.push('disconnect:' + id),
        ensureConnected: async (id: string) => {
          calls.push('connect:' + id);
        },
      },
      chooseProvider: async () => 'codex',
      codexSiwcAuthenticationEnabled: () => false,
      buildSignInDeps: () => ({
        openExternal: () => {},
        nativeSignIn: async (accountId: string) => {
          calls.push('native-login:' + accountId);
          return { userId: 'user', accountId: 'workspace' };
        },
      }),
      credentials: {},
      disconnectAccount: async () => {},
      onChange: async () => {},
      clearAgentThreadRefs: async (agentId: string) => {
        cleared.push(agentId);
      },
      getDelegationContext: async () => ({ sessionId: 'default', busy: false }),
      previewDelegation: async () => ({}),
      requestDelegation: async () => ({}),
      readOrpheusSettings: () => ({ delegationEnabled: true, mcpDelegationEnabled: false }),
      updateOrpheusSetting: async () => ({}),
    } as never);
    const host = provider as unknown as {
      handleMessage: (message: unknown) => Promise<void>;
      buildState: () => Promise<ManagementRenderState>;
    };

    assert.equal((await host.buildState()).codexSiwcEnabled, false);
    await host.handleMessage({ type: 'reauthenticateAccount', id: 'legacy' });

    const migrated = await accounts.get('legacy');
    assert.equal(migrated?.id, 'legacy');
    assert.equal(migrated?.label, 'Old ChatGPT Account');
    assert.equal(migrated?.authenticationMethod, 'native');
    assert.deepEqual(calls, ['native-login:legacy', 'disconnect:legacy', 'connect:legacy']);
    // Only the migrated account's own agents are reset — a2's pair, not the unrelated a3.
    assert.deepEqual(cleared.sort(), ['a1', 'a2']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('directed batch grants require trusted, current user confirmation and expose revocation', async () => {
  const { SessionStore } = await import('../../../src/sessions/sessions.ts');
  const { DelegationAuthorization } =
    await import('../../../src/permissions/delegationAuthorization.ts');
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-grant-host-'));
  try {
    const storage = new FileStorage(dir),
      accounts = new AccountStore(storage),
      agents = new AgentStore(storage, accounts),
      sessions = new SessionStore(storage),
      secrets = new Map<string, string>();
    await accounts.create({ id: 'one', provider: 'codex', label: 'One', credentialHandle: {} });
    await accounts.create({ id: 'two', provider: 'codex', label: 'Two', credentialHandle: {} });
    for (const id of ['a', 'b', 'c'])
      await agents.create({
        id,
        alias: id,
        provider: 'codex',
        accountId: id === 'a' ? 'one' : 'two',
      });
    await sessions.create('s');
    await sessions.setWorkspacePath('s', dir);
    const authorization = new DelegationAuthorization(
      {
        get: async (k) => secrets.get(k),
        store: async (k, v) => {
          secrets.set(k, v);
        },
        delete: async (k) => {
          secrets.delete(k);
        },
      },
      agents,
      sessions,
      accounts,
    );
    let trusted = true;
    let sessionId = 's';
    let change: undefined | (() => Promise<void>);
    const details: string[] = [];
    const { ManagementPanelProvider } = await loadHostModule<
      typeof import('../../../src/ui/management/managementPanelProvider.ts')
    >(entry, {
      workspace: {
        get isTrusted() {
          return trusted;
        },
      },
      window: {
        showWarningMessage: async (message: string, options: { detail?: string }) => {
          details.push(options.detail ?? message);
          await change?.();
          return message.startsWith('Revoke') ? 'Revoke' : 'Authorize';
        },
      },
    });
    const registry = {
      isConnected: () => false,
      quotaFor: () => ({ status: 'unavailable', refreshing: false }),
      mcpReadyFor: () => false,
      mcpFailureReasonFor: () => undefined,
    };
    const provider = new ManagementPanelProvider({
      accounts,
      agents,
      authorization,
      codexAdapters: registry,
      onChange: async () => {},
      getDelegationContext: async () => ({ sessionId, busy: false, workspaceLabel: dir }),
      readOrpheusSettings: () => ({ delegationEnabled: true, mcpDelegationEnabled: false }),
    } as unknown as ManagementPanelDeps);
    const host = provider as unknown as {
      panel: unknown;
      handleMessage: (message: ManagementWebviewMessage) => Promise<void>;
    };
    const messages: ManagementHostMessage[] = [];
    host.panel = {
      webview: { postMessage: (message: ManagementHostMessage) => messages.push(message) },
    };
    const grant: ManagementWebviewMessage = {
      type: 'grantDelegation',
      sessionId: 's',
      fromAgentId: 'a',
      toAgentIds: ['b', 'c'],
      scope: 'workspace',
      bidirectional: true,
    };
    trusted = false;
    await assert.rejects(() => host.handleMessage(grant), /trusted workspace/);
    assert.equal(secrets.size, 0);
    trusted = true;
    await host.handleMessage(grant);
    assert.equal((await authorization.list()).length, 4);
    assert.match(details[0], /account ID one/);
    assert.match(details[0], /account ID two/);
    assert.match(details[0], /↔/);
    assert.match(details[0], /future conversations/);
    const first = (await authorization.list())[0];
    await host.handleMessage({ type: 'revokeDelegation', id: first.id });
    assert.ok((await authorization.list())[0].revokedAt);
    sessionId = 'other';
    await assert.rejects(() => host.handleMessage(grant), /scope changed/);
    sessionId = 's';
    change = async () => {
      await agents.update({
        ...(await agents.get('a'))!,
        instructions: 'changed during confirmation',
      });
    };
    await assert.rejects(
      () => host.handleMessage(grant),
      /configuration changed during confirmation/,
    );
    assert.ok(
      messages.some(
        (message) => message.type === 'state' && message.state.delegationGrants?.length === 4,
      ),
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Gemini Add account uses native management, supports multiple agents and rejects unsupported configuration', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-gemini-management-'));
  try {
    const accounts = new AccountStore(new FileStorage(dir)),
      agents = new AgentStore(new FileStorage(dir), accounts);
    const { AntigravityAdapterRegistry } =
      await import('../../../src/providers/antigravity/antigravityAdapterRegistry.ts');
    const calls: string[][] = [];
    let logins = 0,
      paths = 0;
    const native = new AntigravityAdapterRegistry({
      accounts,
      runtimeRoot: dir,
      selectExecutable: async () => process.execPath,
      interactiveLogin: async () => {
        logins++;
      },
      run: async (_exe, args) => {
        calls.push(args);
        const stdout =
          args[0] === '--version'
            ? '1.5.33'
            : args[0] === 'login'
              ? 'Signed in as fixture@example.invalid (Google OAuth).'
              : args[0] === 'models'
                ? 'gemini-4-hydrogen-high\tGemini 4 High'
                : JSON.stringify({
                    status: 'SUCCESS',
                    command: {
                      name: 'usage',
                      data: {
                        groups: [
                          {
                            name: 'Gemini Models',
                            buckets: [
                              {
                                id: 'weekly',
                                remaining_fraction: 0.75,
                                reset_time: '2026-12-24T11:45:54Z',
                              },
                            ],
                          },
                        ],
                      },
                    },
                  });
        return { code: 0, stdout, stderr: '' };
      },
    });
    const { ManagementPanelProvider } = await loadHostModule<
      typeof import('../../../src/ui/management/managementPanelProvider.ts')
    >(entry, { window: { showWarningMessage: async (...args: unknown[]) => args.at(-1) } });
    const unexpected = new Proxy(
      {},
      {
        get: () => {
          throw new Error('Other provider or credential access');
        },
      },
    );
    const messages: ManagementHostMessage[] = [];
    const provider = new ManagementPanelProvider({
      accounts,
      agents,
      antigravityAdapters: native,
      codexAdapters: unexpected,
      copilotAdapters: unexpected,
      claudeAdapters: unexpected,
      credentials: unexpected,
      chooseProvider: async () => 'antigravity',
      getDelegationContext: async () => ({ sessionId: 's', busy: false }),
      readOrpheusSettings: () => ({ delegationEnabled: true, mcpDelegationEnabled: false }),
      onChange: async () => {},
      configureAntigravityExecutable: async () => {
        paths++;
      },
      reauthenticateAntigravity: (id: string) => native.signIn(id),
      disconnectAccount: async (id: string) => {
        await native.shutdown(id);
        await accounts.remove(id);
      },
      clearAgentThreadRefs: async () => {},
    } as unknown as ManagementPanelDeps);
    const host = provider as unknown as {
      panel: unknown;
      handleMessage(message: ManagementWebviewMessage): Promise<void>;
    };
    host.panel = {
      webview: { postMessage: (message: ManagementHostMessage) => messages.push(message) },
    };
    await host.handleMessage({ type: 'createAccount' });
    const account = (await accounts.list())[0];
    assert.equal(account.provider, 'antigravity');
    await assert.rejects(
      host.handleMessage({ type: 'createAccount' }),
      /one native Google account/,
    );
    for (const alias of ['first', 'second'])
      await host.handleMessage({
        type: 'createAgent',
        agent: { alias, provider: 'antigravity', accountId: account.id },
      });
    await host.handleMessage({ type: 'loadModels', accountId: account.id });
    const state = (messages.at(-1) as { state: ManagementRenderState }).state;
    assert.equal(state.agents.length, 2);
    assert.equal(state.agents[0].status, 'executionBlocked');
    assert.equal(state.accounts[0].antigravity?.authentication, 'authenticated');
    assert.equal(state.modelsByAccount[account.id][0].id, 'gemini-4-hydrogen-high');
    await assert.rejects(
      host.handleMessage({
        type: 'createAgent',
        agent: {
          alias: 'unsafe',
          provider: 'antigravity',
          accountId: account.id,
          permissionMode: 'workspaceWrite',
        },
      }),
      /conversation-only/,
    );
    await assert.rejects(
      host.handleMessage({
        type: 'updateAgent',
        agent: { ...(await agents.list())[0], networkAccess: true },
      }),
      /conversation-only/,
    );
    await host.handleMessage({ type: 'configureAntigravityExecutable' });
    assert.equal(paths, 1);
    await host.handleMessage({ type: 'reauthenticateAccount', id: account.id });
    assert.equal(logins, 1);
    await host.handleMessage({ type: 'disconnectAccount', id: account.id });
    assert.equal((await accounts.list()).length, 0);
    assert.ok(
      calls.every((args) => ['--version', 'login', 'models', 'usage'].includes(args[0])),
      'no native logout or ACP execution',
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
