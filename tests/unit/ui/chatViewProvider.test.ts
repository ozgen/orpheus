import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadHostModule } from '../../fixtures/vscode/loadModule.ts';
import { FileStorage } from '../../../src/storage/storage.ts';
import { AccountStore } from '../../../src/accounts/accounts.ts';
import { AgentStore } from '../../../src/agents/agents.ts';
import { SessionStore } from '../../../src/sessions/sessions.ts';
import { createFakeCodexAdapter } from '../orchestration/fakes/fakeCodexAdapter.ts';
import { Orchestration } from '../../../src/orchestration/orchestration.ts';
import type { HostMessage } from '../../../src/ui/chatProtocol.ts';
import type { WebviewMessage } from '../../../src/ui/chatProtocol.ts';
import type { ChatRenderState } from '../../../src/ui/chatProtocol.ts';
import type { CodexAdapterRegistry } from '../../../src/providers/codex/codexAdapterRegistry.ts';
import type { ProviderAvailabilityCheck } from '../../../src/orchestration/orchestration.ts';
import { nativeApprovalOptions } from '../../../src/providers/codex/codexApprovals.ts';
import type { PendingApproval } from '../../../src/ui/approvalRegistry.ts';

const entry = fileURLToPath(new URL('../../../src/ui/chatViewProvider.ts', import.meta.url));

async function setup(failConnection = true, isProviderAvailable?: ProviderAvailabilityCheck) {
  const adapter = createFakeCodexAdapter();
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-chat-host-'));
  const repo = join(dir, 'repo');
  await mkdir(join(repo, '.git'), { recursive: true });
  const storage = new FileStorage(dir);
  const accounts = new AccountStore(storage);
  const agents = new AgentStore(storage, accounts);
  const sessions = new SessionStore(storage);
  await accounts.create({
    id: 'account',
    label: 'Account',
    provider: 'codex',
    credentialHandle: {},
  });
  await agents.create({ id: 'coder', alias: 'coder', provider: 'codex', accountId: 'account' });
  const states: ChatRenderState[] = [];
  const clipboardWrites: string[] = [];
  const clipboardReplies: HostMessage[] = [];
  const picks: Record<string, unknown>[] = [];
  const menus: unknown[][] = [];
  const warnings: { message: string; detail?: string }[] = [];
  let warningChoice = 'Delete';
  const opened: { document: unknown; options: unknown }[] = [];
  class Range {
    start: { line: number; character: number };
    end: { line: number; character: number };
    constructor(line: number, column: number, endLine: number, endColumn: number) {
      this.start = { line, character: column };
      this.end = { line: endLine, character: endColumn };
    }
  }
  const diffCommands: unknown[][] = [];
  const gitChanges: { uri: { fsPath: string }; originalUri: { fsPath: string } }[] = [];
  const api = {
    commands: {
      executeCommand: async (...args: unknown[]) => {
        diffCommands.push(args);
      },
    },
    extensions: {
      getExtension: () => ({
        isActive: true,
        exports: {
          getAPI: () => ({
            getRepository: () => ({
              status: async () => {},
              state: { workingTreeChanges: gitChanges, indexChanges: [] },
            }),
          }),
        },
      }),
    },
    env: {
      clipboard: {
        writeText: async (value: string) => {
          clipboardWrites.push(value);
        },
      },
    },
    Uri: { file: (path: string) => ({ fsPath: path }) },
    Range,
    workspace: {
      isTrusted: true,
      workspaceFolders: [{ uri: { fsPath: repo }, name: 'Repo' }],
      openTextDocument: async (uri: { fsPath: string }) => ({
        uri,
        lineCount: 100,
        lineAt: () => ({ text: 'some source text' }),
      }),
    },
    window: {
      showTextDocument: async (document: unknown, options: unknown) => {
        opened.push({ document, options });
      },
      showQuickPick: async (items: unknown[]) => {
        menus.push(items);
        return picks.shift() ?? { mode: 'conversation' };
      },
      showInformationMessage: async () => undefined,
      showInputBox: async () => 'Renamed',
      showWarningMessage: async (message: string, options?: { detail?: string }) => {
        warnings.push({ message, detail: options?.detail });
        return warningChoice;
      },
    },
  };
  const { ChatViewProvider } = await loadHostModule<
    typeof import('../../../src/ui/chatViewProvider.ts')
  >(entry, api);
  let provider: InstanceType<typeof ChatViewProvider>;
  const registry = {
    isConnected: () => false,
    ensureConnected: async () => {
      const session = await new SessionStore(new FileStorage(dir)).get('default');
      assert.equal(session?.history.length, 1);
      assert.equal(session?.workspacePath, repo);
      assert.equal(states.at(-1)?.history.length, 1);
      assert.equal(states.at(-1)?.busy, true);
      if (failConnection) throw new Error('Connection refused');
      return adapter;
    },
  } as unknown as CodexAdapterRegistry;
  const orchestration = new Orchestration(
    agents,
    sessions,
    () => adapter,
    async () => [],
    undefined,
    {
      prepare: async () => {
        await provider.refresh();
        const cwd = await provider.prepareWorkspace('default');
        await registry.ensureConnected('account');
        return { cwd };
      },
    },
    isProviderAvailable,
  );
  provider = new ChatViewProvider(
    {} as never,
    accounts,
    agents,
    sessions,
    orchestration,
    registry,
    {
      get: (_key: string, fallback: unknown) => fallback,
      update: async () => {},
    } as never,
  );
  const host = provider as unknown as {
    view: unknown;
    handleMessage: (message: WebviewMessage) => Promise<void>;
    submitPrompt: (alias: string, text: string) => Promise<void>;
    selectWorkspace: () => Promise<void>;
    renameSession: (id: string) => Promise<void>;
    deleteSession: (id: string) => Promise<void>;
  };
  host.view = {
    webview: {
      postMessage: (message: HostMessage) => {
        if (message.type === 'state') states.push(message.state);
        else clipboardReplies.push(message);
      },
    },
  };
  return {
    dir,
    repo,
    sessions,
    agents,
    provider,
    host,
    registry,
    states,
    api,
    adapter,
    opened,
    clipboardWrites,
    clipboardReplies,
    diffCommands,
    gitChanges,
    picks,
    menus,
    warnings,
    setWarningChoice: (choice: string) => {
      warningChoice = choice;
    },
  };
}

