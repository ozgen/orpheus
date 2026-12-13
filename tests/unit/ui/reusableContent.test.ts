import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import * as markdown from '../../../src/ui/markdownBrowser.ts';
import { testDocument, descendants } from '../../fixtures/webview/dom.ts';
import type { ChatRenderState } from '../../../src/ui/chatProtocol.ts';

const source = await readFile(new URL('../../../media/chat.js', import.meta.url), 'utf8');

function mount() {
  const doc = testDocument();
  const messages: Record<string, unknown>[] = [];
  const timers: (() => void)[] = [];
  let receive!: (event: unknown) => void;
  runInNewContext(source, {
    document: doc,
    window: {
      addEventListener: (_name: string, handler: (event: unknown) => void) => {
        receive = handler;
      },
    },
    setInterval: () => 0,
    setTimeout: (callback: () => void) => {
      timers.push(callback);
      return timers.length;
    },
    clearTimeout() {},
    OrpheusMarkdown: markdown,
    acquireVsCodeApi: () => ({
      getState: () => ({}),
      setState() {},
      postMessage: (message: Record<string, unknown>) => messages.push(message),
    }),
  });
  return { doc, messages, timers, send: (value: unknown) => receive({ data: value }) };
}

test('completed responses copy original Markdown while all fenced block types copy raw content and confirm only after acknowledgement', () => {
  const previous = globalThis.document;
  const ui = mount();
  globalThis.document = ui.doc as unknown as Document;
  const original =
    '## Changes\n\n[source](/repo/app.ts:42)\n\n```text\nfix: repair parsing\n```\n\n```sh\nnpm test\n```\n\n```json\n{"enabled":true}\n```\n\n```md\n# Documentation\n```';
  try {
    const state: ChatRenderState = {
      sessionId: 'session',
      accounts: [],
      agents: [{ id: 'a', alias: 'coder', accountId: 'account', provider: 'codex' }],
      pendingApprovals: [],
      view: 'chat',
      history: [{ agentId: 'a', role: 'assistant', content: original, timestamp: 'time' }],
    };
    ui.send({ type: 'state', state });
    const history = ui.doc.getElementById('history');
    const copy = descendants(history, (node) => node.className.includes('copy-response'))[0];
    assert.equal(copy.tagName, 'button');
    assert.equal(copy.attributes.get('aria-label'), 'Copy response as Markdown');
    copy.dispatch('click');
    const request = ui.messages.at(-1)!;
    assert.equal(request.type, 'copyResponse');
    assert.equal(request.text, original);
    assert.equal(copy.textContent, 'Copy response');
    assert.equal(copy.disabled, false);
    const pendingCount = ui.messages.length;
    copy.dispatch('click');
    assert.equal(ui.messages.length, pendingCount);
    ui.send({ type: 'clipboardResult', requestId: 'unknown', ok: true });
    assert.equal(copy.textContent, 'Copy response');
    ui.send({ type: 'clipboardResult', requestId: request.requestId, ok: true });
    assert.equal(copy.textContent, 'Copied');
    assert.equal(ui.doc.getElementById('clipboard-status').textContent, 'Copied to clipboard');
    ui.timers.at(-1)!();
    assert.equal(copy.textContent, 'Copy response');
    const codeButtons = descendants(history, (node) => node.className.includes('copy-code'));
    assert.equal(codeButtons.length, 4);
    const expected = ['fix: repair parsing', 'npm test', '{"enabled":true}', '# Documentation'];
    for (const [index, button] of codeButtons.entries()) {
      assert.equal(button.title, 'Copy code to clipboard');
      button.dispatch('click');
      assert.equal(ui.messages.at(-1)?.type, 'copyCode');
      assert.equal(ui.messages.at(-1)?.text, expected[index]);
    }
    const failed = ui.messages.at(-1)!;
    ui.send({ type: 'clipboardResult', requestId: failed.requestId, ok: false });
    assert.equal(codeButtons.at(-1)?.textContent, 'Copy');
    assert.equal(
      ui.doc.getElementById('clipboard-status').textContent,
      'Could not copy to clipboard',
    );
    assert.equal(descendants(history, (node) => node.tagName === 'a').length, 1);
    assert.ok(!ui.messages.some((message) => message.type === 'submitPrompt'));
  } finally {
    globalThis.document = previous;
  }
});

test('agent selection updates the shield, completed activity groups collapse and pending approvals remain outside groups', () => {
  const previous = globalThis.document;
  const ui = mount();
  globalThis.document = ui.doc as unknown as Document;
  try {
    const state: ChatRenderState = {
      sessionId: 'session',
      accounts: [],
      agents: [
        {
          id: 'a',
          alias: 'coder',
          accountId: 'account',
          provider: 'codex',
          permissionMode: 'workspaceWrite',
          approvalPolicy: 'never',
          permissionsOverridden: true,
        },
        {
          id: 'b',
          alias: 'reviewer',
          accountId: 'account',
          provider: 'codex',
          permissionMode: 'readOnly',
          approvalPolicy: 'on-request',
        },
      ],
      pendingApprovals: [],
      view: 'chat',
      history: [
        {
          taskId: 'task',
          agentId: 'a',
          role: 'assistant',
          content: 'Done',
          timestamp: 'time',
          responseParts: [
            {
              type: 'activity',
              id: 'one',
              title: 'Read app.ts',
              kind: 'commandExecution',
              status: 'completed',
              durationMs: 200,
            },
            {
              type: 'activity',
              id: 'two',
              title: 'Read test.ts',
              kind: 'commandExecution',
              status: 'completed',
              durationMs: 300,
            },
            { type: 'text', id: 'message', text: 'Done' },
          ],
        },
      ],
    };
    ui.send({ type: 'state', state });
    assert.equal(ui.doc.getElementById('permission-label').textContent, 'Workspace');
    assert.ok(ui.doc.getElementById('permissions').title.includes('This conversation'));
    const selector = ui.doc.getElementById('agent-select');
    selector.value = 'reviewer';
    selector.dispatch('change');
    assert.equal(ui.doc.getElementById('permission-label').textContent, 'Read-only');
    assert.ok(ui.doc.getElementById('permissions').title.includes('Agent defaults'));
    ui.doc.getElementById('permissions').dispatch('click');
    assert.equal(ui.messages.at(-1)?.agentAlias, 'reviewer');
    const groups = descendants(
      ui.doc.getElementById('history'),
      (node) => node.className === 'activity-group',
    );
    assert.equal(groups.length, 1);
    assert.equal(groups[0].open, false);
    assert.equal(
      descendants(ui.doc.getElementById('history'), (node) => !!node.dataset.elapsedStart).length,
      0,
    );
    state.pendingApprovals = [
      {
        requestId: 'approval',
        accountId: 'account',
        sessionId: 'session',
        agentId: 'a',
        taskId: 'task',
        itemId: 'two',
        method: 'item/commandExecution/requestApproval',
        summary: 'Run checks',
        options: [{ id: 'accept', label: 'Allow once' }],
      },
    ];
    ui.send({ type: 'state', state });
    const approval = descendants(
      ui.doc.getElementById('history'),
      (node) => node.className === 'approval',
    )[0];
    assert.equal(approval.parentElement?.className, 'message-body');
    assert.equal(
      approval.parentElement?.children[approval.parentElement.children.indexOf(approval) - 1]
        .className,
      'execution-activity',
    );
  } finally {
    globalThis.document = previous;
  }
});
