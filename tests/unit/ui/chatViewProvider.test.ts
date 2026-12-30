import { RepositoryGrants, promptRoots } from '../../../src/permissions/repositoryGrants.ts';
import { ClaudeFileGrants } from '../../../src/providers/claude/claudeFileGrants.ts';
import {
  ClaudeAdapterRegistry,
  CLAUDE_UNAVAILABLE_REASON,
} from '../../../src/providers/claude/claudeAdapterRegistry.ts';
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
import type { CopilotAdapterRegistry } from '../../../src/providers/copilot/copilotAdapterRegistry.ts';
import type { ProviderAvailabilityCheck } from '../../../src/orchestration/orchestration.ts';
import { nativeApprovalOptions } from '../../../src/providers/codex/codexApprovals.ts';
import type { PendingApproval } from '../../../src/ui/approvalRegistry.ts';
import { AttachmentStorage } from '../../../src/storage/attachmentStorage.ts';

const entry = fileURLToPath(new URL('../../../src/ui/chatViewProvider.ts', import.meta.url));

async function setup(
  failConnection = true,
  isProviderAvailable?: ProviderAvailabilityCheck,
  approveDelegation: () => Promise<boolean> = async () => false,
  claudeAdapters: ClaudeAdapterRegistry | Record<string, unknown> = new ClaudeAdapterRegistry(),
  claudeAvailable: () => boolean = () => false,
  withAttachments = false,
  fileGrants?: ClaudeFileGrants,
) {
  const adapter = createFakeCodexAdapter(
    withAttachments ? { attachments: { images: true, text: true } } : undefined,
  );
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-chat-host-'));
  const repo = join(dir, 'repo');
  await mkdir(join(repo, '.git'), { recursive: true });
  const storage = new FileStorage(dir);
  const accounts = new AccountStore(storage);
  const agents = new AgentStore(storage, accounts);
  const grants = new Map<string, string>();
  const sessions = new SessionStore(
    storage,
    new RepositoryGrants({
      get: async (k) => grants.get(k),
      store: async (k, v) => {
        grants.set(k, v);
      },
      delete: async (k) => {
        grants.delete(k);
      },
    }),
  );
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
  const openDialogPicks: { fsPath: string; scheme?: string }[][] = [];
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
      fs: { readFile: async (uri: { fsPath: string }) => readFile(uri.fsPath) },
    },
    window: {
      showTextDocument: async (document: unknown, options: unknown) => {
        opened.push({ document, options });
      },
      showQuickPick: async (items: unknown[]) => {
        menus.push(items);
        const pick = picks.shift();
        if (pick?.all) return items;
        if (typeof pick?.prefix === 'string')
          return items.find((item) =>
            (item as { label: string }).label.startsWith(String(pick.prefix)),
          );
        if (typeof pick?.row === 'number') return items[pick.row];
        return pick ?? { mode: 'conversation' };
      },
      showOpenDialog: async () => openDialogPicks.shift() ?? undefined,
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
      assert.ok((session?.history.length ?? 0) >= 1);
      assert.equal(session?.workspacePath, repo);
      assert.ok((states.at(-1)?.history.length ?? 0) >= 1);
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
    approveDelegation,
    {
      questions: (id, agent) => (questions, signal, blocking) =>
        provider.answerQuestions(id, agent, questions, signal, blocking),
      prepare: async () => {
        await provider.refresh();
        const cwd = await provider.prepareWorkspace('default');
        await registry.ensureConnected('account');
        return { cwd };
      },
    },
    isProviderAvailable,
  );
  const attachmentStorage = withAttachments
    ? new AttachmentStorage(join(dir, 'attachments'))
    : undefined;
  provider = new ChatViewProvider(
    { fsPath: process.cwd() } as never,
    accounts,
    agents,
    sessions,
    orchestration,
    registry,
    {
      isConnected: () => false,
      quotaFor: () => ({ status: 'unavailable' }),
    } as unknown as CopilotAdapterRegistry,
    claudeAdapters as never,
    {
      get: (_key: string, fallback: unknown) => fallback,
      update: async () => {},
    } as never,
    undefined,
    undefined,
    undefined,
    claudeAvailable,
    undefined,
    attachmentStorage,
    fileGrants,
    {
      get: async (k) => grants.get(k),
      store: async (k, v) => {
        grants.set(k, v);
      },
      delete: async (k) => {
        grants.delete(k);
      },
    },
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
      asWebviewUri: (uri: { fsPath: string }) => ({ toString: () => uri.fsPath }),
    },
  };
  return {
    dir,
    repo,
    accounts,
    sessions,
    agents,
    provider,
    orchestration,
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
    openDialogPicks,
    menus,
    warnings,
    attachmentStorage,
    setWarningChoice: (choice: string) => {
      warningChoice = choice;
    },
  };
}

test('Claude chat, approvals and provider lookup fail closed without calling a working Codex adapter', async () => {
  const t = await setup(false);
  try {
    await t.accounts.create({
      id: 'claude',
      provider: 'claude',
      label: 'Offline',
      credentialHandle: {},
    });
    await t.agents.create({ id: 'c', alias: 'claude', provider: 'claude', accountId: 'claude' });
    await t.provider.refresh();
    assert.match(t.states.at(-1)?.warning ?? '', new RegExp(CLAUDE_UNAVAILABLE_REASON));
    await assert.rejects(
      t.host.submitPrompt('claude', 'must not run'),
      new RegExp(CLAUDE_UNAVAILABLE_REASON),
    );
    assert.equal(t.adapter.calls.length, 0);
    assert.equal(
      await t.provider.requestApproval('claude', {
        method: 'item/commandExecution/requestApproval',
        params: {},
      }),
      false,
    );
    const lookup = t.provider as unknown as { registryFor(provider: string): unknown };
    assert.throws(() => lookup.registryFor('unknown'), /Unsupported provider/);
  } finally {
    await rm(t.dir, { recursive: true, force: true });
  }
});

test('selecting a configured Claude agent automatically revalidates native authentication', async () => {
  const refreshed: string[] = [];
  const claudeAdapters = {
    isConnected: () => false,
    refreshAccount: async (accountId: string) => {
      refreshed.push(accountId);
      return { authentication: 'authenticated' } as never;
    },
  };
  const t = await setup(true, undefined, undefined, claudeAdapters, () => true);
  try {
    await t.accounts.create({
      id: 'claude',
      provider: 'claude',
      label: 'Offline',
      credentialHandle: {},
    });
    await t.agents.create({ id: 'c', alias: 'claude', provider: 'claude', accountId: 'claude' });
    await t.host.handleMessage({ type: 'composerAgentSelected', agentAlias: 'claude' });
    assert.deepEqual(refreshed, ['claude']);
    // Selecting the pre-existing Codex agent must not trigger a Claude-specific check.
    await t.host.handleMessage({ type: 'composerAgentSelected', agentAlias: 'coder' });
    assert.deepEqual(refreshed, ['claude']);
  } finally {
    await rm(t.dir, { recursive: true, force: true });
  }
});

