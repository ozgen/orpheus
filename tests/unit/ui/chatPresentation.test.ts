import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import * as markdown from '../../../src/ui/markdownBrowser.ts';
import { renderChatHtml } from '../../../src/ui/chatWebviewHtml.ts';
import { testDocument, descendants } from '../../fixtures/webview/dom.ts';

const source = await readFile(new URL('../../../media/chat.js', import.meta.url), 'utf8');

test('inline approvals follow their own activity, use numbered native choices and retain independent identities', () => {
  const doc = testDocument();
  const previous = globalThis.document;
  globalThis.document = doc as unknown as Document;
  const messages: unknown[] = [];
  let receive!: (event: unknown) => void;
  try {
    runInNewContext(source, {
      document: doc,
      window: {
        addEventListener: (_name: string, handler: (event: unknown) => void) => {
          receive = handler;
        },
      },
      setInterval: () => 0,
      OrpheusMarkdown: markdown,
      acquireVsCodeApi: () => ({
        getState: () => ({}),
        setState() {},
        postMessage: (message: unknown) => messages.push(message),
      }),
    });
    const activity = (id: string) => ({
      type: 'activity',
      id,
      kind: 'commandExecution',
      title: 'Command',
      command: 'echo test',
      cwd: '/repo',
      status: 'inProgress',
      startedAt: Date.now() - 1500,
    });
    const state = {
      sessionId: 'session',
      accounts: [],
      agents: [{ id: 'agent', alias: 'coder', provider: 'codex' }],
      history: [
        { taskId: 'task', agentId: 'agent', role: 'user', content: 'Please run the checks' },
      ],
      busy: true,
      activeAlias: 'coder',
      view: 'chat',
      workspacePath: '/repo',
      workspaceLabel: 'Repo',
      tasks: [
        {
          id: 'task',
          agentId: 'agent',
          status: 'running',
          startedAt: new Date().toISOString(),
          responseParts: [activity('command-1'), activity('command-2')],
        },
      ],
      pendingApprovals: ['1', '2'].map((id) => ({
        requestId: `request-${id}`,
        sessionId: 'session',
        agentId: 'agent',
        agentAlias: 'coder',
        taskId: 'task',
        itemId: `command-${id}`,
        command: id === '1' ? `echo ${'long command argument '.repeat(20)}` : 'echo test',
        cwd: '/repo',
        options: [
          { id: 'accept', label: 'Allow once' },
          {
            id: 'rule',
            label: 'Allow & save rule',
            detailLabel: 'Proposed command rule',
            detail: JSON.stringify({ execpolicy_amendment: ['npm', 'test'] }),
          },
          { id: 'acceptForSession', label: 'Allow for session' },
          { id: 'decline', label: 'Deny' },
        ],
      })),
    };
    receive({ data: { type: 'state', state } });
    const history = doc.getElementById('history');
    const approvals = descendants(history, (node) => node.className === 'approval');
    assert.equal(approvals.length, 2);
    for (const approval of approvals) {
      const siblings = approval.parentElement!.children;
      assert.equal(siblings[siblings.indexOf(approval) - 1].className, 'execution-activity');
      assert.ok(approval.textContent.includes('@coder'));
      assert.ok(approval.textContent.includes('3. Allow for session'));
    }
    const longCommand = descendants(
      approvals[0],
      (node) => node.tagName === 'details' && node.firstElementChild.textContent === 'Command',
    )[0];
    assert.ok(longCommand);
    assert.equal(longCommand.open, false);
    descendants(longCommand, (node) => node.className.includes('copy-code'))[0].dispatch('click');
    assert.equal((messages.at(-1) as { text: string }).text, state.pendingApprovals[0].command);
    const secondButtons = descendants(approvals[1], (node) =>
      node.className.includes('approval-option'),
    );
    secondButtons[2].dispatch('click');
    assert.deepEqual(JSON.parse(JSON.stringify(messages.at(-1))), {
      type: 'resolveApproval',
      requestId: 'request-2',
      decision: 'acceptForSession',
    });
    const command = descendants(history, (node) => node.className === 'execution-activity')[0];
    command.open = true;
    command.dispatch('toggle');
    history.scrollHeight = 1000;
    history.clientHeight = 100;
    history.scrollTop = 25;
    state.tasks[0].responseParts[1] = { ...activity('command-2'), command: 'echo updated' };
    receive({ data: { type: 'state', state } });
    assert.equal(history.scrollTop, 25);
    assert.equal(command.open, true);
    assert.equal(descendants(history, (node) => node.className === 'approval')[0], approvals[0]);
    assert.equal(descendants(history, (node) => node.className === 'message user').length, 1);
  } finally {
    globalThis.document = previous;
  }
});

test('the chat shell retains CSP and uses local Markdown scripts without a top approval container', () => {
  const html = renderChatHtml({
    cssUri: 'local/chat.css',
    jsUri: 'local/chat.js',
    markdownUri: 'local/markdown.js',
    logoUri: 'local/logo.png',
    cspSource: 'local:',
  });
  assert.ok(html.includes("default-src 'none'"));
  assert.ok(html.includes('script-src local:'));
  assert.ok(!html.includes('unsafe-inline'));
  assert.ok(!html.includes('id="approvals"'));
  assert.ok(!html.includes('id="permission-status"'));
  assert.ok(html.includes('id="permissions"'));
  assert.ok(html.indexOf('id="agent-select"') < html.indexOf('id="permissions"'));
  assert.ok(html.indexOf('id="permissions"') < html.indexOf('id="model"'));
  assert.ok(html.indexOf('src="local/markdown.js"') < html.indexOf('src="local/chat.js"'));
});