test('host persists the auto-selected repository and submitted message before a failed connection', async () => {
  const { dir, host, sessions, states, repo } = await setup();
  try {
    await host.submitPrompt('coder', 'Keep my message');
    const session = await sessions.get('default');
    assert.equal(session?.workspacePath, repo);
    assert.deepEqual(
      session?.history.map((entry) => entry.content),
      ['Keep my message'],
    );
    assert.equal(states.at(-1)?.history.length, 1);
    assert.equal(states.at(-1)?.busy, false);
    assert.match(states.at(-1)?.error ?? '', /Connection refused/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('host supports persisted general-conversation selection and native rename/delete dialogs', async () => {
  const { dir, host, sessions, states, setWarningChoice } = await setup();
  try {
    await host.selectWorkspace();
    assert.equal((await sessions.get('default'))?.workspacePath, null);
    await host.renameSession('default');
    assert.equal((await sessions.get('default'))?.title, 'Renamed');
    setWarningChoice('Cancel');
    await host.deleteSession('default');
    assert.ok(await sessions.get('default'));
    setWarningChoice('Delete');
    await host.deleteSession('default');
    assert.equal(await sessions.get('default'), undefined);
    assert.equal(states.at(-1)?.history.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Settings menu targets the existing Management settings tab and preserves other actions', async () => {
  const { dir, provider, picks, menus, diffCommands } = await setup();
  try {
    picks.push({ label: 'Settings', command: 'orpheus.manageAgents', args: ['settings'] });
    await provider.showSettings();
    assert.deepEqual(
      Array.from(menus[0], (item) => (item as { label: string }).label),
      [
        'Settings',
        'Configure Agent',
        'Delegate Task',
        'Sign in with ChatGPT',
        'Disconnect Account',
      ],
    );
    assert.deepEqual(diffCommands, [['orpheus.manageAgents', 'settings']]);
    picks.push({ label: 'Configure Agent', command: 'orpheus.configureAgent' });
    await provider.showSettings();
    assert.deepEqual(diffCommands.at(-1), ['orpheus.configureAgent']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('host rejects untrusted submissions before writing history or starting a provider', async () => {
  const { dir, host, sessions, states, api } = await setup();
  try {
    api.workspace.isTrusted = false;
    await host.submitPrompt('coder', 'Blocked');
    assert.equal(await sessions.get('default'), undefined);
    assert.match(states.at(-1)?.error ?? '', /Trust this workspace/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('parent streaming keeps newly persisted delegation history visible without duplicating messages', async () => {
  const { dir, host, sessions, states, adapter } = await setup(false);
  try {
    adapter.streamResponse = async function* () {
      yield { type: 'delta', text: 'Before ' };
      await sessions.appendHistory('default', {
        agentId: 'reviewer',
        role: 'assistant',
        content: 'Delegated result',
        timestamp: new Date().toISOString(),
      });
      yield { type: 'delta', text: 'after' };
      yield { type: 'done' };
    };
    await host.submitPrompt('coder', 'Delegate this');
    const resumed = states.find((state) => state.streaming?.partialText === 'Before after');
    assert.equal(
      resumed?.history.some((entry) => entry.content === 'Delegated result'),
      true,
    );
    assert.equal(
      states.at(-1)?.history.filter((entry) => entry.content === 'Delegate this').length,
      1,
    );
    assert.equal(
      states.at(-1)?.history.filter((entry) => entry.content === 'Before after').length,
      1,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a clicked file reference opens the selected workspace file at the requested line and column', async () => {
  const { dir, repo, sessions, host, opened } = await setup(false);
  try {
    await sessions.create('default');
    await sessions.setWorkspacePath('default', repo);
    await writeFile(join(repo, 'app.ts'), 'some source text');
    await host.handleMessage({ type: 'openFile', sessionId: 'default', reference: 'app.ts:42:3' });
    assert.equal(opened.length, 1);
    const selection = (
      opened[0].options as { selection: { start: { line: number; character: number } } }
    ).selection;
    assert.equal(selection.start.line, 41);
    assert.equal(selection.start.character, 2);
    await host.handleMessage({
      type: 'openFile',
      sessionId: 'other-session',
      reference: 'app.ts:1',
    });
    assert.equal(opened.length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('clipboard handlers copy raw code and original response Markdown using VS Code and acknowledge only successful writes', async () => {
  const { dir, host, api, adapter, clipboardWrites, clipboardReplies } = await setup(false);
  try {
    const code = 'git status\nprintf "done"';
    const markdown = '## Summary\n\n- Item\n\n```sh\ngit status\n```\n[source](/repo/app.ts:42)';
    await host.handleMessage({ type: 'copyCode', text: code, requestId: 'code-1' });
    await host.handleMessage({ type: 'copyResponse', text: markdown, requestId: 'response-1' });
    assert.deepEqual(clipboardWrites, [code, markdown]);
    assert.deepEqual(JSON.parse(JSON.stringify(clipboardReplies)), [
      { type: 'clipboardResult', requestId: 'code-1', ok: true },
      { type: 'clipboardResult', requestId: 'response-1', ok: true },
    ]);
    api.env.clipboard.writeText = async () => {
      throw new Error('Clipboard unavailable');
    };
    await host.handleMessage({ type: 'copyCode', text: code, requestId: 'failed-1' });
    assert.deepEqual(JSON.parse(JSON.stringify(clipboardReplies.at(-1))), {
      type: 'clipboardResult',
      requestId: 'failed-1',
      ok: false,
    });
    assert.equal(adapter.calls.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('clipboard acknowledgement waits for write completion and rejects invalid message payloads', async () => {
  const { dir, host, api, clipboardReplies } = await setup(false);
  try {
    let complete!: () => void;
    let calls = 0;
    api.env.clipboard.writeText = () => {
      calls++;
      return new Promise<void>((resolve) => {
        complete = resolve;
      });
    };
    const pending = host.handleMessage({
      type: 'copyResponse',
      text: '**original**',
      requestId: 'pending',
    });
    assert.equal(clipboardReplies.length, 0);
    complete();
    await pending;
    assert.equal(clipboardReplies.length, 1);
    await host.handleMessage({
      type: 'copyCode',
      text: 42,
      requestId: 'invalid',
    } as unknown as WebviewMessage);
    await host.handleMessage({
      type: 'copyResponse',
      text: 'text',
      requestId: {},
    } as unknown as WebviewMessage);
    assert.equal(calls, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('permission selector changes only the selected agent in this conversation and can restore defaults', async () => {
  const { dir, sessions, agents, host, picks, states } = await setup(false);
  try {
    await agents.create({
      id: 'reviewer',
      alias: 'reviewer',
      accountId: 'account',
      provider: 'codex',
      permissionMode: 'workspaceWrite',
      approvalPolicy: 'never',
    });
    picks.push({ action: 'mode' }, { value: 'workspaceWrite' });
    await host.handleMessage({
      type: 'configurePermissions',
      sessionId: 'default',
      agentAlias: 'coder',
    });
    const restored = await new SessionStore(new FileStorage(dir)).get('default');
    assert.equal(restored?.agentPermissions?.coder.permissionMode, 'workspaceWrite');
    assert.equal(restored?.agentPermissions?.reviewer, undefined);
    assert.equal((await agents.get('coder'))?.permissionMode, undefined);
    assert.equal(
      states.at(-1)?.agents.find((agent) => agent.id === 'coder')?.permissionMode,
      'workspaceWrite',
    );
    assert.equal(
      states.at(-1)?.agents.find((agent) => agent.id === 'reviewer')?.approvalPolicy,
      'never',
    );
    picks.push({ action: 'reset' });
    await host.handleMessage({
      type: 'configurePermissions',
      sessionId: 'default',
      agentAlias: 'coder',
    });
    assert.equal((await sessions.get('default'))?.agentPermissions?.coder, undefined);
    assert.equal(
      states.at(-1)?.agents.find((agent) => agent.id === 'coder')?.permissionMode,
      'readOnly',
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('full access requires explicit risk confirmation without changing the agent default or approval policy', async () => {
  const { dir, sessions, agents, host, picks, warnings, setWarningChoice } = await setup(false);
  try {
    picks.push({ action: 'mode' }, { value: 'dangerFullAccess' });
    await host.handleMessage({
      type: 'configurePermissions',
      sessionId: 'default',
      agentAlias: 'coder',
    });
    assert.equal((await sessions.get('default'))?.agentPermissions?.coder, undefined);
    assert.ok(warnings[0].detail?.includes('outside the workspace'));
    assert.ok(warnings[0].detail?.includes('network'));
    setWarningChoice('Allow full access');
    picks.push({ action: 'mode' }, { value: 'dangerFullAccess' });
    await host.handleMessage({
      type: 'configurePermissions',
      sessionId: 'default',
      agentAlias: 'coder',
    });
    assert.deepEqual((await sessions.get('default'))?.agentPermissions?.coder, {
      permissionMode: 'dangerFullAccess',
    });
    assert.equal((await agents.get('coder'))?.permissionMode, undefined);
    assert.equal((await agents.get('coder'))?.approvalPolicy, undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('diff messages resolve persisted provider identities and reject stale, forged and outside-workspace targets', async () => {
  const { dir, repo, sessions, host, gitChanges, diffCommands } = await setup();
  try {
    await sessions.create('default');
    await sessions.setWorkspacePath('default', repo);
    const path = join(repo, 'changed.ts');
    await writeFile(path, 'existing user content');
    gitChanges.push({ uri: { fsPath: path }, originalUri: { fsPath: path } });
    const parts: import('../../../src/providers/provider.contract.ts').ResponsePart[] = [
      {
        type: 'activity',
        id: 'apply',
        kind: 'fileChange',
        title: 'Changes',
        status: 'completed',
        changes: [
          { path, kind: 'add', diff: 'provider content' },
          { path: join(dir, 'private.ts'), kind: 'delete', diff: 'secret' },
        ],
      },
    ];
    await sessions.appendHistory('default', {
      taskId: 'task',
      agentId: 'coder',
      role: 'assistant',
      content: 'Done',
      timestamp: 'time',
      responseParts: parts,
    });
    const reopened = new SessionStore(new FileStorage(dir));
    assert.deepEqual((await reopened.get('default'))?.history[0].responseParts, parts);
    const message = {
      type: 'openChangeDiff' as const,
      sessionId: 'default',
      taskId: 'task',
      activityId: 'apply',
      fileIndex: 0,
    };
    await host.handleMessage({ ...message, sessionId: 'stale' });
    await assert.rejects(
      host.handleMessage({ ...message, activityId: 'forged' }),
      /no longer available/,
    );
    await assert.rejects(host.handleMessage({ ...message, fileIndex: 10 }), /no longer available/);
    await assert.rejects(host.handleMessage({ ...message, fileIndex: 1 }), /outside/);
    assert.equal(diffCommands.length, 0);
    await host.handleMessage(message);
    assert.deepEqual(diffCommands, [['git.openChange', { fsPath: path }]]);
    assert.equal(await readFile(path, 'utf8'), 'existing user content');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

for (const selection of ['accept', 'disconnect']) {
  test(`MCP tool approval uses the existing inline UI and resolves on ${selection}`, async () => {
    const { dir, repo, sessions, provider, host, states } = await setup();
    try {
      await sessions.create('default');
      await sessions.setWorkspacePath('default', repo);
      await sessions.setThreadRef('default', 'coder', 'mcp-thread');
      const method = 'mcpServer/elicitation/request';
      const params = {
        threadId: 'mcp-thread',
        turnId: 'mcp-turn',
        serverName: 'orpheus',
        environmentId: null,
        mode: 'form',
        message: 'Allow the orpheus MCP server to run tool "delegate_task"?',
        requestedSchema: { type: 'object', properties: {} },
        _meta: {
          codex_approval_kind: 'mcp_tool_call',
          tool_name: 'delegate_task',
          tool_params: { alias: 'reviewer', task: 'Review the diff' },
        },
      };
      const posted = new Promise<PendingApproval>((resolve) => {
        host.view = {
          webview: {
            postMessage: (message: HostMessage) => {
              if (message.type !== 'state') return;
              states.push(message.state);
              const approval = message.state.pendingApprovals[0];
              if (approval) resolve(approval);
            },
          },
        };
      });
      const pending = provider.requestApproval('account', {
        method,
        params,
        options: nativeApprovalOptions(method, params).map(
          ({ response: _response, ...option }) => option,
        ),
      });
      const approval = await posted;
      assert.equal(approval.summary, params.message);
      assert.equal(approval.sessionId, 'default');
      assert.equal(approval.agentId, 'coder');
      assert.match(approval.options?.[0].detail ?? '', /Review the diff/);
      if (selection === 'disconnect') provider.rejectApprovalsForAccount('account');
      else
        await host.handleMessage({
          type: 'resolveApproval',
          requestId: approval.requestId,
          decision: selection,
        });
      assert.equal(await pending, selection === 'accept' ? 'accept' : false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}

test('MCP tool approval fails closed without a trusted workspace or a known caller thread', async () => {
  const { dir, repo, sessions, provider, api } = await setup();
  try {
    await sessions.create('default');
    await sessions.setThreadRef('default', 'coder', 'mcp-thread');
    const request = {
      method: 'mcpServer/elicitation/request',
      params: { threadId: 'mcp-thread', message: 'Approve MCP tool?' },
    };
    assert.equal(await provider.requestApproval('account', request), false);
    await sessions.setWorkspacePath('default', repo);
    api.workspace.isTrusted = false;
    assert.equal(await provider.requestApproval('account', request), false);
    api.workspace.isTrusted = true;
    assert.equal(await provider.requestApproval('another-account', request), false);
    assert.equal(
      await provider.requestApproval('account', { ...request, params: { threadId: 'unknown' } }),
      false,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('T042 Account layer: a cross-account delegation approval names both accounts and the shared task content', async () => {
  const { dir, host, provider, states } = await setup(true);
  try {
    const storage = new FileStorage(dir);
    const accounts = new AccountStore(storage);
    await accounts.create({
      id: 'account-2',
      label: 'Secondary Account',
      provider: 'codex',
      credentialHandle: {},
    });
    const agents = new AgentStore(storage, accounts);
    await agents.create({
      id: 'reviewer',
      alias: 'reviewer',
      provider: 'codex',
      accountId: 'account-2',
    });
    const fromAgent = await agents.resolve('coder');
    const toAgent = await agents.resolve('reviewer');
    const pending = provider.requestDelegationApproval(
      fromAgent,
      toAgent,
      'Share this diff',
      'default',
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    const approval = states.at(-1)?.pendingApprovals.find((a) => a.agentAlias === 'reviewer');
    assert.match(approval?.summary ?? '', /Cross-account delegation/);
    assert.match(approval?.summary ?? '', /Account/);
    assert.match(approval?.summary ?? '', /Secondary Account/);
    assert.match(approval?.summary ?? '', /Share this diff/);
    await host.handleMessage({
      type: 'resolveApproval',
      requestId: approval!.requestId,
      decision: 'deny',
    });
    assert.equal(await pending, false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('T059: retryTask re-invokes orchestration.retry for the addressed task and updates state, mirroring cancel/openChangeDiff addressing', async () => {
  const { dir, host, sessions, states } = await setup(true);
  try {
    await host.submitPrompt('coder', 'Keep my message');
    const failed = (await sessions.get('default'))?.tasks?.[0];
    assert.equal(failed?.status, 'failed');

    await host.handleMessage({ type: 'retryTask', sessionId: 'not-default', taskId: failed!.id });
    assert.equal((await sessions.get('default'))?.tasks?.length, 1);

    await host.handleMessage({ type: 'retryTask', sessionId: 'default', taskId: failed!.id });
    const retried = (await sessions.get('default'))?.tasks?.find((t) => t.id === failed!.id);
    assert.equal((await sessions.get('default'))?.tasks?.length, 1);
    assert.equal(retried?.status, 'failed');
    assert.equal(retried?.previousAttempts?.length, 1);
    assert.equal(retried?.previousAttempts?.[0].status, 'failed');
    assert.ok(states.at(-1)?.error);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('getDelegationContext/previewDelegation/requestDelegation wrap buildBaseState/Orchestration.previewDelegation/runDelegation, never reimplementing them', async () => {
  const { dir, host, provider, sessions, states } = await setup(false);
  try {
    const storage = new FileStorage(dir);
    const agents = new AgentStore(storage, new AccountStore(storage));
    await agents.create({
      id: 'reviewer',
      alias: 'reviewer',
      provider: 'codex',
      accountId: 'account',
      delegationAuthorization: 'allow',
    });

    await host.submitPrompt('coder', 'First message');
    // Mark the reviewer as participating; this fixture has no delegation approval callback.
    await sessions.setThreadRef('default', 'reviewer', 'prior-thread');

    const context = await provider.getDelegationContext();
    assert.equal(context.sessionId, 'default');
    assert.equal(context.defaultFromAlias, 'coder');
    assert.equal(context.busy, false);

    const preview = await provider.previewDelegation('coder', 'reviewer');
    assert.ok(!('error' in preview));

    await provider.requestDelegation('coder', 'reviewer', 'Review the diff');
    const session = await sessions.get('default');
    assert.equal(
      session?.history.some(
        (entry) => entry.agentId === 'reviewer' && entry.content.includes('Review the diff'),
      ),
      true,
    );
    assert.equal(states.at(-1)?.sessionId, 'default');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('composerAgentSelected overrides the history-derived default and is scoped per session', async () => {
  const { dir, host, provider, agents } = await setup(false);
  try {
    await agents.create({
      id: 'reviewer',
      alias: 'reviewer',
      provider: 'codex',
      accountId: 'account',
    });

    // History alone would select coder.
    await host.submitPrompt('coder', 'First message');
    await host.handleMessage({ type: 'composerAgentSelected', agentAlias: 'reviewer' });

    const context = await provider.getDelegationContext();
    assert.equal(context.defaultFromAlias, 'reviewer');

    await host.handleMessage({ type: 'composerAgentSelected', agentAlias: 'no-such-alias' });
    const contextAfterUnknown = await provider.getDelegationContext();
    assert.equal(contextAfterUnknown.defaultFromAlias, 'coder');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('handleAgentToolCall (agent-initiated delegation) applies the same restart-regression fix as manual delegation: an authenticated but not-yet-connected teammate is not reported unavailable', async () => {
  const { dir, host, provider, agents, sessions, adapter, registry, states } = await setup(
    false,
    async () => ({ available: true }),
  );
  try {
    // The shared fixture assumes one submit; delegation needs an unconditional connection stub.
    (registry as unknown as { ensureConnected: () => Promise<typeof adapter> }).ensureConnected =
      async () => adapter;
    await agents.create({
      id: 'reviewer',
      alias: 'reviewer',
      provider: 'codex',
      accountId: 'account',
      delegationAuthorization: 'allow',
    });
    await sessions.create('default');
    await sessions.setThreadRef('default', 'reviewer', 'prior-thread');

    let coderThreadRef: string | undefined;
    const baseSubmit = adapter.submitPrompt;
    adapter.submitPrompt = async (ref, prompt, options) => {
      const result = await baseSubmit(ref, prompt, options);
      if (!coderThreadRef) coderThreadRef = result.threadRef;
      return result;
    };
    let outcome: unknown;
    adapter.streamResponse = async function* (threadRef) {
      if (threadRef === coderThreadRef) {
        outcome = await provider.handleAgentToolCall('account', {
          namespace: null,
          tool: 'delegate_to_agent',
          arguments: { alias: 'reviewer', task: 'Review the diff' },
          threadId: threadRef,
        });
      }
      yield { type: 'delta', text: 'ok' };
      yield { type: 'done' };
    };

    await host.submitPrompt('coder', 'Start');
    assert.equal((outcome as { success: boolean }).success, true);
    assert.equal((outcome as { text: string }).text, 'ok');
    assert.ok(
      states.some((state) =>
        state.tasks?.some(
          (task) =>
            task.delegatedBy === 'coder' &&
            task.status === 'running' &&
            task.partialResult === 'ok',
        ),
      ),
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('host surfaces a chat banner when the account quota is exhausted', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-chat-quota-'));
  try {
    const storage = new FileStorage(dir);
    const accounts = new AccountStore(storage);
    const agents = new AgentStore(storage, accounts);
    const sessions = new SessionStore(storage);
    await accounts.create({
      id: 'account',
      label: 'Account',
      provider: 'codex',
      credentialHandle: {},
    });
    await agents.create({ id: 'coder', alias: 'coder', provider: 'codex', accountId: 'account' });
    const states: ChatRenderState[] = [];
    const registry = {
      isConnected: () => true,
      resolve: () => ({}),
      quotaFor: () => ({ status: 'exhausted', refreshing: false }),
    } as unknown as CodexAdapterRegistry;
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => {
        throw new Error('not used');
      },
      async () => [],
    );
    const { ChatViewProvider } = await loadHostModule<
      typeof import('../../../src/ui/chatViewProvider.ts')
    >(entry, {
      workspace: { isTrusted: true, workspaceFolders: [] },
    });
    const provider = new ChatViewProvider(
      {} as never,
      accounts,
      agents,
      sessions,
      orchestration,
      registry,
      { get: (_key: string, fallback: unknown) => fallback, update: async () => {} } as never,
    );
    const host = provider as unknown as { view: unknown };
    host.view = {
      webview: {
        postMessage: (message: HostMessage) => {
          if (message.type === 'state') states.push(message.state);
        },
      },
    };
    await provider.refresh();
    assert.match(states.at(-1)?.warning ?? '', /Quota limit exhausted for Account/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('/compact posts a completion warning and leaves history/tasks untouched', async () => {
  const { dir, host, sessions, states } = await setup(false);
  try {
    await host.submitPrompt('coder', 'Hello first');
    const before = await sessions.get('default');
    await host.submitPrompt('coder', '/compact');
    const after = await sessions.get('default');
    assert.deepEqual(after?.history, before?.history);
    assert.deepEqual(after?.tasks, before?.tasks);
    assert.match(states.at(-1)?.warning ?? '', /Context compacted for @coder/);
    assert.equal(states.at(-1)?.busy, false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('/compact failure (no provider thread yet) surfaces via error, not silently', async () => {
  const { dir, host, states } = await setup(false);
  try {
    await host.submitPrompt('coder', '/compact');
    assert.match(states.at(-1)?.error ?? '', /No active thread to compact/);
    assert.equal(states.at(-1)?.busy, false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('/compact is a no-op while already busy', async () => {
  const { dir, host, adapter } = await setup(false);
  try {
    let requestCompactionCalled = false;
    adapter.requestCompaction = async () => {
      requestCompactionCalled = true;
    };
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    adapter.streamResponse = async function* () {
      await gate;
      yield { type: 'delta', text: 'ok' };
      yield { type: 'done' };
    };
    const running = host.submitPrompt('coder', 'Hello');
    await new Promise((resolve) => setTimeout(resolve, 0));
    await host.submitPrompt('coder', '/compact');
    assert.equal(requestCompactionCalled, false);
    release();
    await running;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