test('a new chat previews the actual workspace before Send and respects general conversation', async () => {
  const { dir, repo, api, host, provider, states, sessions } = await setup();
  try {
    await provider.newChat();
    const id = states.at(-1)!.sessionId;
    assert.ok(id);
    assert.equal(states.at(-1)?.workspaceLabel, 'Repo');
    assert.equal(states.at(-1)?.workspaceFree, false);
    assert.equal((await sessions.get(id))?.workspacePath, undefined);

    api.workspace.workspaceFolders = [{ uri: { fsPath: join(repo, 'src') }, name: 'Source' }];
    await provider.refresh();
    assert.equal(states.at(-1)?.workspaceLabel, repo);
    api.workspace.workspaceFolders.push({ uri: { fsPath: dir }, name: 'Other' });
    await provider.refresh();
    assert.match(states.at(-1)?.workspaceLabel ?? '', /Choose a workspace/);

    await host.selectWorkspace();
    assert.equal(states.at(-1)?.workspaceFree, true);
    assert.match(states.at(-1)?.workspaceLabel ?? '', /No workspace/);
    assert.equal(await provider.prepareWorkspace(id), undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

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
    assert.ok((states.at(-1)?.history.length ?? 0) >= 1);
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
      ['Settings', 'Configure Agent', 'Delegate Task', 'Add account', 'Disconnect Account'],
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
    const resumed = states.find((state) =>
      state.tasks?.some((task) => task.partialResult === 'Before after'),
    );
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
    const reviewerApproval = () =>
      states.at(-1)?.pendingApprovals.find((a) => a.agentAlias === 'reviewer');
    for (let i = 0; i < 500 && !reviewerApproval(); i++)
      await new Promise((resolve) => setTimeout(resolve, 10));
    const approval = reviewerApproval();
    assert.ok(approval, 'the reviewer approval did not appear');
    assert.match(approval.summary, /Cross-account delegation/);
    assert.match(approval.summary, /Account/);
    assert.match(approval.summary, /Secondary Account/);
    assert.match(approval.summary, /Share this diff/);
    await host.handleMessage({
      type: 'resolveApproval',
      requestId: approval.requestId,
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
    assert.equal((await sessions.getTask('default', failed!.id))?.status, 'queued');
    await host.handleMessage({
      type: 'queueAction',
      sessionId: 'default',
      agentId: 'coder',
      action: 'resume',
    });
    // Persistence precedes the final UI snapshot; wait for both.
    for (
      let i = 0;
      i < 100 &&
      ((await sessions.getTask('default', failed!.id))?.status !== 'failed' ||
        !states.at(-1)?.error ||
        states.at(-1)?.busy);
      i++
    )
      await new Promise((resolve) => setTimeout(resolve, 5));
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
  const { dir, host, provider, sessions, states } = await setup(false, undefined, async () => true);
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
    async () => true,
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
      {} as unknown as CopilotAdapterRegistry,
      new ClaudeAdapterRegistry(),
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

test('switching conversations does not redirect an active queued dispatch', async () => {
  const { dir, host, provider, adapter, sessions } = await setup(false);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  adapter.streamResponse = async function* () {
    await gate;
    yield { type: 'done' };
  };
  const running = host.submitPrompt('coder', 'Stay in the original conversation');
  try {
    for (let i = 0; i < 100 && !(await sessions.get('default'))?.providerThreadRefs.coder; i++)
      await new Promise((resolve) => setTimeout(resolve, 5));
    await provider.newChat();
    release();
    await running;
    assert.equal((await sessions.get('default'))?.tasks?.[0].status, 'completed');
    const other = (await sessions.list()).find((s) => s.id !== 'default');
    assert.equal(other?.history.length, 0);
  } finally {
    release();
    await running;
    await rm(dir, { recursive: true, force: true });
  }
});

test('queue edit accepts inline multiline text and rejects edits after atomic claim', async () => {
  const { dir, host, sessions } = await setup(false);
  try {
    await sessions.create('default');
    await sessions.enqueue('default', {
      id: 'inline',
      agentId: 'coder',
      description: 'Original',
      status: 'queued',
      startedAt: '2026-12-15',
      partialResult: '',
    });
    await host.handleMessage({
      type: 'queueAction',
      sessionId: 'default',
      agentId: 'coder',
      action: 'edit',
      ids: ['inline'],
      text: 'First line\nSecond line',
    });
    assert.equal(
      (await sessions.getTask('default', 'inline'))?.description,
      'First line\nSecond line',
    );
    await sessions.claimNextQueuedTask('default', 'coder');
    await assert.rejects(
      () =>
        host.handleMessage({
          type: 'queueAction',
          sessionId: 'default',
          agentId: 'coder',
          action: 'edit',
          ids: ['inline'],
          text: 'Late edit',
        }),
      /editable/,
    );
    assert.equal(
      (await sessions.getTask('default', 'inline'))?.description,
      'First line\nSecond line',
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('idle agents execute concurrently; same-agent follow-ups queue and Stop is isolated', async () => {
  const { dir, host, adapter, agents, sessions, states } = await setup(false);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  adapter.streamResponse = async function* (thread) {
    yield { type: 'delta', text: `response:${thread}` };
    await gate;
    yield { type: 'done' };
  };
  const wait = async (check: () => Promise<boolean>) => {
    for (let i = 0; i < 200; i++) {
      if (await check()) return;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.fail('Timed out waiting for concurrent execution');
  };
  let first: Promise<void> | undefined;
  let second: Promise<void> | undefined;
  try {
    await agents.create({ id: 'rev', alias: 'rev', provider: 'codex', accountId: 'account' });
    first = host.submitPrompt('coder', 'first');
    await wait(async () => adapter.calls.length === 1);
    await host.handleMessage({
      type: 'submitPrompt',
      agentAlias: 'coder',
      text: 'follow-up',
      requestId: 'queued',
    });
    await host.handleMessage({ type: 'composerAgentSelected', agentAlias: 'rev' });
    assert.equal(states.at(-1)?.busy, false);
    second = host.submitPrompt('rev', 'independent');
    await wait(async () => adapter.calls.length === 2);
    await wait(
      async () =>
        (await sessions.get('default'))?.tasks?.filter((t) =>
          t.partialResult.startsWith('response:'),
        ).length === 2,
    );
    let tasks = (await sessions.get('default'))!.tasks!;
    assert.equal(tasks.filter((t) => t.status === 'running').length, 2);
    assert.equal(tasks.find((t) => t.description === 'follow-up')?.status, 'queued');
    assert.notEqual(
      tasks.find((t) => t.agentId === 'coder')?.threadRef,
      tasks.find((t) => t.agentId === 'rev')?.threadRef,
    );
    await host.handleMessage({ type: 'cancel', agentAlias: 'coder' });
    await wait(
      async () =>
        (await sessions.get('default'))?.tasks?.find((t) => t.description === 'first')?.status ===
        'cancelled',
    );
    tasks = (await sessions.get('default'))!.tasks!;
    assert.equal(tasks.find((t) => t.agentId === 'rev')?.status, 'running');
    assert.equal(states.at(-1)?.busy, true);
    release();
    await Promise.all([first, second]);
    tasks = (await sessions.get('default'))!.tasks!;
    assert.equal(tasks.find((t) => t.agentId === 'rev')?.status, 'completed');
    assert.equal(tasks.find((t) => t.description === 'follow-up')?.status, 'queued');
    assert.equal((await sessions.get('default'))?.queuePaused?.coder, true);
    for (const task of tasks.filter((t) => t.threadRef))
      assert.equal(task.partialResult, `response:${task.threadRef}`);
  } finally {
    release();
    await Promise.allSettled([first, second]);
    await rm(dir, { recursive: true, force: true });
  }
});

test('agent selection refreshes native steering identity and rejection retains the draft/history', async () => {
  const { dir, host, adapter, agents, states, sessions } = await setup(false);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  adapter.capabilities.steer = true;
  adapter.activeTurnId = (thread) => `turn:${thread}`;
  adapter.streamResponse = async function* () {
    yield { type: 'delta', text: 'working' };
    await gate;
    yield { type: 'done' };
  };
  const calls: string[] = [];
  adapter.steer = async (thread, text, turn) => {
    calls.push(`${thread}:${turn}:${text}`);
    throw new Error('Provider rejected steering: turn no longer accepts input');
  };
  let running: Promise<void> | undefined;
  try {
    await agents.create({ id: 'rev', alias: 'rev', provider: 'codex', accountId: 'account' });
    running = host.submitPrompt('coder', 'work');
    for (let i = 0; i < 200 && !states.at(-1)?.activeTurnId; i++)
      await new Promise((resolve) => setTimeout(resolve, 5));
    const active = states.at(-1)!;
    assert.ok(active.activeTurnId);
    await host.handleMessage({ type: 'composerAgentSelected', agentAlias: 'rev' });
    assert.equal(states.at(-1)?.activeTurnId, undefined);
    assert.equal(states.at(-1)?.busy, false);
    await host.handleMessage({ type: 'composerAgentSelected', agentAlias: 'coder' });
    assert.equal(states.at(-1)?.activeTurnId, active.activeTurnId);
    await assert.rejects(
      () =>
        host.handleMessage({
          type: 'submitPrompt',
          mode: 'steer',
          agentAlias: 'coder',
          agentId: 'coder',
          sessionId: 'default',
          taskId: active.activeTaskId,
          turnId: active.activeTurnId,
          text: 'correction',
        }),
      /Provider rejected steering/,
    );
    assert.equal(calls.length, 1);
    assert.equal(
      (await sessions.get('default'))?.history.some((entry) => entry.content === 'correction'),
      false,
    );
    assert.equal(adapter.calls.length, 1);
  } finally {
    release();
    await running;
    await rm(dir, { recursive: true, force: true });
  }
});

test('Run now executes a selected paused prompt once, keeps its identity and leaves other work paused', async () => {
  const { dir, host, adapter, sessions, states } = await setup(false);
  try {
    await sessions.create('default');
    await sessions.setQueuePaused('default', 'coder', true);
    await host.handleMessage({
      type: 'submitPrompt',
      agentAlias: 'coder',
      text: 'first',
      requestId: 'first',
    });
    await host.handleMessage({
      type: 'submitPrompt',
      agentAlias: 'coder',
      text: 'second',
      requestId: 'second',
    });
    assert.equal(adapter.calls.length, 0);
    assert.match(states.at(-1)?.warning ?? '', /paused.*Run now/);
    const tasks = (await sessions.get('default'))!.tasks!;
    const selected = tasks.find((t) => t.description === 'second')!;
    await assert.rejects(
      () =>
        host.handleMessage({
          type: 'queueAction',
          action: 'run',
          sessionId: 'default',
          agentId: 'coder',
          ids: [''],
        }),
      /Select one queued prompt/,
    );
    assert.equal(adapter.calls.length, 0);
    await host.handleMessage({
      type: 'queueAction',
      action: 'run',
      sessionId: 'default',
      agentId: 'coder',
      ids: [selected.id],
    });
    assert.equal(adapter.calls.length, 1);
    assert.equal(adapter.calls[0].prompt, 'second');
    assert.equal((await sessions.getTask('default', selected.id))?.status, 'completed');
    assert.equal((await sessions.getTask('default', selected.id))?.queueOrder, selected.queueOrder);
    assert.equal((await sessions.get('default'))?.queuePaused?.coder, true);
    assert.equal((await sessions.getTask('default', tasks[0].id))?.status, 'queued');
    await host.handleMessage({
      type: 'queueAction',
      action: 'run',
      sessionId: 'default',
      agentId: 'coder',
      ids: [selected.id],
    });
    assert.equal(adapter.calls.length, 1);
    assert.match(states.at(-1)?.error ?? '', /no longer available/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('idle submission executes after completed queued history is recovered, even with a disconnected provider hint', async () => {
  const { dir, host, adapter, sessions, registry } = await setup(false);
  try {
    await host.submitPrompt('coder', 'before restart');
    assert.equal(registry.isConnected('account'), false);
    await new SessionStore(new FileStorage(dir)).recoverInterruptedTasks();
    assert.notEqual((await sessions.get('default'))?.queuePaused?.coder, true);
    await host.submitPrompt('coder', 'after restart');
    assert.equal(adapter.calls.length, 2);
    assert.equal(adapter.calls[1].prompt, 'after restart');
    assert.equal(
      (await sessions.get('default'))?.tasks?.filter((task) => task.status === 'queued').length,
      0,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('explicit Steer while idle is rejected without creating a queue task or provider turn', async () => {
  const { dir, host, adapter, sessions } = await setup(false);
  try {
    await assert.rejects(
      () =>
        host.handleMessage({
          type: 'submitPrompt',
          mode: 'steer',
          agentAlias: 'coder',
          agentId: 'coder',
          sessionId: 'default',
          text: 'Also analyze security',
        }),
      /native turn is not ready/,
    );
    assert.equal(adapter.calls.length, 0);
    assert.equal((await sessions.get('default'))?.tasks?.length ?? 0, 0);
    assert.equal((await sessions.get('default'))?.history.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('configuration actions cannot change model, reasoning or permissions of a running turn', async () => {
  const { dir, host, adapter, agents, sessions, states, menus } = await setup(false);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  adapter.streamResponse = async function* () {
    yield { type: 'delta', text: 'working' };
    await gate;
    yield { type: 'done' };
  };
  let running: Promise<void> | undefined;
  try {
    const original = await agents.get('coder');
    running = host.submitPrompt('coder', 'analyze');
    for (let i = 0; i < 200 && !states.at(-1)?.activeTaskId; i++)
      await new Promise((resolve) => setTimeout(resolve, 5));
    const task = states.at(-1)?.activeTaskId;
    assert.ok(task);
    const menuCount = menus.length;
    for (const control of ['model', 'reasoning'] as const)
      await host.handleMessage({ type: 'configureModel', agentAlias: 'coder', control });
    await host.handleMessage({
      type: 'configurePermissions',
      sessionId: 'default',
      agentAlias: 'coder',
    });
    assert.equal(menus.length, menuCount);
    assert.deepEqual(await agents.get('coder'), original);
    assert.equal((await sessions.get('default'))?.agentPermissions?.coder, undefined);
    assert.equal((await sessions.getTask('default', task!))?.status, 'running');
  } finally {
    release();
    await running;
    await rm(dir, { recursive: true, force: true });
  }
});

test('composer model pickers use the selected provider catalog and retain reasoning on same-model selection', async () => {
  const { dir, host, agents, registry, picks, menus } = await setup(false);
  try {
    registry.ensureConnected = async () =>
      ({
        capabilities: { listModels: true },
        listModels: async () => [
          {
            id: 'catalog-model',
            displayName: 'Catalog model',
            isDefault: true,
            reasoningEfforts: [{ effort: 'supported', description: 'Provider level' }],
          },
        ],
      }) as never;
    picks.push({ effort: 'supported' });
    await host.handleMessage({ type: 'configureModel', agentAlias: 'coder', control: 'reasoning' });
    assert.equal((await agents.get('coder'))?.model, undefined);
    assert.equal((await agents.get('coder'))?.reasoningEffort, 'supported');
    assert.ok(JSON.stringify(menus.at(-1)).includes('supported'));
    picks.push({ model: 'catalog-model' });
    await host.handleMessage({ type: 'configureModel', agentAlias: 'coder', control: 'model' });
    picks.push({ effort: 'supported' });
    await host.handleMessage({ type: 'configureModel', agentAlias: 'coder', control: 'reasoning' });
    picks.push({ model: 'catalog-model' });
    await host.handleMessage({ type: 'configureModel', agentAlias: 'coder', control: 'model' });
    assert.equal((await agents.get('coder'))?.reasoningEffort, 'supported');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

async function seedPlan(sessions: SessionStore, sessionId: string, id = 'plan-1') {
  const plan = {
    id,
    objective: 'Ship it',
    proposedByAgentId: 'coder',
    proposedByAlias: 'coder',
    status: 'pending' as const,
    tasks: [{ id: 't1', description: 'Implement', acceptanceCriteria: 'Tests pass' }],
    createdAt: new Date().toISOString(),
    revision: 1,
  };
  await sessions.proposePlan(sessionId, plan);
  return plan;
}

test('plans propose/preview/edit/approve/reject flow through Orchestration and are reflected in posted state', async () => {
  const { dir, host, sessions, states } = await setup();
  try {
    await sessions.create('default');
    const plan = await seedPlan(sessions, 'default');

    await host.handleMessage({
      type: 'previewPlan',
      sessionId: 'default',
      planId: plan.id,
      token: 1,
    });
    const previewState = states.at(-1);
    assert.equal(previewState?.planPreviewToken, 1);
    assert.ok(previewState?.planPreview && !('error' in previewState.planPreview));

    await host.handleMessage({
      type: 'editPlan',
      sessionId: 'default',
      planId: plan.id,
      revision: plan.revision,
      objective: 'Ship it, revised',
      tasks: [{ id: 't1', description: 'Implement well', acceptanceCriteria: 'Tests pass' }],
    });
    const edited = states.at(-1)?.plans?.find((p) => p.id === plan.id);
    assert.equal(edited?.objective, 'Ship it, revised');
    assert.equal(edited?.revision, 2);

    await assert.rejects(
      host.handleMessage({
        type: 'decidePlan',
        sessionId: 'default',
        planId: plan.id,
        revision: 1,
        decision: 'approved',
      }),
      /changed since you loaded it/,
    );

    await host.handleMessage({
      type: 'decidePlan',
      sessionId: 'default',
      planId: plan.id,
      revision: 2,
      decision: 'approved',
    });
    const approved = states.at(-1)?.plans?.find((p) => p.id === plan.id);
    assert.equal(approved?.status, 'approved');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('plan messages for a conversation other than the active one are refused without mutating state', async () => {
  const { dir, host, sessions, states } = await setup();
  try {
    await sessions.create('default');
    await sessions.create('other');
    const plan = await seedPlan(sessions, 'other');

    await host.handleMessage({
      type: 'previewPlan',
      sessionId: 'other',
      planId: plan.id,
      token: 7,
    });
    assert.equal(states.at(-1)?.planPreviewToken, 7);
    assert.ok(states.at(-1)?.planPreview && 'error' in states.at(-1)!.planPreview!);

    await host.handleMessage({
      type: 'decidePlan',
      sessionId: 'other',
      planId: plan.id,
      revision: plan.revision,
      decision: 'approved',
    });
    assert.match(states.at(-1)?.error ?? '', /active conversation changed/);
    assert.equal((await sessions.getPlan('other', plan.id))?.status, 'pending');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('dismissPlan toggles visibility for a decided plan and is refused for the wrong conversation', async () => {
  const { dir, host, sessions, states } = await setup();
  try {
    await sessions.create('default');
    const plan = await seedPlan(sessions, 'default');
    await host.handleMessage({
      type: 'decidePlan',
      sessionId: 'default',
      planId: plan.id,
      revision: plan.revision,
      decision: 'approved',
    });

    await host.handleMessage({
      type: 'dismissPlan',
      sessionId: 'default',
      planId: plan.id,
      dismissed: true,
    });
    assert.equal(states.at(-1)?.plans?.find((p) => p.id === plan.id)?.dismissed, true);

    await host.handleMessage({
      type: 'dismissPlan',
      sessionId: 'default',
      planId: plan.id,
      dismissed: false,
    });
    assert.equal(states.at(-1)?.plans?.find((p) => p.id === plan.id)?.dismissed, false);

    await sessions.create('other');
    const otherPlan = await seedPlan(sessions, 'other', 'plan-2');
    await host.handleMessage({
      type: 'decidePlan',
      sessionId: 'other',
      planId: otherPlan.id,
      revision: otherPlan.revision,
      decision: 'rejected',
    });
    await host.handleMessage({
      type: 'dismissPlan',
      sessionId: 'other',
      planId: otherPlan.id,
      dismissed: true,
    });
    assert.match(states.at(-1)?.error ?? '', /active conversation changed/);
    assert.equal((await sessions.getPlan('other', otherPlan.id))?.dismissed, undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('cancelPlan requires native confirmation, cancels only an approved plan, and refuses the wrong conversation', async () => {
  const { dir, host, sessions, states, warnings, setWarningChoice } = await setup();
  try {
    await sessions.create('default');
    const plan = await seedPlan(sessions, 'default');
    await host.handleMessage({
      type: 'decidePlan',
      sessionId: 'default',
      planId: plan.id,
      revision: plan.revision,
      decision: 'approved',
    });
    const approved = states.at(-1)!.plans!.find((p) => p.id === plan.id)!;

    // Declining the native confirmation leaves the plan approved.
    setWarningChoice('Cancel');
    await host.handleMessage({
      type: 'cancelPlan',
      sessionId: 'default',
      planId: plan.id,
      revision: approved.revision,
    });
    assert.ok(warnings.at(-1)?.message.includes('Cancel this approved collaboration plan'));
    assert.equal((await sessions.getPlan('default', plan.id))?.status, 'approved');

    // Confirming cancels it.
    setWarningChoice('Cancel plan');
    await host.handleMessage({
      type: 'cancelPlan',
      sessionId: 'default',
      planId: plan.id,
      revision: approved.revision,
    });
    const cancelled = states.at(-1)?.plans?.find((p) => p.id === plan.id);
    assert.equal(cancelled?.status, 'cancelled');

    // A cancelled plan cannot be cancelled again.
    await assert.rejects(
      host.handleMessage({
        type: 'cancelPlan',
        sessionId: 'default',
        planId: plan.id,
        revision: cancelled!.revision,
      }),
      /Only an approved plan can be cancelled/,
    );

    // Wrong conversation is refused without ever showing the native confirmation.
    // 'other' is not the active conversation, so approve it directly through the
    // store (mirroring seedPlan's own bypass) rather than through the host, which
    // would itself refuse a decidePlan for a non-active session.
    await sessions.create('other');
    const otherPlan = await seedPlan(sessions, 'other', 'plan-2');
    await sessions.decidePlan('other', otherPlan.id, otherPlan.revision, 'approved');
    const warningCountBefore = warnings.length;
    await host.handleMessage({
      type: 'cancelPlan',
      sessionId: 'other',
      planId: otherPlan.id,
      revision: 2,
    });
    assert.equal(warnings.length, warningCountBefore);
    assert.match(states.at(-1)?.error ?? '', /active conversation changed/);
    assert.equal((await sessions.getPlan('other', otherPlan.id))?.status, 'approved');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

async function seedExecutablePlan(sessions: SessionStore, sessionId: string, id = 'plan-1') {
  const plan = {
    id,
    objective: 'Ship it',
    proposedByAgentId: 'coder',
    proposedByAlias: 'coder',
    status: 'pending' as const,
    tasks: [
      {
        id: 't1',
        description: 'Implement',
        acceptanceCriteria: 'Tests pass',
        suggestedAssigneeAgentId: 'coder',
        suggestedAssigneeAlias: 'coder',
      },
    ],
    createdAt: new Date().toISOString(),
    revision: 1,
  };
  await sessions.proposePlan(sessionId, plan);
  await sessions.decidePlan(sessionId, id, 1, 'approved');
  return plan;
}

test('startPlanExecution runs a coordinator-self task to completion and streams progress into state', async () => {
  const { dir, host, sessions, states } = await setup(false);
  try {
    await sessions.create('default');
    const plan = await seedExecutablePlan(sessions, 'default');

    await host.handleMessage({ type: 'startPlanExecution', sessionId: 'default', planId: plan.id });

    const finished = states.at(-1)?.plans?.find((p) => p.id === plan.id);
    assert.equal(finished?.execution?.status, 'completed');
    assert.equal(finished?.execution?.taskRuns['t1'].status, 'completed');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('pausePlanExecution and cancelPlanExecution are refused for a conversation other than the active one', async () => {
  const { dir, host, sessions, states, warnings } = await setup(false);
  try {
    await sessions.create('default');
    await sessions.create('other');
    const plan = await seedExecutablePlan(sessions, 'other');
    await sessions.startPlanExecution('other', plan.id);

    const warningCountBefore = warnings.length;
    await host.handleMessage({
      type: 'pausePlanExecution',
      sessionId: 'other',
      planId: plan.id,
    });
    assert.match(states.at(-1)?.error ?? '', /active conversation changed/);
    await host.handleMessage({
      type: 'cancelPlanExecution',
      sessionId: 'other',
      planId: plan.id,
    });
    assert.match(states.at(-1)?.error ?? '', /active conversation changed/);
    assert.equal(warnings.length, warningCountBefore);
    assert.equal((await sessions.getPlan('other', plan.id))?.execution?.status, 'running');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('resuming with an interrupted task requires native confirmation before retrying it', async () => {
  const { dir, host, sessions, states, setWarningChoice } = await setup(false);
  try {
    await sessions.create('default');
    const plan = await seedExecutablePlan(sessions, 'default');
    await sessions.startPlanExecution('default', plan.id);
    await sessions.recordPlanTaskDispatch('default', plan.id, 't1', 'session-task-1');
    await sessions.markPlanTaskRunning('default', plan.id, 't1');
    await sessions.recoverInterruptedTasks();
    const paused = await sessions.getPlan('default', plan.id);
    assert.equal(paused?.execution?.status, 'paused');
    assert.equal(paused?.execution?.taskRuns['t1'].status, 'interrupted');

    setWarningChoice('Cancel');
    await host.handleMessage({
      type: 'startPlanExecution',
      sessionId: 'default',
      planId: plan.id,
      retryInterruptedTaskId: 't1',
    });
    assert.equal((await sessions.getPlan('default', plan.id))?.execution?.status, 'paused');

    setWarningChoice('Retry and resume');
    await host.handleMessage({
      type: 'startPlanExecution',
      sessionId: 'default',
      planId: plan.id,
      retryInterruptedTaskId: 't1',
    });
    const finished = states.at(-1)?.plans?.find((p) => p.id === plan.id);
    assert.equal(finished?.execution?.status, 'completed');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Gemini steering is rejected before connecting or mutating queued prompts', async () => {
  const t = await setup(false);
  try {
    await t.accounts.create({
      id: 'google',
      label: 'Google',
      provider: 'antigravity',
      credentialHandle: { kind: 'native' },
    });
    await t.agents.create({
      id: 'gem',
      alias: 'gem',
      accountId: 'google',
      provider: 'antigravity',
    });
    await assert.rejects(
      t.host.handleMessage({
        type: 'submitPrompt',
        mode: 'steer',
        agentAlias: 'gem',
        agentId: 'gem',
        text: 'Keep my draft',
      }),
      /steering is not verified.*Queue a follow-up/,
    );
    await assert.rejects(
      t.host.handleMessage({
        type: 'queueAction',
        action: 'steer',
        sessionId: 'default',
        agentId: 'gem',
        ids: ['queued'],
        taskId: 'active',
        turnId: 'native',
      }),
      /steering is not verified.*Queue a follow-up/,
    );
    assert.equal(t.adapter.calls.length, 0);
    assert.equal((await t.sessions.get('default'))?.tasks?.length ?? 0, 0);
    assert.equal((await t.sessions.get('default'))?.history.length, 0);
  } finally {
    await rm(t.dir, { recursive: true, force: true });
  }
});

async function setupCopilotPermissions() {
  const fixture = await setup(false);
  await fixture.accounts.create({
    id: 'cop-account',
    label: 'Copilot',
    provider: 'copilot',
    credentialHandle: {},
  });
  await fixture.agents.create({
    id: 'cop',
    alias: 'cop',
    accountId: 'cop-account',
    provider: 'copilot',
  });
  await fixture.sessions.create('default');
  await fixture.sessions.setWorkspacePath('default', fixture.repo);
  await fixture.sessions.setThreadRef('default', 'cop', 'cop-thread');
  return fixture;
}

for (const selection of ['approve', 'approve-session', 'deny', 'disconnect', 'cancel']) {
  test(`Copilot permission UI shows the command and resolves on ${selection}`, async () => {
    const { copilotShellRequest } = await import('../../fixtures/copilotPermission.ts');
    const { dir, provider, host } = await setupCopilotPermissions();
    try {
      const posted = new Promise<PendingApproval>((resolve) => {
        host.view = {
          webview: {
            postMessage: (message: HostMessage) => {
              if (message.type === 'state' && message.state.pendingApprovals[0])
                resolve(message.state.pendingApprovals[0]);
            },
          },
        };
      });
      const pending = provider.requestCopilotApproval('cop-account', {
        kind: 'shell',
        request: { ...copilotShellRequest, canOfferSessionApproval: true },
        threadId: 'cop-thread',
      });
      const approval = await posted;
      assert.equal(approval.command, copilotShellRequest.fullCommandText);
      assert.equal(approval.agentId, 'cop');
      assert.equal(approval.sessionId, 'default');
      assert.ok(approval.options?.some((option) => option.id === 'approve-session'));
      if (selection === 'disconnect') provider.rejectApprovalsForAccount('cop-account');
      else if (selection === 'cancel') provider.rejectApprovalsForTask('default', 'cop');
      else
        await host.handleMessage({
          type: 'resolveApproval',
          requestId: approval.requestId,
          decision: selection,
        });
      assert.equal(
        await pending,
        ['approve', 'approve-session'].includes(selection) ? selection : 'deny',
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}

test('Copilot permission requests reject unknown, ambiguous and untrusted callers', async () => {
  const { copilotShellRequest } = await import('../../fixtures/copilotPermission.ts');
  const { dir, provider, sessions, api } = await setupCopilotPermissions();
  const request = { kind: 'shell', request: copilotShellRequest, threadId: 'cop-thread' };
  try {
    assert.equal(await provider.requestCopilotApproval('account', request), 'deny');
    assert.equal(
      await provider.requestCopilotApproval('cop-account', { ...request, threadId: 'unknown' }),
      'deny',
    );
    api.workspace.isTrusted = false;
    assert.equal(await provider.requestCopilotApproval('cop-account', request), 'deny');
    api.workspace.isTrusted = true;
    await sessions.create('duplicate');
    await sessions.setThreadRef('duplicate', 'cop', 'cop-thread');
    assert.equal(await provider.requestCopilotApproval('cop-account', request), 'deny');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Copilot selector confirms allow-all, changes only this conversation and restores defaults', async () => {
  const { dir, host, sessions, agents, picks, menus, warnings, setWarningChoice } =
    await setupCopilotPermissions();
  try {
    picks.push({ action: 'mode' }, { value: 'dangerFullAccess' });
    await host.handleMessage({
      type: 'configurePermissions',
      sessionId: 'default',
      agentAlias: 'cop',
    });
    assert.equal((await sessions.get('default'))?.agentPermissions?.cop, undefined);
    assert.match(warnings[0].detail ?? '', /automatically approve/);
    assert.ok(!menus[0].some((item) => (item as { action?: string }).action === 'policy'));
    setWarningChoice('Allow full access');
    picks.push({ action: 'mode' }, { value: 'dangerFullAccess' });
    await host.handleMessage({
      type: 'configurePermissions',
      sessionId: 'default',
      agentAlias: 'cop',
    });
    assert.equal(
      (await sessions.get('default'))?.agentPermissions?.cop.permissionMode,
      'dangerFullAccess',
    );
    assert.equal((await agents.get('cop'))?.permissionMode, undefined);
    picks.push({ action: 'reset' });
    await host.handleMessage({
      type: 'configurePermissions',
      sessionId: 'default',
      agentAlias: 'cop',
    });
    assert.equal((await sessions.get('default'))?.agentPermissions?.cop, undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Copilot native picker offers supported session scope when the chat view is unavailable', async () => {
  const { copilotShellRequest } = await import('../../fixtures/copilotPermission.ts');
  const { dir, provider, host, picks, menus } = await setupCopilotPermissions();
  try {
    host.view = undefined;
    picks.push({ id: 'approve-session' });
    const decision = await provider.requestCopilotApproval('cop-account', {
      kind: 'shell',
      request: { ...copilotShellRequest, canOfferSessionApproval: true },
      threadId: 'cop-thread',
    });
    assert.equal(decision, 'approve-session');
    assert.ok(menus[0].some((option) => (option as { id: string }).id === 'approve-session'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('addAttachment stores a valid file as a draft attachment and posts an ack', async () => {
  const { dir, sessions, host, clipboardReplies, attachmentStorage } = await setup(
    true,
    undefined,
    undefined,
    undefined,
    undefined,
    true,
  );
  try {
    await host.handleMessage({
      type: 'addAttachment',
      requestId: 'req-1',
      sessionId: 'default',
      agentId: 'coder',
      name: 'notes.txt',
      mimeType: 'text/plain',
      sizeBytes: 5,
      dataBase64: Buffer.from('hello').toString('base64'),
    });
    const added = clipboardReplies.find((m) => m.type === 'attachmentAdded');
    assert.ok(added && added.type === 'attachmentAdded');
    assert.equal(added.attachment.status, 'ready');
    assert.equal(added.attachment.kind, 'text');
    const drafts = (await sessions.get('default'))?.draftAttachments?.coder;
    assert.equal(drafts?.length, 1);
    assert.deepEqual(
      await attachmentStorage!.read('default', added.attachment.id),
      Buffer.from('hello'),
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('addAttachment is rejected in an untrusted workspace, never silently', async () => {
  const { dir, api, sessions, host, clipboardReplies } = await setup(
    true,
    undefined,
    undefined,
    undefined,
    undefined,
    true,
  );
  try {
    (api.workspace as { isTrusted: boolean }).isTrusted = false;
    await host.handleMessage({
      type: 'addAttachment',
      requestId: 'req-1',
      sessionId: 'default',
      agentId: 'coder',
      name: 'notes.txt',
      mimeType: 'text/plain',
      sizeBytes: 5,
      dataBase64: Buffer.from('hello').toString('base64'),
    });
    const rejected = clipboardReplies.find((m) => m.type === 'attachmentRejected');
    assert.ok(rejected && rejected.type === 'attachmentRejected');
    assert.match(rejected.reason, /Trust this workspace/);
    assert.equal((await sessions.get('default'))?.draftAttachments, undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('an oversized image is rejected with a specific limit-exceeded reason, never stored', async () => {
  const { dir, sessions, host, clipboardReplies } = await setup(
    true,
    undefined,
    undefined,
    undefined,
    undefined,
    true,
  );
  try {
    const oversized = Buffer.alloc(11 * 1024 * 1024, 1);
    await host.handleMessage({
      type: 'addAttachment',
      requestId: 'req-1',
      sessionId: 'default',
      agentId: 'coder',
      name: 'huge.png',
      mimeType: 'image/png',
      sizeBytes: oversized.length,
      dataBase64: oversized.toString('base64'),
    });
    const rejected = clipboardReplies.find((m) => m.type === 'attachmentRejected');
    assert.ok(rejected && rejected.type === 'attachmentRejected');
    assert.match(rejected.reason, /exceeds the 10\.0 MB limit/);
    assert.equal((await sessions.get('default'))?.draftAttachments, undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a PDF is stored as a draft attachment with kind pdf, detected by its magic bytes', async () => {
  const { dir, sessions, host, clipboardReplies, attachmentStorage } = await setup(
    true,
    undefined,
    undefined,
    undefined,
    undefined,
    true,
  );
  try {
    const pdf = Buffer.from('%PDF-1.4\n%%EOF');
    await host.handleMessage({
      type: 'addAttachment',
      requestId: 'req-1',
      sessionId: 'default',
      agentId: 'coder',
      name: 'doc.pdf',
      mimeType: 'application/pdf',
      sizeBytes: pdf.length,
      dataBase64: pdf.toString('base64'),
    });
    const added = clipboardReplies.find((m) => m.type === 'attachmentAdded');
    assert.ok(added && added.type === 'attachmentAdded');
    assert.equal(added.attachment.status, 'ready');
    assert.equal(added.attachment.kind, 'pdf');
    const drafts = (await sessions.get('default'))?.draftAttachments?.coder;
    assert.equal(drafts?.length, 1);
    assert.deepEqual(await attachmentStorage!.read('default', added.attachment.id), pdf);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('an oversized PDF is rejected against the PDF limit, not the text limit', async () => {
  const { dir, host, clipboardReplies } = await setup(
    true,
    undefined,
    undefined,
    undefined,
    undefined,
    true,
  );
  try {
    const oversized = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(11 * 1024 * 1024, 1)]);
    await host.handleMessage({
      type: 'addAttachment',
      requestId: 'req-1',
      sessionId: 'default',
      agentId: 'coder',
      name: 'huge.pdf',
      mimeType: 'application/pdf',
      sizeBytes: oversized.length,
      dataBase64: oversized.toString('base64'),
    });
    const rejected = clipboardReplies.find((m) => m.type === 'attachmentRejected');
    assert.ok(rejected && rejected.type === 'attachmentRejected');
    assert.match(rejected.reason, /exceeds the 10\.0 MB limit/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('an unrecognized binary file is rejected as unsupported rather than silently attached', async () => {
  const { dir, host, clipboardReplies } = await setup(
    true,
    undefined,
    undefined,
    undefined,
    undefined,
    true,
  );
  try {
    const binary = Buffer.from([0, 1, 2, 3, 0, 4, 5]);
    await host.handleMessage({
      type: 'addAttachment',
      requestId: 'req-1',
      sessionId: 'default',
      agentId: 'coder',
      name: 'weird.bin',
      mimeType: 'application/octet-stream',
      sizeBytes: binary.length,
      dataBase64: binary.toString('base64'),
    });
    const rejected = clipboardReplies.find((m) => m.type === 'attachmentRejected');
    assert.ok(rejected && rejected.type === 'attachmentRejected');
    assert.match(rejected.reason, /Unsupported file type/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('more than 10 attachments on one draft is rejected rather than silently capped', async () => {
  const { dir, host, clipboardReplies } = await setup(
    true,
    undefined,
    undefined,
    undefined,
    undefined,
    true,
  );
  try {
    for (let i = 0; i < 10; i++) {
      await host.handleMessage({
        type: 'addAttachment',
        requestId: `req-${i}`,
        sessionId: 'default',
        agentId: 'coder',
        name: `file-${i}.txt`,
        mimeType: 'text/plain',
        sizeBytes: 1,
        dataBase64: Buffer.from('x').toString('base64'),
      });
    }
    clipboardReplies.length = 0;
    await host.handleMessage({
      type: 'addAttachment',
      requestId: 'req-11',
      sessionId: 'default',
      agentId: 'coder',
      name: 'one-too-many.txt',
      mimeType: 'text/plain',
      sizeBytes: 1,
      dataBase64: Buffer.from('x').toString('base64'),
    });
    const rejected = clipboardReplies.find((m) => m.type === 'attachmentRejected');
    assert.ok(rejected && rejected.type === 'attachmentRejected');
    assert.match(rejected.reason, /Maximum of 10 attachments/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('attachments whose combined size exceeds the 25 MB aggregate limit are rejected', async () => {
  const { dir, host, clipboardReplies } = await setup(
    true,
    undefined,
    undefined,
    undefined,
    undefined,
    true,
  );
  try {
    const nineMb = Buffer.alloc(9 * 1024 * 1024, 2);
    for (let i = 0; i < 2; i++) {
      await host.handleMessage({
        type: 'addAttachment',
        requestId: `req-${i}`,
        sessionId: 'default',
        agentId: 'coder',
        name: `image-${i}.png`,
        mimeType: 'image/png',
        sizeBytes: nineMb.length,
        dataBase64: nineMb.toString('base64'),
      });
    }
    clipboardReplies.length = 0;
    await host.handleMessage({
      type: 'addAttachment',
      requestId: 'req-3',
      sessionId: 'default',
      agentId: 'coder',
      name: 'image-3.png',
      mimeType: 'image/png',
      sizeBytes: nineMb.length,
      dataBase64: nineMb.toString('base64'),
    });
    const rejected = clipboardReplies.find((m) => m.type === 'attachmentRejected');
    assert.ok(rejected && rejected.type === 'attachmentRejected');
    assert.match(rejected.reason, /25\.0 MB limit per prompt/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('removeDraftAttachment drops the draft reference and deletes the file once unreferenced', async () => {
  const { dir, sessions, host, clipboardReplies, attachmentStorage } = await setup(
    true,
    undefined,
    undefined,
    undefined,
    undefined,
    true,
  );
  try {
    await host.handleMessage({
      type: 'addAttachment',
      requestId: 'req-1',
      sessionId: 'default',
      agentId: 'coder',
      name: 'notes.txt',
      mimeType: 'text/plain',
      sizeBytes: 5,
      dataBase64: Buffer.from('hello').toString('base64'),
    });
    const added = clipboardReplies.find((m) => m.type === 'attachmentAdded');
    assert.ok(added && added.type === 'attachmentAdded');
    await host.handleMessage({
      type: 'removeDraftAttachment',
      sessionId: 'default',
      agentId: 'coder',
      id: added.attachment.id,
    });
    assert.equal((await sessions.get('default'))?.draftAttachments?.coder?.length, 0);
    await assert.rejects(attachmentStorage!.read('default', added.attachment.id));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('attachFiles reads the picked file directly off disk and stores it as a draft attachment', async () => {
  const { dir, sessions, host, openDialogPicks, clipboardReplies } = await setup(
    true,
    undefined,
    undefined,
    undefined,
    undefined,
    true,
  );
  try {
    const picked = join(dir, 'picked.txt');
    await writeFile(picked, 'from disk');
    openDialogPicks.push([{ fsPath: picked }]);
    await host.handleMessage({ type: 'attachFiles', sessionId: 'default', agentId: 'coder' });
    const added = clipboardReplies.find((m) => m.type === 'attachmentAdded');
    assert.ok(added && added.type === 'attachmentAdded');
    const drafts = (await sessions.get('default'))?.draftAttachments?.coder;
    assert.equal(drafts?.length, 1);
    assert.equal(drafts?.[0]?.originalName, 'picked.txt');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a mention cannot silently drop another agent’s draft', async () => {
  const { dir, agents, sessions, host, clipboardReplies } = await setup(
    true,
    undefined,
    undefined,
    undefined,
    undefined,
    true,
  );
  try {
    await host.handleMessage({
      type: 'addAttachment',
      requestId: 'req-1',
      sessionId: 'default',
      agentId: 'coder',
      name: 'notes.txt',
      mimeType: 'text/plain',
      sizeBytes: 5,
      dataBase64: Buffer.from('hello').toString('base64'),
    });
    const added = clipboardReplies.find((m) => m.type === 'attachmentAdded');
    assert.ok(added && added.type === 'attachmentAdded');

    await agents.create({
      id: 'reviewer',
      alias: 'reviewer',
      accountId: 'account',
      provider: 'codex',
    });
    await sessions.setQueuePaused('default', 'reviewer', true);
    await assert.rejects(
      () =>
        host.handleMessage({
          type: 'submitPrompt',
          requestId: 'review',
          sessionId: 'default',
          agentAlias: 'coder',
          agentId: 'reviewer',
          text: '@reviewer read this',
          attachmentIds: [added.attachment.id],
        }),
      /attachment/i,
    );
    assert.equal((await sessions.get('default'))?.draftAttachments?.coder.length, 1);
    assert.ok(!clipboardReplies.some((m) => m.type === 'promptAccepted'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
for (const mode of ['run', 'plan'] as const)
  test('follow-up drains after ' + mode, async () => {
    const { dir, sessions, host, adapter, states } = await setup(false);
    try {
      await sessions.create('default');
      const q = { type: 'queueAction', sessionId: 'default', agentId: 'coder' } as const;
      if (mode === 'run') {
        await sessions.setQueuePaused('default', 'coder', true);
        await host.submitPrompt('coder', 'one');
        await host.submitPrompt('coder', 'two');
      } else await seedExecutablePlan(sessions, 'default');
      adapter.streamResponse = async function* () {
        if (adapter.calls.length === 1) {
          if (mode === 'run') await host.handleMessage({ ...q, action: 'resume' });
          else
            await host.handleMessage({
              type: 'submitPrompt',
              agentAlias: 'coder',
              text: 'two',
              requestId: '2',
            });
        }
        yield { type: 'done' };
      };
      if (mode === 'run')
        await host.handleMessage({
          ...q,
          action: 'run',
          ids: [(await sessions.get('default'))!.tasks![0].id],
        });
      else
        await host.handleMessage({
          type: 'startPlanExecution',
          sessionId: 'default',
          planId: 'plan-1',
        });
      // The task can appear completed while the queue worker is still active.
      // Wait for the settled view before removing the session directory.
      const settled = () => {
        const state = states.at(-1);
        return (
          state?.tasks?.[1]?.status === 'completed' && !state.busy && !state.agentExecution?.coder
        );
      };
      for (let i = 0; i < 500 && !settled(); i++) await new Promise((r) => setTimeout(r, 10));
      assert.ok(settled(), 'follow-up did not reach an idle view');
      assert.equal((await sessions.get('default'))?.tasks?.[1]?.status, 'completed');
      assert.equal(adapter.calls.length, 2);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
test('retry replaces a partial answer and retains a single user prompt', async () => {
  const { dir, sessions, host, adapter, states } = await setup(false);
  try {
    adapter.streamResponse = async function* () {
      yield { type: 'delta', text: 'half' };
      yield { type: 'error', message: 'interrupted' };
    };
    await host.submitPrompt('coder', 'hello');
    const id = (await sessions.get('default'))!.tasks![0].id;
    adapter.streamResponse = async function* () {
      yield { type: 'delta', text: 'complete answer' };
      yield { type: 'done' };
    };
    await host.handleMessage({ type: 'retryTask', sessionId: 'default', taskId: id });
    await host.handleMessage({
      type: 'queueAction',
      action: 'run',
      sessionId: 'default',
      agentId: 'coder',
      ids: [id],
    });
    const s = states.at(-1)!;
    assert.deepEqual(
      s.history.map((h) => h.content),
      ['hello', 'complete answer'],
    );
    assert.equal(s.tasks?.[0].previousAttempts?.[0]?.partialResult, 'half');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('100 streamed chunks keep checkpoint writes and chat payloads bounded', async () => {
  const { dir, sessions, adapter, states, host, clipboardReplies } = await setup(false);
  try {
    await sessions.create('default');
    await sessions.appendHistory('default', {
      agentId: 'coder',
      role: 'assistant',
      content: 'x'.repeat(1024 * 1024),
      timestamp: new Date().toISOString(),
    });
    let writes = 0;
    const store = sessions['storage'];
    const write = store.write.bind(store);
    store.write = async (key, value) => {
      writes++;
      await write(key, value);
    };
    adapter.streamResponse = async function* () {
      for (let i = 0; i < 100; i++) yield { type: 'delta', text: '1234567890' };
      yield { type: 'done' };
    };
    const start = performance.now();
    await host.submitPrompt('coder', 'hello');
    const elapsed = Math.round(performance.now() - start);
    const bytes = [...states, ...clipboardReplies].reduce(
      (a, s) => a + Buffer.byteLength(JSON.stringify(s)),
      0,
    );
    assert.equal(states.at(-1)?.tasks?.[0]?.partialResult, '1234567890'.repeat(100));
    if (process.env.ORPHEUS_BENCHMARK) console.log({ elapsed, writes, bytes });
    assert.ok(writes <= 15, 'Too many writes: ' + writes);
    assert.ok(bytes < 5 * 1024 * 1024, 'Payload too large: ' + bytes);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('discussion keeps user guidance and shares only the edited quote with the selected account', async () => {
  const { dir, sessions, host, agents, accounts } = await setup(false);
  try {
    await accounts.create({
      id: 'other',
      provider: 'codex',
      label: 'Second account',
      credentialHandle: {},
    });
    await agents.create({
      id: 'reviewer',
      alias: 'reviewer',
      accountId: 'other',
      provider: 'codex',
    });
    await sessions.create('default');
    await sessions.setQueuePaused('default', 'reviewer', true);
    await sessions.appendHistory('default', {
      agentId: 'coder',
      role: 'assistant',
      content: 'private notes and suggestion',
      timestamp: '2026-12-27T14:00:00Z',
    });
    const message = {
      type: 'submitPrompt',
      mode: 'queue',
      sessionId: 'default',
      agentId: 'reviewer',
      agentAlias: 'reviewer',
      text: '@coder prefers 1. Check 2.',
      discussion: {
        sourceId: 'coder',
        sourceTimestamp: '2026-12-27T14:00:00Z',
        sourceAlias: 'coder',
        accountId: 'other',
        quote: 'suggestion',
      },
    } as const;
    await assert.rejects(
      () =>
        host.handleMessage({
          ...message,
          discussion: { ...message.discussion, accountId: 'account' },
        }),
      /recipient/,
    );
    await assert.rejects(
      () =>
        host.handleMessage({
          ...message,
          discussion: { ...message.discussion, sourceTimestamp: 'stale' },
        }),
      /quoted agent/,
    );
    await assert.rejects(
      () =>
        host.handleMessage({
          ...message,
          discussion: { ...message.discussion, sourceTaskId: 'missing' },
        }),
      /quoted agent/,
    );
    await host.handleMessage(message);
    const tasks = (await sessions.get('default'))!.tasks!;
    assert.equal(tasks.length, 1);
    assert.equal(tasks[0].agentId, 'reviewer');
    assert.equal(tasks[0].recipientAccountId, 'other');
    assert.match(tasks[0].description, /@coder prefers 1. Check 2./);
    assert.match(tasks[0].description, /> suggestion/);
    assert.doesNotMatch(tasks[0].description, /private notes/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Claude to Codex and back requires separate user submissions and preserves target threads', async () => {
  const connections: string[] = [];
  const claude = {
    isConnected: () => false,
    ensureConnected: async (id: string) => {
      connections.push(id);
    },
  };
  const { dir, sessions, host, agents, accounts, adapter } = await setup(
    false,
    undefined,
    undefined,
    claude,
    () => true,
  );
  try {
    await accounts.create({
      id: 'anthropic',
      provider: 'claude',
      label: 'Claude account',
      credentialHandle: {},
    });
    await agents.create({
      id: 'claude',
      alias: 'claude',
      provider: 'claude',
      accountId: 'anthropic',
    });
    await sessions.create('default');
    for (const agent of ['claude', 'coder']) {
      await sessions.setQueuePaused('default', agent, true);
      await sessions.setThreadRef('default', agent, 'thread-' + agent);
    }
    await sessions.appendHistory('default', {
      agentId: 'claude',
      role: 'assistant',
      content: 'Use A or B',
      timestamp: '2026-12-27T14:00:01Z',
    });
    await host.handleMessage({
      type: 'submitPrompt',
      mode: 'queue',
      sessionId: 'default',
      agentId: 'coder',
      agentAlias: 'coder',
      text: 'Verify option B',
      discussion: {
        sourceId: 'claude',
        sourceTimestamp: '2026-12-27T14:00:01Z',
        sourceAlias: 'claude',
        accountId: 'account',
        quote: 'Use A or B',
      },
    });
    assert.equal((await sessions.get('default'))?.tasks?.length, 1);
    assert.deepEqual(connections, []);
    await sessions.appendHistory('default', {
      agentId: 'coder',
      role: 'assistant',
      content: 'Check B with a benchmark',
      timestamp: '2026-12-27T14:00:02Z',
    });
    await host.handleMessage({
      type: 'submitPrompt',
      mode: 'queue',
      sessionId: 'default',
      agentId: 'claude',
      agentAlias: 'claude',
      text: 'I agree on A. Reconsider B.',
      discussion: {
        sourceId: 'coder',
        sourceTimestamp: '2026-12-27T14:00:02Z',
        sourceAlias: 'coder',
        accountId: 'anthropic',
        quote: 'Check B with a benchmark',
      },
    });
    const session = await sessions.get('default');
    assert.deepEqual(
      session?.tasks?.map((t) => t.recipientAccountId),
      ['account', 'anthropic'],
    );
    assert.deepEqual(session?.providerThreadRefs, {
      claude: 'thread-claude',
      coder: 'thread-coder',
    });
    assert.deepEqual(connections, ['anthropic']);
    assert.equal(adapter.calls.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('review survives reopening, returns only on user request and ends after the recommendation', async () => {
  const { dir, sessions, host, agents, adapter } = await setup(false);
  try {
    await agents.create({ id: 'peer', alias: 'peer', provider: 'codex', accountId: 'account' });
    await agents.create({ id: 'third', alias: 'third', provider: 'codex', accountId: 'account' });
    await sessions.create('default');
    await host.submitPrompt('coder', 'Propose a design');
    const original = (await sessions.get('default'))!.tasks![0];
    assert.equal(original.status, 'completed');
    await host.handleMessage({ type: 'composerAgentSelected', agentAlias: 'peer' });
    await host.handleMessage({
      type: 'submitPrompt',
      mode: 'queue',
      sessionId: 'default',
      agentId: 'peer',
      agentAlias: 'peer',
      text: 'Challenge this',
      discussion: {
        sourceId: 'coder',
        sourceAlias: 'coder',
        sourceTaskId: original.id,
        sourceTimestamp: original.finishedAt,
        accountId: 'account',
        quote: 'Option A',
      },
    });
    const reopened = new SessionStore(new FileStorage(dir));
    const review = (await reopened.get('default'))!.tasks![1];
    assert.equal(review.status, 'completed', review.error);
    assert.deepEqual(review.reviewFor, {
      agentId: 'coder',
      accountId: 'account',
      threadRef: original.threadRef,
    });
    assert.equal(adapter.calls.length, 2);
    const reply = {
      type: 'submitPrompt',
      mode: 'queue',
      sessionId: 'default',
      agentId: 'coder',
      agentAlias: 'coder',
      text: 'Explain the tradeoffs',
      discussion: {
        returning: true,
        sourceId: 'peer',
        sourceAlias: 'peer',
        sourceTaskId: review.id,
        sourceTimestamp: review.finishedAt,
        accountId: 'account',
        quote: 'Only edited critique',
      },
    } as const;
    await assert.rejects(
      host.handleMessage({ ...reply, agentId: 'third', agentAlias: 'third' }),
      /participants changed/,
    );
    await host.handleMessage({ type: 'composerAgentSelected', agentAlias: 'coder' });
    await sessions.setThreadRef('default', 'coder', 'replacement');
    await assert.rejects(host.handleMessage(reply), /original thread/i);
    assert.equal(adapter.calls.length, 2);
    await sessions.setThreadRef('default', 'coder', original.threadRef!);
    await host.handleMessage(reply);
    assert.equal(adapter.calls.length, 3);
    assert.match(adapter.calls[2].prompt, /revised recommendation/);
    assert.match(adapter.calls[2].prompt, /Only edited critique/);
    assert.doesNotMatch(adapter.calls[2].prompt, /Hello from fake Codex/);
    assert.equal(adapter.calls[2].threadRef, original.threadRef);
    assert.notEqual(review.threadRef, original.threadRef);
    assert.equal((await reopened.get('default'))!.tasks![2].reviewFor, undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('skill picker checks trust, account and revision and freezes only the selected instructions for a queued turn', async () => {
  const { dir, api, host, clipboardReplies, sessions, adapter, states } = await setup(false);
  const original = process.env.CODEX_HOME;
  try {
    process.env.CODEX_HOME = dir;
    const path = join(dir, 'skills', 'fixture');
    await mkdir(path, { recursive: true });
    const file = join(path, 'SKILL.md');
    await writeFile(file, '---\nname: fixture-it\ndescription: Test\n---\nFirst instructions');
    api.workspace.isTrusted = false;
    await assert.rejects(host.handleMessage({ type: 'listSkills' }), /Trust/);
    api.workspace.isTrusted = true;
    await host.handleMessage({ type: 'listSkills' });
    const catalog = clipboardReplies.at(-1)!;
    assert.ok(catalog.type === 'skillList');
    const choice = catalog.skills.find((s) => s.name === 'fixture-it')!;
    assert.ok(choice);
    assert.ok(!JSON.stringify(choice).includes('First instructions'));
    await host.handleMessage({ type: 'previewSkill', choice });
    assert.equal(clipboardReplies.at(-1)?.type, 'skillPreview');
    await sessions.create('default');
    await sessions.setQueuePaused('default', 'coder', true);
    const message = {
      type: 'submitPrompt',
      mode: 'queue',
      sessionId: 'default',
      agentId: 'coder',
      agentAlias: 'coder',
      skillAccountId: 'account',
      skills: [choice],
      text: '$fixture-it check',
    } as const;
    const request = { ...message, skills: [choice] };
    await assert.rejects(host.handleMessage({ ...request, skillAccountId: 'other' }), /recipient/);
    await assert.rejects(host.handleMessage({ ...request, mode: 'steer' }), /separate turn/);
    await host.handleMessage(request);
    const task = (await sessions.get('default'))!.tasks![0];
    assert.equal(task.description, request.text);
    assert.equal(task.skills?.[0].instructions, 'First instructions');
    assert.ok(!JSON.stringify(states.at(-1)).includes('First instructions'));
    await writeFile(file, '---\nname: fixture-it\n---\nNew instructions');
    await assert.rejects(host.handleMessage(request), /changed/);
    await host.handleMessage({
      type: 'queueAction',
      sessionId: 'default',
      agentId: 'coder',
      action: 'run',
      ids: [task.id],
    });
    assert.equal(adapter.calls.length, 1);
    assert.match(adapter.calls[0].prompt, /First instructions/);
    assert.doesNotMatch(adapter.calls[0].prompt, /New instructions/);
    assert.equal((await sessions.get('default'))?.history[0].content, request.text);
  } finally {
    if (original === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = original;
    await rm(dir, { recursive: true, force: true });
  }
});

for (const action of [
  'approve',
  'deny',
  'stop',
  'disconnect',
  'rebind',
  'task-change',
  'untrusted',
]) {
  test(
    'Claude approvals stay bound to the active chat and task: ' + action,
    { timeout: 10000 },
    async () => {
      const t = await setup(false, undefined, undefined, new ClaudeAdapterRegistry(), () => true);
      try {
        await t.accounts.create({
          id: 'claude',
          provider: 'claude',
          label: 'Claude',
          credentialHandle: {},
        });
        await t.agents.create({ id: 'c', alias: 'cla', provider: 'claude', accountId: 'claude' });
        await t.sessions.create('default');
        await t.sessions.setWorkspacePath('default', t.repo);
        await t.sessions.setThreadRef('default', 'c', 'native');
        const controller = new AbortController();
        const request = {
          sessionId: 'default',
          threadId: 'native',
          cwd: t.repo,
          tool: 'Write',
          input: { file_path: 'decision.md', content: 'example' },
          signal: controller.signal,
        };
        assert.equal(await t.provider.requestClaudeApproval('claude', request), false);
        let task = 'task1';
        t.orchestration.activeTaskId = () => task;
        t.orchestration.isActive = () => true;
        assert.equal(await t.provider.requestClaudeApproval('account', request), false);
        assert.equal(
          await t.provider.requestClaudeApproval('claude', { ...request, cwd: 'other' }),
          false,
        );
        const posted = new Promise<PendingApproval>((resolve) => {
          t.host.view = {
            webview: {
              postMessage: (message: HostMessage) => {
                if (message.type === 'state' && message.state.pendingApprovals[0])
                  resolve(message.state.pendingApprovals[0]);
              },
            },
          };
        });
        const pending = t.provider.requestClaudeApproval('claude', request);
        const approval = await posted;
        assert.equal(approval.taskId, 'task1');
        assert.equal(approval.summary, 'Write');
        assert.deepEqual(approval.context?.input, request.input);
        assert.deepEqual(
          Array.from(approval.options ?? [], (o) => o.id),
          ['approve', 'deny'],
        );
        if (action === 'stop') controller.abort();
        if (action === 'disconnect') t.provider.rejectApprovalsForAccount('claude');
        if (action === 'rebind') await t.sessions.setThreadRef('default', 'c', 'other');
        if (action === 'task-change') task = 'other';
        if (action === 'untrusted') t.api.workspace.isTrusted = false;
        await t.host.handleMessage({
          type: 'resolveApproval',
          requestId: approval.requestId,
          decision: action === 'deny' ? 'deny' : 'approve',
        });
        assert.equal(await pending, action === 'approve');
      } finally {
        await rm(t.dir, { recursive: true, force: true });
      }
    },
  );
}

for (const choice of ['workspace', 'conversation'] as const) {
  test(
    'Claude ' + choice + ' approval is offered and reused only for direct eligible requests',
    { timeout: 10000 },
    async () => {
      let value: string | undefined;
      const grants = new ClaudeFileGrants({
        get: async () => value,
        store: async (_, raw) => {
          value = raw;
        },
        delete: async () => {
          value = undefined;
        },
      });
      const t = await setup(
        false,
        undefined,
        undefined,
        {
          isConnected: () => false,
          statusFor: () => ({
            inferenceReady: true,
            configDirectory: 'config',
            executable: '/claude',
            version: '1',
          }),
        },
        () => true,
        false,
        grants,
      );
      try {
        await t.accounts.create({
          id: 'claude',
          provider: 'claude',
          label: 'Claude',
          credentialHandle: {},
        });
        await t.agents.create({ id: 'c', alias: 'cla', provider: 'claude', accountId: 'claude' });
        await t.sessions.create('default');
        await t.sessions.setWorkspacePath('default', t.repo);
        await t.sessions.setThreadRef('default', 'c', 'native');
        const task = {
          id: 'task1',
          agentId: 'c',
          description: 'edit',
          startedAt: 'now',
          status: 'running' as const,
          partialResult: '',
        };
        await t.sessions.saveTask('default', task);
        t.orchestration.activeTaskId = () => task.id;
        t.orchestration.isActive = () => true;
        const request = {
          sessionId: 'default',
          threadId: 'native',
          cwd: t.repo,
          tool: 'Write',
          input: { file_path: join(t.repo, 'decision.md'), content: 'example' },
          signal: new AbortController().signal,
        };
        let decision: string = choice;
        const cards: string[][] = [];
        t.host.view = {
          webview: {
            postMessage: (message: HostMessage) => {
              if (message.type !== 'state') return;
              const approval = message.state.pendingApprovals[0];
              if (!approval) return;
              cards.push(Array.from(approval.options ?? [], (o) => o.id));
              void t.host.handleMessage({
                type: 'resolveApproval',
                requestId: approval.requestId,
                decision,
              });
            },
          },
        };
        const ask = (tool = 'Write') =>
          t.provider.requestClaudeApproval('claude', { ...request, tool });
        assert.equal(await ask(), true);
        assert.deepEqual(cards, [['approve', 'conversation', 'workspace', 'deny']]);
        decision = 'deny';
        assert.equal(await ask(), true);
        assert.equal(cards.length, 1);
        assert.equal(await ask('Bash'), false);
        assert.deepEqual(cards.at(-1), ['approve', 'deny']);
        await t.sessions.saveTask('default', { ...task, delegatedBy: 'coder' });
        assert.equal(await ask(), false);
        assert.deepEqual(cards.at(-1), ['approve', 'deny']);
        await t.sessions.saveTask('default', task);
        await grants.revoke((await grants.list())[0].id);
        assert.equal(await ask(), false);
        t.orchestration.activeTaskId = () => undefined;
        t.orchestration.isActive = () => false;
        const configure = () =>
          t.host.handleMessage({
            type: 'configurePermissions',
            sessionId: 'default',
            agentAlias: 'cla',
          });
        await configure();
        const writeOption = () =>
          (t.menus.at(-1) as { label: string }[]).find((option) => option.label === 'Write')!;
        t.picks.push(writeOption(), { id: choice });
        t.setWarningChoice('Allow');
        await configure();
        assert.equal((await grants.list())[0].tool, 'Write');
        await configure();
        t.picks.push(writeOption(), { id: 'ask' });
        await configure();
        assert.deepEqual(await grants.list(), []);
      } finally {
        await rm(t.dir, { recursive: true, force: true });
      }
    },
  );
}

test('repository picker attaches unopened local roots only on confirmation and supports reset', async () => {
  const t = await setup(false);
  try {
    const extra = join(t.dir, 'external');
    await mkdir(join(extra, '.git'), { recursive: true });
    const manage = () => t.host.handleMessage({ type: 'manageRepositories', sessionId: 'default' });
    for (const choice of ['Cancel', 'Apply']) {
      t.openDialogPicks.push([{ scheme: 'file', fsPath: extra }]);
      t.picks.push({ action: 'add' }, { action: 'save' });
      t.setWarningChoice(choice);
      await manage();
      assert.equal(
        (await t.sessions.get('default'))?.repositories?.length,
        choice === 'Apply' ? 2 : undefined,
      );
    }
    assert.deepEqual((await t.sessions.get('default'))?.repositories?.[1].access, []);
    t.picks.push({ row: 2 }, { row: 2 }, { action: 'save' });
    await manage();
    assert.equal(
      (await t.sessions.get('default'))?.repositories?.[1].access[0].mode,
      'workspaceWrite',
    );
    const coder = t.states.at(-1)?.agents.find((a) => a.alias === 'coder');
    assert.match(coder?.repositoryAccess ?? '', /external \(read only\)/);
    t.picks.push({ action: 'mode' }, { value: 'workspaceWrite' });
    await t.host.handleMessage({
      type: 'configurePermissions',
      sessionId: 'default',
      agentAlias: 'coder',
    });
    assert.match(
      t.states.at(-1)?.agents.find((a) => a.alias === 'coder')?.repositoryAccess ?? '',
      /external \(write\)/,
    );
    t.picks.push({ action: 'reset' });
    await manage();
    assert.equal((await t.sessions.get('default'))?.repositories, undefined);
  } finally {
    await rm(t.dir, { recursive: true, force: true });
  }
});

test('prompted repository approvals deny, expire, remember and revoke without broadening the next turn', async () => {
  const t = await setup(false);
  try {
    const path = join(t.dir, 'web client');
    await mkdir(join(path, '.git'), { recursive: true });
    const request = 'Update "' + path + '"';
    const send = () => t.host.submitPrompt('coder', request);
    t.setWarningChoice('Deny');
    await assert.rejects(send(), /denied/);
    assert.equal(t.adapter.calls.length, 0);
    await t.sessions.setAgentPermissions('default', 'coder', {
      permissionMode: 'workspaceWrite',
    });
    await assert.rejects(send(), /denied/);
    assert.equal(t.adapter.calls.length, 0);
    t.setWarningChoice('Allow once');
    await send();
    assert.equal(t.adapter.calls[0]?.options?.repositories?.[1].mode, 'workspaceWrite');
    assert.equal(await t.sessions.getThreadRef('default', 'coder'), undefined);
    assert.equal((await t.sessions.get('default'))?.repositories, undefined);
    await t.host.submitPrompt('coder', 'hello');
    assert.equal(t.adapter.calls[1]?.options?.repositories, undefined);
    t.setWarningChoice('Always allow');
    await send();
    const count = t.warnings.length;
    t.setWarningChoice('Deny');
    await send();
    assert.equal(t.warnings.length, count);
    const [grant] = await t.sessions.repositoryGrants.list();
    assert.equal(grant.agentId, 'coder');
    await t.sessions.repositoryGrants.remove((g) => g.id === grant.id);
    await assert.rejects(send(), /denied/);
    t.setWarningChoice('Allow for this conversation');
    await send();
    assert.equal((await t.sessions.get('default'))?.repositories?.length, 2);
    await t.host.submitPrompt('coder', 'now review the changes');
    assert.equal(t.adapter.calls.at(-1)?.options?.repositories?.length, 2);
  } finally {
    await rm(t.dir, { recursive: true, force: true });
  }
});

test('prompt root matching ignores links, shell expressions and relative paths', async () => {
  const t = await setup(false);
  try {
    assert.deepEqual(promptRoots('https://example.com' + t.repo + ' ./repo $(pwd) unrelated'), []);
    assert.equal(promptRoots(t.repo + ' and `' + t.repo + '`').length, 1);
    if (process.platform === 'win32') {
      const second = join(t.dir, 'frontend client');
      await mkdir(join(second, '.git'), { recursive: true });
      assert.deepEqual(
        promptRoots('Review "' + second.replaceAll('\\', '/') + '"'),
        promptRoots('Review "' + second + '"'),
      );
      t.setWarningChoice('Deny');
      await assert.rejects(t.host.submitPrompt('coder', 'Review "' + second + '"'), /denied/);
      assert.match(t.warnings.at(-1)?.detail ?? '', /read files outside/);
      assert.equal(t.adapter.calls.length, 0);
    }
  } finally {
    await rm(t.dir, { recursive: true, force: true });
  }
});

test('delegated path requests approve both agents while preserving the independent delegation gate', async () => {
  let handoffs = 0;
  const t = await setup(false, undefined, async () => {
    handoffs++;
    return true;
  });
  try {
    const path = join(t.dir, 'frontend');
    await mkdir(join(path, '.git'), { recursive: true });
    await t.agents.create({
      id: 'web',
      alias: 'frontend',
      provider: 'codex',
      accountId: 'account',
    });
    await t.sessions.create('default');
    for (const id of ['coder', 'web'])
      await t.sessions.setAgentPermissions('default', id, { permissionMode: 'workspaceWrite' });
    t.setWarningChoice('Allow once');
    await t.host.handleMessage({ type: 'composerAgentSelected', agentAlias: 'frontend' });
    const result = await t.provider.requestDelegation('coder', 'frontend', 'Update ' + path);
    assert.equal(result.error, undefined);
    assert.match(t.warnings[0].detail!, /@coder.*Read and write/);
    assert.match(t.warnings[0].detail!, /@frontend.*Read and write/);
    assert.equal(handoffs, 1);
    assert.equal(t.adapter.calls[0].options?.repositories?.[1].mode, 'workspaceWrite');
    assert.equal(await t.sessions.getThreadRef('default', 'web'), undefined);
    t.setWarningChoice('Deny');
    await assert.rejects(
      t.host.submitPrompt('coder', 'delegate to @frontend to update ' + path),
      /denied/,
    );
    assert.match(t.warnings.at(-1)?.detail ?? '', /@frontend/);
    assert.equal(t.adapter.calls.length, 1);
  } finally {
    await rm(t.dir, { recursive: true, force: true });
  }
});

test('revocation after queuing prevents provider submission', async () => {
  const t = await setup(false);
  try {
    const path = join(t.dir, 'external');
    await mkdir(join(path, '.git'), { recursive: true });
    await t.sessions.create('default');
    await t.sessions.setQueuePaused('default', 'coder', true);
    t.setWarningChoice('Always allow');
    await t.host.submitPrompt('coder', 'Review ' + path);
    const [grant] = await t.sessions.repositoryGrants.list();
    assert.equal(grant.mode, 'readOnly');
    await t.sessions.repositoryGrants.remove((g) => g.id === grant.id);
    await t.sessions.setQueuePaused('default', 'coder', false);
    await assert.rejects(t.orchestration.drainQueue('default', 'coder').next(), /access changed/);
    assert.equal(t.adapter.calls.length, 0);
  } finally {
    await rm(t.dir, { recursive: true, force: true });
  }
});

test('pending question consults reviewers without answering, excludes secrets and waits for user selection', async () => {
  const t = await setup(
    false,
    async () => ({ available: true }),
    async () => true,
  );
  try {
    t.registry.ensureConnected = async () => t.adapter as never;
    for (const alias of ['reviewer', 'architect'])
      await t.agents.create({ id: alias, alias, provider: 'codex', accountId: 'account' });
    let result: unknown;
    t.adapter.streamResponse = async function* () {
      if (t.adapter.calls.length === 1) {
        result = await t.adapter.calls[0].options!.answerQuestions!(
          [
            {
              id: 'context',
              header: 'Policy',
              question: 'Which context?',
              isSecret: false,
              options: [
                { label: 'Optional', description: 'Use default' },
                { label: 'Required', description: 'Always explicit' },
              ],
            },
            {
              id: 'token',
              header: 'Secret',
              question: 'Never forward this',
              isSecret: true,
              options: null,
            },
            {
              id: 'reason',
              header: 'Reason',
              question: 'Which constraints?',
              isSecret: false,
              options: null,
            },
          ],
          new AbortController().signal,
          true,
        );
      }
      yield { type: 'delta', text: 'Choice 2\nAvoid ambiguity.' };
      yield { type: 'done' };
    };
    await t.sessions.create('default');
    await t.sessions.setAgentPermissions('default', 'coder', { permissionMode: 'workspaceWrite' });
    const submit = t.host.submitPrompt('coder', '/plan Ask me about contexts');
    const current = () => t.states.at(-1)?.questions?.[0];
    const wait = async (index: number) => {
      for (let i = 0; i < 300 && current()?.index !== index; i++)
        await new Promise((r) => setTimeout(r, 10));
      assert.equal(current()?.index, index);
      return current()!.id;
    };
    const id = await wait(0);
    assert.equal(t.adapter.calls[0].options?.planQuestions, true);
    assert.equal(t.adapter.calls[0].options?.permissionMode, 'readOnly');
    assert.equal(t.adapter.calls[0].options?.approvalPolicy, 'never');
    assert.equal(t.adapter.calls[0].prompt, 'Ask me about contexts');
    t.picks.push({ all: true });
    t.setWarningChoice('Review all listed questions');
    await t.host.handleMessage({ type: 'questionAction', id, action: 'discuss' });
    assert.equal(current()?.error, undefined);
    assert.equal(current()?.reviews.length, 2, JSON.stringify(current()));
    assert.equal(current()?.reviews[0].recommendation, undefined);
    for (const call of t.adapter.calls.slice(1)) {
      assert.equal(call.options?.permissionMode, 'readOnly');
      assert.match(call.prompt, /Which constraints/);
      assert.doesNotMatch(call.prompt, /Never forward/);
    }
    t.picks.push({ row: 0 });
    t.setWarningChoice('Share this question');
    await t.host.handleMessage({ type: 'questionAction', id, action: 'consult' });
    assert.equal(current()?.reviews.at(-1)?.recommendation, 1);
    assert.match(t.adapter.calls.at(-1)!.prompt, /Prior review/);
    assert.equal(result, undefined);
    await t.host.handleMessage({ type: 'questionAction', id, action: 'option', index: 1 });
    const secret = await wait(1);
    await t.host.handleMessage({ type: 'questionAction', id, action: 'skip' });
    await t.host.handleMessage({ type: 'questionAction', id: secret, action: 'consult' });
    assert.equal(t.adapter.calls.length, 4);
    await t.host.handleMessage({ type: 'questionAction', id: secret, action: 'skip' });
    await t.host.handleMessage({ type: 'questionAction', id: await wait(2), action: 'custom' });
    await submit;
    assert.deepEqual(JSON.parse(JSON.stringify(result)), {
      context: { answers: ['Required'] },
      reason: { answers: ['Renamed'] },
    });
    assert.equal(current(), undefined);
  } finally {
    await rm(t.dir, { recursive: true, force: true });
  }
});

async function takeoverFixture() {
  const t = await setup(
    false,
    async () => ({ available: true }),
    async () => true,
  );
  t.registry.ensureConnected = async () => t.adapter as never;
  for (const alias of ['backup', 'last'])
    await t.agents.create({ id: alias, alias, provider: 'codex', accountId: 'account' });
  t.adapter.streamResponse = async function* () {
    const n = t.adapter.calls.length;
    if (n < 3) {
      yield { type: 'delta', text: 'Progress ' + n };
      yield {
        type: 'error',
        message: 'Usage limit reached',
        failureReason: 'quota',
        stopped: true,
      };
    } else {
      yield { type: 'delta', text: 'Finished' };
      yield { type: 'done' };
    }
  };
  return t;
}

test('manual takeover previews an editable draft and leaves the original attempt and queue intact', async () => {
  const t = await takeoverFixture();
  try {
    await t.host.submitPrompt('coder', 'Implement API');
    const source = (await t.sessions.get('default'))!.tasks![0];
    assert.equal(t.adapter.calls.length, 1);
    assert.equal(source.status, 'failed');
    assert.ok(t.states.at(-1)?.takeoverTasks?.includes(source.id));
    t.picks.push({ row: 0 });
    await t.host.handleMessage({ type: 'takeoverTask', sessionId: 'default', taskId: source.id });
    const draft = t.states.at(-1)!.handover!;
    assert.match(draft.text, /Implement API/);
    assert.match(draft.text, /Progress 1/);
    t.setWarningChoice('Cancel');
    const send = () =>
      t.host.handleMessage({
        type: 'sendHandover',
        sessionId: 'default',
        id: draft.id,
        text: 'Edited handover',
      });
    await send();
    assert.equal(t.adapter.calls.length, 1);
    t.setWarningChoice('Continue');
    t.adapter.streamResponse = async function* () {
      yield { type: 'done' };
    };
    await send();
    await send();
    const after = (await t.sessions.get('default'))!;
    assert.equal(t.adapter.calls.length, 2);
    assert.equal(t.adapter.calls[1].prompt, 'Edited handover');
    assert.equal(after.tasks![0].partialResult, 'Progress 1');
    assert.equal(after.tasks![1].takeover?.sourceId, source.id);
    assert.equal(after.queuePaused?.coder, true);
    await assert.rejects(t.orchestration.retry('default', source.id).next(), /latest continuation/);
  } finally {
    await rm(t.dir, { recursive: true, force: true });
  }
});

test('opt-in fallback handles a chain once per agent and preserves independent threads', async () => {
  const t = await takeoverFixture();
  try {
    t.picks.push({ row: 1 }, { prefix: '@coder ' }, { prefix: '@backup ' }, { row: 0 });
    t.setWarningChoice('Enable fallback');
    await t.host.handleMessage({ type: 'configureFallback', sessionId: 'default' });
    await t.host.submitPrompt('coder', 'Implement API');
    const after = (await t.sessions.get('default'))!;
    assert.equal(t.adapter.calls.length, 3, JSON.stringify(t.states.at(-1)?.error));
    assert.deepEqual(
      after.tasks?.map((task) => task.status),
      ['failed', 'failed', 'completed'],
    );
    assert.deepEqual(after.tasks?.at(-1)?.takeover?.visited, ['coder', 'backup', 'last']);
    assert.match(t.adapter.calls[2].prompt, /Progress 1/);
    assert.match(t.adapter.calls[2].prompt, /Progress 2/);
    assert.equal(new Set(Object.values(after.providerThreadRefs)).size, 3);
  } finally {
    await rm(t.dir, { recursive: true, force: true });
  }
});

test('fallback refuses to silently expand permissions or send a cancelled task', async () => {
  const t = await takeoverFixture();
  try {
    await t.sessions.create('default');
    await t.sessions.setAgentPermissions('default', 'backup', { permissionMode: 'workspaceWrite' });
    t.picks.push({ row: 2 }, { prefix: '@coder ' }, { prefix: '@backup ' }, { row: 1 });
    t.setWarningChoice('Enable fallback');
    await t.host.handleMessage({ type: 'configureFallback', sessionId: 'default' });
    await t.host.submitPrompt('coder', 'Implement API');
    assert.equal(t.adapter.calls.length, 1);
    const draft = t.states.at(-1)!.handover!;
    assert.match(draft.recipient, /workspaceWrite/);
    await t.host.handleMessage({ type: 'sendHandover', sessionId: 'default', id: draft.id });
    assert.equal(t.states.at(-1)?.handover, undefined);
    assert.equal(t.adapter.calls.length, 1);
  } finally {
    await rm(t.dir, { recursive: true, force: true });
  }
});

test('Codex quota before first output requires explicit consent for native Claude takeover', async () => {
  const t = await setup(false, undefined, undefined, { isConnected: () => false }, () => true);
  try {
    await t.accounts.create({
      id: 'claude',
      provider: 'claude',
      label: 'Claude account',
      credentialHandle: {},
    });
    await t.agents.create({ id: 'c', alias: 'cla', provider: 'claude', accountId: 'claude' });
    t.registry.ensureConnected = async () => t.adapter as never;
    t.adapter.streamResponse = async function* () {
      if (t.adapter.calls.length === 1)
        yield { type: 'error', message: 'Limit reached', failureReason: 'quota', stopped: true };
      else yield { type: 'done' };
    };
    t.picks.push({ row: 1 }, { prefix: '@coder ' }, { row: 0 });
    t.setWarningChoice('Enable fallback');
    await t.host.handleMessage({ type: 'configureFallback', sessionId: 'default' });
    await t.host.submitPrompt('coder', 'Fix the tests');
    assert.equal(t.adapter.calls.length, 1);
    const draft = t.states.at(-1)!.handover!;
    assert.match(draft.recipient, /@cla .*Claude account/);
    assert.match(draft.text, /Fix the tests/);
    const send = () =>
      t.host.handleMessage({
        type: 'sendHandover',
        sessionId: 'default',
        id: draft.id,
        text: draft.text,
      });
    t.setWarningChoice('Continue');
    await send();
    assert.equal(t.adapter.calls.length, 1);
    assert.match(t.warnings.at(-1)!.detail!, /without a verified filesystem sandbox/);
    t.setWarningChoice('Authorize and continue');
    await send();
    assert.equal(t.adapter.calls.length, 2);
    assert.equal(t.adapter.calls[1].threadRef, undefined);
    assert.equal((await t.sessions.get('default'))!.tasks!.at(-1)?.recipientAccountId, 'claude');
  } finally {
    await rm(t.dir, { recursive: true, force: true });
  }
});

test('fallback handles rejected turn start and skips unrelated missing accounts', async () => {
  const t = await takeoverFixture();
  try {
    await t.accounts.create({
      id: 'obsolete',
      provider: 'codex',
      label: 'Old',
      credentialHandle: {},
    });
    await t.agents.create({ id: 'old', alias: 'old', provider: 'codex', accountId: 'obsolete' });
    await t.accounts.remove('obsolete');
    t.picks.push({ row: 1 }, { prefix: '@coder ' }, { prefix: '@backup ' }, { row: 1 });
    t.setWarningChoice('Enable fallback');
    await t.host.handleMessage({ type: 'configureFallback', sessionId: 'default' });
    let attempts = 0;
    const submit = t.adapter.submitPrompt;
    t.adapter.submitPrompt = async (...args) => {
      if (attempts++ === 0)
        throw new Error('Codex app-server error -32603: HTTP 429 Too Many Requests');
      return submit(...args);
    };
    t.adapter.streamResponse = async function* () {
      yield { type: 'done' };
    };
    await t.host.submitPrompt('coder', 'Recover before the first token');
    const tasks = (await t.sessions.get('default'))!.tasks!;
    assert.equal(attempts, 2);
    assert.equal(tasks[0].failureReason, 'quota');
    assert.equal(tasks[1].agentId, 'backup');
    assert.equal(tasks[1].status, 'completed');
  } finally {
    await rm(t.dir, { recursive: true, force: true });
  }
});

test('authorization failures never trigger fallback and stale drafts cannot be sent', async () => {
  const t = await takeoverFixture();
  try {
    t.picks.push({ row: 1 }, { prefix: '@coder ' }, { prefix: '@backup ' }, { row: 1 });
    t.setWarningChoice('Enable fallback');
    await t.host.handleMessage({ type: 'configureFallback', sessionId: 'default' });
    t.adapter.streamResponse = async function* () {
      yield { type: 'error', message: 'Permission denied', stopped: true };
    };
    await t.host.submitPrompt('coder', 'Check the workspace');
    assert.equal(t.adapter.calls.length, 1);
    t.picks.push({ prefix: '@backup ' });
    const taskId = (await t.sessions.get('default'))!.tasks![0].id;
    await t.host.handleMessage({ type: 'takeoverTask', sessionId: 'default', taskId });
    const draft = t.states.at(-1)!.handover!;
    await t.sessions.setAgentPermissions('default', 'backup', { permissionMode: 'workspaceWrite' });
    t.setWarningChoice('Continue');
    await assert.rejects(
      t.host.handleMessage({
        type: 'sendHandover',
        sessionId: 'default',
        id: draft.id,
        text: draft.text,
      }),
      /changed/,
    );
    assert.equal(t.adapter.calls.length, 1);
  } finally {
    await rm(t.dir, { recursive: true, force: true });
  }
});

test('conversation context reaches the intended provider while stored prompts remain unexpanded', async () => {
  const { dir, host, sessions, states, adapter } = await setup(false);
  try {
    await host.submitPrompt('coder', 'Earlier payment question');
    await sessions.finishTask('default', {
      id: 'proposal',
      agentId: 'cla',
      agentAlias: 'cla',
      status: 'completed',
      startedAt: 'start',
      finishedAt: 'finish',
      description: 'Design a URL shortener',
      partialResult: 'progress and URL design',
      responseParts: [
        { type: 'text', id: 'progress', text: 'private progress' },
        {
          type: 'text',
          id: 'final',
          text: 'URL shortener with expiration and aliases',
          finalAnswer: true,
        },
      ],
    });
    const set = (mode: 'shared' | 'selected' | 'independent') =>
      host.handleMessage({ type: 'setContextMode', sessionId: 'default', mode });
    await set('selected');
    const proposal = states.at(-1)!.contextMessages!.at(-1)!;
    assert.equal(proposal.author, '@cla');
    assert.equal(proposal.text, 'URL shortener with expiration and aliases');
    const submit = (mode: 'shared' | 'selected', ids: string[], accountId = 'account') =>
      host.handleMessage({
        type: 'submitPrompt',
        sessionId: 'default',
        agentId: 'coder',
        agentAlias: 'coder',
        mode: 'queue',
        text: 'Review the proposed architecture',
        contextSelection: { mode, accountId, ids },
      });
    await assert.rejects(submit('selected', [proposal.id], 'other'), /recipient changed/);
    await assert.rejects(submit('selected', []), /Select at least/);
    await submit('selected', [proposal.id]);
    assert.match(adapter.calls.at(-1)!.prompt, /@cla\n> URL shortener/);
    assert.doesNotMatch(adapter.calls.at(-1)!.prompt, /payment|private progress/);
    const stored = await new SessionStore(new FileStorage(dir)).get('default');
    assert.equal(stored?.contextMode, 'selected');
    assert.equal(stored?.history.at(-2)?.content, 'Review the proposed architecture');
    assert.equal(stored?.tasks?.at(-1)?.conversation?.messages.length, 1);
    await set('shared');
    const ids = states
      .at(-1)!
      .contextMessages!.slice(-6)
      .map((m) => m.id);
    await assert.rejects(submit('shared', ids.slice(1)), /context or recipient changed/);
    await submit('shared', ids);
    assert.match(adapter.calls.at(-1)!.prompt, /Earlier payment question[\s\S]*URL shortener/);
    await assert.rejects(submit('shared', ids), /context or recipient changed/);
    await set('independent');
    await assert.rejects(submit('selected', [proposal.id]), /context or recipient changed/);
    await host.submitPrompt('coder', 'Independent request');
    assert.equal(adapter.calls.at(-1)!.prompt, 'Independent request');
    assert.equal(adapter.calls.at(-1)!.threadRef, adapter.calls[1].threadRef);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('external file previews preserve session scope and require one-time consent for credentials', async () => {
  const { dir, repo, sessions, host, opened, warnings, setWarningChoice } = await setup(false);
  try {
    await sessions.create('default');
    const file = join(dir, 'other.ts');
    const secret = join(dir, '.env.local');
    await writeFile(file, 'export {}');
    await writeFile(secret, 'fixture');
    const click = (reference: string) =>
      host.handleMessage({ type: 'openFile', sessionId: 'default', reference });
    await click(file);
    assert.equal(opened.length, 1);
    await sessions.setWorkspacePath('default', repo);
    const before = await sessions.get('default');
    await click(file + '#L8C3');
    assert.equal(opened.length, 2);
    assert.equal(warnings.length, 0);
    const options = opened[1].options as {
      preview: boolean;
      selection: { start: { line: number; character: number } };
    };
    assert.equal(options.preview, true);
    assert.deepEqual(options.selection.start, { line: 7, character: 2 });
    await click(secret);
    assert.match(warnings[0].detail ?? '', /\.env\.local/);
    assert.equal(opened.length, 2);
    setWarningChoice('Open once');
    await click(secret);
    assert.equal(opened.length, 3);
    setWarningChoice('Cancel');
    await click(secret);
    assert.equal(opened.length, 3);
    assert.deepEqual(await sessions.get('default'), before);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('the chat picker previews and queues a personally installed skill', async () => {
  const { dir, host, clipboardReplies, sessions } = await setup(false);
  const original = process.env.CODEX_HOME;
  try {
    process.env.CODEX_HOME = dir;
    const skill = join(dir, 'skills', 'personal-queue-it');
    await mkdir(skill, { recursive: true });
    await writeFile(
      join(skill, 'SKILL.md'),
      '---\nname: personal-queue-it\ndescription: Personal workflow\n---\nMy personal instructions',
    );
    await host.handleMessage({ type: 'listSkills' });
    const catalog = clipboardReplies.at(-1)!;
    assert.ok(catalog.type === 'skillList');
    const choice = catalog.skills.find((s) => s.name === 'personal-queue-it')!;
    assert.ok(choice);
    await host.handleMessage({ type: 'previewSkill', choice });
    const preview = clipboardReplies.at(-1)!;
    assert.ok(preview.type === 'skillPreview');
    assert.equal(preview.instructions, 'My personal instructions');
    await sessions.create('default');
    await sessions.setQueuePaused('default', 'coder', true);
    await host.handleMessage({
      type: 'submitPrompt',
      mode: 'queue',
      sessionId: 'default',
      agentId: 'coder',
      agentAlias: 'coder',
      skillAccountId: 'account',
      skills: [choice],
      text: '$personal-queue-it check',
    });
    const task = (await sessions.get('default'))!.tasks![0];
    assert.deepEqual(
      task.skills?.map((s) => s.instructions),
      [preview.instructions],
    );
  } finally {
    if (original === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = original;
    await rm(dir, { recursive: true, force: true });
  }
});

test('History routes a reply to the original project in the same webview, even with identical session IDs', async () => {
  const { workspaceScope } = await import('../../../src/storage/workspaceStorage.ts');
  const { EventEmitter } = await import('node:events');
  let occupied = true;
  const modules = {
    'node:net': {
      createServer: () =>
        Object.assign(new EventEmitter(), {
          listen(this: InstanceType<typeof EventEmitter>, _options: unknown, ready: () => void) {
            if (occupied)
              this.emit('error', Object.assign(new Error('occupied'), { code: 'EADDRINUSE' }));
            else {
              occupied = true;
              ready();
            }
          },
          unref() {},
          close() {
            occupied = false;
          },
        }),
    },
  };
  const t = await setup(false);
  try {
    const other = join(t.dir, 'backend');
    await mkdir(other);
    const profile = join(t.dir, 'profile');
    const a = await workspaceScope(profile, t.repo);
    const b = await workspaceScope(profile, other);
    const local = new SessionStore(new FileStorage(a.root));
    const remote = new SessionStore(new FileStorage(b.root));
    for (const [store, folder] of [
      [local, t.repo],
      [remote, other],
    ] as const) {
      await store.create('default');
      await store.setWorkspacePath('default', folder);
    }
    await remote.setThreadRef('default', 'coder', 'existing-thread');
    Object.assign(t.api.Uri, {
      joinPath: (_base: unknown, ...parts: string[]) => ({ fsPath: join(...parts) }),
    });
    const { ChatViewProvider } = await loadHostModule<
      typeof import('../../../src/ui/chatViewProvider.ts')
    >(entry, t.api, modules);
    const make = (
      scope: typeof a,
      parent?: InstanceType<typeof ChatViewProvider>,
    ): InstanceType<typeof ChatViewProvider> => {
      const sessions = scope.id === a.id ? local : remote;
      let chat: InstanceType<typeof ChatViewProvider>;
      const orch = new Orchestration(
        t.agents,
        sessions,
        () => t.adapter,
        async () => [],
        undefined,
        {
          prepare: async (id) => ({ cwd: await chat.prepareWorkspace(id) }),
        },
      );
      const registry = {
        resolve: () => t.adapter,
        isConnected: () => true,
        ensureConnected: async () => t.adapter,
        quotaFor: () => ({ status: 'unavailable' }),
      };
      chat = new ChatViewProvider(
        { fsPath: t.dir } as never,
        t.accounts,
        t.agents,
        sessions,
        orch,
        registry as never,
        registry as never,
        registry as never,
        { get: () => 'default', update: async () => {} } as never,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        scope,
        parent,
        (target) => make(target, chat),
      );
      return chat;
    };
    const root = make(a);
    let receive!: (m: unknown) => void;
    const states: ChatRenderState[] = [];
    const sequences: number[] = [];
    root.resolveWebviewView({
      onDidDispose: () => {},
      webview: {
        asWebviewUri: (uri: unknown) => uri,
        onDidReceiveMessage: (handler: typeof receive) => {
          receive = handler;
        },
        postMessage: (msg: HostMessage) => {
          if (msg.type === 'state') {
            states.push(msg.state);
            sequences.push(msg.sequence!);
          }
        },
      },
    } as never);
    const wait = async (check: () => boolean) => {
      for (let i = 0; i < 200; i++) {
        if (check()) return;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      assert.fail(JSON.stringify({ warnings: t.warnings, last: states.at(-1) }));
    };
    await root.showHistory();
    const id = states.at(-1)?.sessions?.find((s) => s.workspace === other)?.previewId;
    assert.ok(id);
    const select = { type: 'openWorkspaceChat', previewId: id };
    receive(select);
    await wait(() => t.warnings.length === 1);
    assert.match(t.warnings[0].message, /Another VS Code window/);
    assert.equal(root.activeChat, root);
    occupied = false;
    receive(select);
    await wait(() => states.at(-1)?.workspaceId === b.id);
    assert.equal(states.at(-1)?.view, 'chat');
    assert.equal(states.at(-1)?.workspacePath, other);
    const submit = {
      type: 'submitPrompt',
      agentAlias: 'coder',
      sessionId: 'default',
      text: 'Continue here',
    };
    receive({ ...submit, text: 'stale' });
    receive({ ...submit, workspaceId: b.id });
    await wait(() => !!states.at(-1)?.history.some((h) => h.content === 'Hello from fake Codex'));
    assert.equal(t.adapter.calls.length, 1);
    assert.equal(t.adapter.calls[0].threadRef, 'existing-thread');
    assert.equal(t.adapter.calls[0].options?.cwd, other);
    assert.equal((await remote.get('default'))?.history[0].content, 'Continue here');
    assert.deepEqual((await local.get('default'))?.history, []);
    await root.activeChat.showHistory();
    const back = states.at(-1)?.sessions?.find((s) => s.workspace === t.repo)?.previewId;
    assert.ok(back);
    receive({ type: 'openWorkspaceChat', previewId: back, workspaceId: b.id });
    await wait(() => states.at(-1)?.workspacePath === t.repo);
    assert.equal(root.activeChat, root);
    assert.equal(t.diffCommands.length, 0);
    assert.ok(sequences.every((n, i) => !i || n > sequences[i - 1]));
  } finally {
    await rm(t.dir, { recursive: true, force: true });
  }
});
