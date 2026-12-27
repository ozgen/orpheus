import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import * as markdown from '../../../src/ui/markdownBrowser.ts';
import { testDocument, descendants } from '../../fixtures/webview/dom.ts';
import type { ChatRenderState } from '../../../src/ui/chatProtocol.ts';

const source = await readFile(new URL('../../../media/chat.js', import.meta.url), 'utf8');

function mount(saved: Record<string, unknown> = {}) {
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
      getState: () => saved,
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
    assert.equal(descendants(copy, (node) => node.className.includes('icon-copy')).length, 1);
    assert.equal(copy.disabled, false);
    const pendingCount = ui.messages.length;
    copy.dispatch('click');
    assert.equal(ui.messages.length, pendingCount);
    ui.send({ type: 'clipboardResult', requestId: 'unknown', ok: true });
    assert.equal(descendants(copy, (node) => node.className.includes('icon-copy')).length, 1);
    ui.send({ type: 'clipboardResult', requestId: request.requestId, ok: true });
    assert.equal(descendants(copy, (node) => node.className.includes('icon-done')).length, 1);
    assert.equal(copy.attributes.get('aria-label'), 'Copied to clipboard');
    assert.equal(ui.doc.getElementById('clipboard-status').textContent, 'Copied to clipboard');
    ui.timers.at(-1)!();
    assert.equal(descendants(copy, (node) => node.className.includes('icon-copy')).length, 1);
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
    assert.equal(
      descendants(codeButtons.at(-1)!, (node) => node.className.includes('icon-copy')).length,
      1,
    );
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

test('provider file summaries stay collapsible, separate applied/pending/proposed patches and route recorded change identities', () => {
  const previous = globalThis.document;
  const ui = mount();
  globalThis.document = ui.doc as unknown as Document;
  try {
    const state: ChatRenderState = {
      sessionId: 'session',
      accounts: [],
      agents: [],
      pendingApprovals: [],
      view: 'chat',
      history: [
        {
          taskId: 'task',
          agentId: 'coder',
          role: 'assistant',
          timestamp: 'time',
          content: 'Suggested patch',
          responseParts: [
            {
              type: 'activity',
              id: 'apply',
              kind: 'fileChange',
              title: 'Change app.ts',
              status: 'completed',
              changes: [
                {
                  path: '/repo/app.ts',
                  kind: 'update',
                  diff: '@@ -1 +1 @@\n-old\n+new',
                  additions: 1,
                  deletions: 1,
                },
                { path: '/repo/gone.ts', kind: 'delete', diff: 'old', additions: 0, deletions: 1 },
              ],
            },
            {
              type: 'activity',
              id: 'pending',
              kind: 'fileChange',
              title: 'Change new.ts',
              status: 'inProgress',
              changes: [{ path: '/repo/new.ts', kind: 'add', diff: 'new' }],
            },
            { type: 'text', id: 'suggestion', text: '```diff\n@@ -1 +1 @@\n-old\n+proposal\n```' },
          ],
        },
      ],
    };
    ui.send({ type: 'state', state });
    const history = ui.doc.getElementById('history');
    const files = descendants(history, (node) => node.className === 'file-change');
    assert.equal(files.length, 3);
    assert.ok(files.every((node) => !node.open));
    assert.equal(files[0].firstElementChild?.textContent, 'app.ts +1 −1');
    assert.equal(files[0].firstElementChild?.title, '/repo/app.ts');
    assert.equal(descendants(files[2], (node) => node.className === 'change-additions').length, 0);
    assert.ok(history.textContent.includes('Applied · provider event'));
    assert.ok(history.textContent.includes('Pending · not confirmed applied'));
    assert.ok(history.textContent.includes('Proposed patch'));
    assert.equal(
      descendants(files[1], (node) => node.tagName === 'button' && node.textContent === 'Open file')
        .length,
      0,
    );
    const open = descendants(
      files[0],
      (node) => node.tagName === 'button' && node.textContent === 'Open file',
    )[0];
    open.dispatch('click');
    assert.equal(ui.messages.at(-1)?.reference, '/repo/app.ts:1');
    const diff = descendants(
      files[0],
      (node) => node.tagName === 'button' && node.textContent === 'Current Git diff',
    )[0];
    diff.dispatch('click');
    assert.equal(
      JSON.stringify(ui.messages.at(-1)),
      JSON.stringify({
        type: 'openChangeDiff',
        sessionId: 'session',
        taskId: 'task',
        activityId: 'apply',
        fileIndex: 0,
      }),
    );
    assert.ok(diff.title.includes('other existing changes'));
    const copy = descendants(files[1], (node) => node.className.includes('copy-code'))[0];
    copy.dispatch('click');
    assert.equal(ui.messages.at(-1)?.text, 'old');
    assert.ok(!ui.messages.some((message) => message.type === 'submitPrompt'));
  } finally {
    globalThis.document = previous;
  }
});

test('queue disclosure counts only pending prompts and routes accessible icon controls', () => {
  const previous = globalThis.document;
  const ui = mount();
  globalThis.document = ui.doc as unknown as Document;
  try {
    const task = (
      id: string,
      status: 'queued' | 'running' | 'dispatching' | 'failed',
      order: number,
    ) => ({
      id,
      agentId: 'a',
      description: 'Full prompt ' + id + ' '.repeat(2) + 'long text',
      status,
      queueOrder: order,
      startedAt: '2026-12-15',
      partialResult: '',
    });
    const state: ChatRenderState = {
      sessionId: 's',
      accounts: [],
      agents: [{ id: 'a', alias: 'coder', accountId: 'account', provider: 'codex' }],
      history: [],
      pendingApprovals: [],
      view: 'chat',
      busy: true,
      activeAlias: 'coder',
      tasks: [
        task('running', 'running', 1),
        task('pending', 'queued', 2),
        task('dispatch', 'dispatching', 3),
        task('failed', 'failed', 4),
      ],
    };
    ui.send({ type: 'state', state });
    assert.equal(ui.doc.getElementById('queue-items').hidden, true);
    assert.match(ui.doc.getElementById('queue-count').textContent, /1 pending/);
    const items = ui.doc.getElementById('queue-items');
    assert.equal(items.children.length, 3);
    assert.ok(!items.textContent.includes('Full prompt running'));
    assert.ok(!items.textContent.includes('Full prompt dispatch'));
    ui.doc.getElementById('queue-toggle').dispatch('click');
    assert.equal(items.hidden, false);
    assert.equal(ui.doc.getElementById('queue-toggle').attributes.get('aria-expanded'), 'true');
    const buttons = descendants(items, (n) => n.tagName === 'button');
    assert.ok(buttons.length > 0);
    for (const button of buttons) {
      assert.ok(button.title);
      assert.equal(button.attributes.get('aria-label'), button.title);
      assert.ok(button.className.split(' ').includes('quiet'));
      assert.ok(button.className.split(' ').includes('icon-button'));
    }
    buttons.find((b) => b.title === 'Edit queued prompt')!.dispatch('click');
    descendants(items, (n) => n.tagName === 'button' && n.textContent === 'Save')[0].dispatch(
      'click',
    );
    assert.ok(
      ui.messages.some(
        (m) =>
          m.type === 'queueAction' &&
          m.sessionId === 's' &&
          m.agentId === 'a' &&
          m.action === 'edit',
      ),
    );
    const pause = ui.doc.getElementById('queue-pause').children[0];
    assert.equal(pause.title, 'Pause queue');
    pause.dispatch('click');
    assert.ok(ui.messages.some((m) => m.action === 'pause'));
    assert.equal(ui.doc.getElementById('send').hidden, false);
    assert.equal(ui.doc.getElementById('stop').hidden, false);
    ui.send({ type: 'state', state: { ...state, queuePaused: { a: true } } });
    assert.equal(ui.doc.getElementById('queue-pause').children[0].title, 'Resume queue');
    assert.equal(ui.doc.getElementById('queue-items').hidden, false);
  } finally {
    globalThis.document = previous;
  }
});

test('queue arrows move pending IDs only and expose correct boundary states', () => {
  const previous = globalThis.document;
  const ui = mount();
  globalThis.document = ui.doc as unknown as Document;
  try {
    const task = (
      id: string,
      status: 'queued' | 'running' | 'cancelled' | 'completed',
      queueOrder: number,
    ) => ({
      id,
      status,
      queueOrder,
      agentId: 'a',
      description: id,
      startedAt: '2026-12-15',
      partialResult: '',
    });
    const state: ChatRenderState = {
      sessionId: 's',
      accounts: [],
      agents: [{ id: 'a', alias: 'coder', accountId: 'account', provider: 'codex' }],
      history: [],
      pendingApprovals: [],
      view: 'chat',
      tasks: [
        task('active', 'running', 1),
        task('first', 'queued', 2),
        task('cancelled', 'cancelled', 3),
        task('last', 'queued', 4),
        task('done', 'completed', 5),
      ],
    };
    ui.send({ type: 'state', state });
    const items = ui.doc.getElementById('queue-items');
    const ups = () => descendants(items, (n) => n.title === 'Move prompt up');
    const downs = () => descendants(items, (n) => n.title === 'Move prompt down');
    assert.deepEqual(
      ups().map((b) => b.disabled),
      [true, false],
    );
    assert.deepEqual(
      downs().map((b) => b.disabled),
      [false, true],
    );
    downs()[0].dispatch('click');
    const moved = ui.messages.find((m) => m.action === 'reorder')!;
    assert.deepEqual(Array.from(moved.ids as string[]), ['last', 'first']);
    assert.equal(moved.sessionId, 's');
    assert.equal(moved.agentId, 'a');
    ui.send({
      type: 'state',
      state: { ...state, tasks: [task('last', 'queued', 2), task('first', 'queued', 4)] },
    });
    assert.ok(items.children[0].textContent.startsWith('@coder · last'));
    ui.send({ type: 'state', state: { ...state, tasks: [task('only', 'queued', 2)] } });
    assert.equal(ups()[0].disabled, true);
    assert.equal(downs()[0].disabled, true);
  } finally {
    globalThis.document = previous;
  }
});

test('inline multiline editing preserves cancellation and composer draft and stops on claim', () => {
  const previous = globalThis.document;
  const ui = mount();
  globalThis.document = ui.doc as unknown as Document;
  try {
    const task = {
      id: 'q',
      agentId: 'a',
      description: 'Original\nprompt',
      status: 'queued' as const,
      queueOrder: 1,
      startedAt: '2026-12-15',
      partialResult: '',
    };
    const state: ChatRenderState = {
      sessionId: 's',
      accounts: [],
      agents: [{ id: 'a', alias: 'coder', accountId: 'account', provider: 'codex' }],
      history: [],
      pendingApprovals: [],
      view: 'chat',
      tasks: [task],
    };
    ui.send({ type: 'state', state });
    const items = ui.doc.getElementById('queue-items');
    const click = (label: string) =>
      descendants(
        items,
        (n) => n.tagName === 'button' && (n.title === label || n.textContent === label),
      )[0].dispatch('click');
    const composer = ui.doc.getElementById('prompt');
    composer.value = 'Independent composer draft';
    click('Edit queued prompt');
    let input = descendants(items, (n) => n.tagName === 'textarea')[0];
    assert.equal(input.value, 'Original\nprompt');
    input.value = 'Cancelled edits';
    input.dispatch('input');
    click('Cancel');
    assert.equal(ui.messages.filter((m) => m.action === 'edit').length, 0);
    assert.ok(items.textContent.includes('Original\nprompt'));
    assert.equal(composer.value, 'Independent composer draft');
    click('Edit queued prompt');
    input = descendants(items, (n) => n.tagName === 'textarea')[0];
    input.value = 'Replacement\nsecond line';
    input.dispatch('input');
    ui.send({ type: 'state', state: { ...state, warning: 'Unrelated refresh' } });
    assert.equal(
      descendants(items, (n) => n.tagName === 'textarea')[0].value,
      'Replacement\nsecond line',
    );
    click('Save');
    assert.equal(ui.messages.find((m) => m.action === 'edit')?.text, 'Replacement\nsecond line');
    assert.equal(composer.value, 'Independent composer draft');
    ui.send({
      type: 'state',
      state: { ...state, tasks: [{ ...task, description: 'Replacement\nsecond line' }] },
    });
    assert.equal(descendants(items, (n) => n.tagName === 'textarea').length, 0);
    click('Edit queued prompt');
    const staleSave = descendants(
      items,
      (n) => n.tagName === 'button' && n.textContent === 'Save',
    )[0];
    ui.send({ type: 'state', state: { ...state, tasks: [{ ...task, status: 'dispatching' }] } });
    staleSave.dispatch('click');
    assert.equal(ui.messages.filter((m) => m.action === 'edit').length, 1);
    assert.equal(descendants(items, (n) => n.tagName === 'textarea').length, 0);
  } finally {
    globalThis.document = previous;
  }
});

test('Steer now targets any queued item and is disabled without a compatible turn', () => {
  const previous = globalThis.document;
  const ui = mount();
  globalThis.document = ui.doc as unknown as Document;
  try {
    const task = (id: string, order: number) => ({
      id,
      agentId: 'a',
      description: id,
      status: 'queued' as const,
      queueOrder: order,
      startedAt: '2026-12-15',
      partialResult: '',
    });
    const state: ChatRenderState = {
      sessionId: 's',
      accounts: [],
      agents: [{ id: 'a', alias: 'coder', accountId: 'account', provider: 'codex' }],
      history: [],
      pendingApprovals: [],
      view: 'chat',
      tasks: [task('first', 1), task('last', 2)],
      canSteer: true,
      activeTaskId: 'active',
      activeTurnId: 'turn',
    };
    ui.send({ type: 'state', state });
    const items = ui.doc.getElementById('queue-items');
    const buttons = () => descendants(items, (n) => n.title === 'Steer now');
    assert.deepEqual(
      buttons().map((b) => b.disabled),
      [false, false],
    );
    ui.send({
      type: 'state',
      state: {
        ...state,
        tasks: [task('first', 1), { ...task('last', 2), returnThreadRef: 'source-thread' }],
      },
    });
    const guarded = descendants(items, (n) => n.title === 'Discussion requires a separate turn');
    assert.equal(guarded.length, 1);
    assert.equal(guarded[0].disabled, true);
    ui.send({ type: 'state', state });
    buttons()[1].dispatch('click');
    const message = ui.messages.find((m) => m.action === 'steer')!;
    assert.deepEqual(Array.from(message.ids as string[]), ['last']);
    assert.equal(message.sessionId, 's');
    assert.equal(message.agentId, 'a');
    assert.equal(message.taskId, 'active');
    assert.equal(message.turnId, 'turn');
    ui.send({
      type: 'state',
      state: {
        ...state,
        tasks: [
          task('first', 1),
          { ...task('last', 2), steering: { state: 'pending', taskId: 'active', turnId: 'turn' } },
        ],
      },
    });
    assert.ok(items.textContent.includes('Steering…'));
    assert.equal(buttons().length, 1);
    ui.send({ type: 'state', state: { ...state, canSteer: false } });
    assert.ok(buttons().every((b) => b.disabled));
    ui.send({
      type: 'state',
      state: {
        ...state,
        tasks: [
          task('first', 1),
          {
            ...task('last', 2),
            status: 'completed',
            steering: { state: 'accepted', taskId: 'active', turnId: 'turn' },
          },
        ],
      },
    });
    assert.equal(buttons().length, 1);
    assert.match(ui.doc.getElementById('queue-count').textContent, /1 pending/);
  } finally {
    globalThis.document = previous;
  }
});

test('Codex IDE modifier shortcut inverts one submission without changing the selected mode', () => {
  const previous = globalThis.document;
  const ui = mount();
  globalThis.document = ui.doc as unknown as Document;
  try {
    ui.send({
      type: 'state',
      state: {
        sessionId: 's',
        accounts: [],
        agents: [{ id: 'a', alias: 'coder', accountId: 'acct', provider: 'codex' }],
        history: [],
        pendingApprovals: [],
        view: 'chat',
        busy: true,
        activeTaskId: 'active',
        activeTurnId: 'turn',
      },
    });
    const prompt = ui.doc.getElementById('prompt'),
      mode = ui.doc.getElementById('submit-mode');
    const key = (metaKey: boolean, ctrlKey: boolean) =>
      prompt.listeners.get('keydown')![0]({
        key: 'Enter',
        shiftKey: true,
        metaKey,
        ctrlKey,
        isComposing: false,
        preventDefault() {},
        target: prompt,
      } as never);
    prompt.value = 'Steer once';
    mode.value = 'queue';
    key(true, false);
    let sent = ui.messages.filter((m) => m.type === 'submitPrompt').at(-1)!;
    assert.equal(sent.mode, 'steer');
    assert.equal(mode.value, 'queue');
    assert.equal(sent.taskId, 'active');
    assert.equal(sent.turnId, 'turn');
    ui.send({ type: 'promptAccepted', requestId: sent.requestId });
    prompt.value = 'Queue once';
    mode.value = 'steer';
    key(false, true);
    sent = ui.messages.filter((m) => m.type === 'submitPrompt').at(-1)!;
    assert.equal(sent.mode, 'queue');
    assert.equal(mode.value, 'steer');
    ui.send({ type: 'promptAccepted', requestId: sent.requestId });
    prompt.value = 'IME draft';
    prompt.listeners.get('keydown')![0]({
      key: 'Enter',
      shiftKey: true,
      metaKey: true,
      isComposing: true,
      preventDefault() {},
      target: prompt,
    } as never);
    assert.equal(ui.messages.filter((m) => m.type === 'submitPrompt').length, 2);
  } finally {
    globalThis.document = previous;
  }
});

test('Codex-style keyboard queue reordering commits on Space and cancels on Escape', () => {
  const previous = globalThis.document;
  const ui = mount();
  globalThis.document = ui.doc as unknown as Document;
  try {
    const state: ChatRenderState = {
      sessionId: 's',
      accounts: [],
      agents: [{ id: 'a', alias: 'coder', accountId: 'acct', provider: 'codex' }],
      history: [],
      pendingApprovals: [],
      view: 'chat',
      tasks: ['one', 'two'].map((id, i) => ({
        id,
        agentId: 'a',
        description: id,
        status: 'queued',
        queueOrder: i + 1,
        startedAt: '2026-12-15',
        partialResult: '',
      })),
    };
    ui.send({ type: 'state', state });
    const items = ui.doc.getElementById('queue-items');
    const grips = descendants(items, (n) => n.className.includes('queue-grip'));
    const key = (k: string) =>
      grips[0].listeners.get('keydown')![0]({
        key: k,
        preventDefault() {},
        target: grips[0],
      } as never);
    key(' ');
    key('ArrowDown');
    assert.ok(items.children[0].textContent.startsWith('@coder · two'));
    key('Escape');
    assert.ok(items.children[0].textContent.startsWith('@coder · one'));
    assert.equal(ui.messages.filter((m) => m.action === 'reorder').length, 0);
    key(' ');
    key('ArrowDown');
    key(' ');
    const message = ui.messages.find((m) => m.action === 'reorder')!;
    assert.deepEqual(Array.from(message.ids as string[]), ['two', 'one']);
    assert.equal(message.agentId, 'a');
    assert.equal(message.sessionId, 's');
    grips[0].listeners.get('dragstart')![0]({
      preventDefault() {},
      target: grips[0],
      dataTransfer: { setData() {} },
    } as never);
    const target = items.children.find((n) =>
      n.textContent.startsWith('@coder · two'),
    ) as unknown as {
      ondrop: (event: { preventDefault(): void }) => void;
    };
    target.ondrop({ preventDefault() {} });
    assert.deepEqual(
      Array.from(ui.messages.filter((m) => m.action === 'reorder').at(-1)!.ids as string[]),
      ['two', 'one'],
    );
    assert.equal(descendants(items, (n) => n.tagName === 'details').length, 2);
    assert.equal(descendants(items, (n) => n.title === 'Queued message actions').length, 2);
  } finally {
    globalThis.document = previous;
  }
});

test('composer grows for multiline drafts and keeps queue outside the input container', async () => {
  const ui = mount();
  const prompt = ui.doc.getElementById('prompt');
  prompt.scrollHeight = 180;
  prompt.value = 'first\nsecond\nthird';
  prompt.dispatch('input');
  assert.equal(prompt.style.height, '180px');
  prompt.scrollHeight = 500;
  prompt.dispatch('input');
  assert.equal(prompt.style.height, '240px');
  assert.equal(prompt.value, 'first\nsecond\nthird');
  const html = await readFile(
    new URL('../../../src/ui/chatWebviewHtml.ts', import.meta.url),
    'utf8',
  );
  assert.ok(html.indexOf('id="prompt-queue"') < html.indexOf('id="composer"'));
  assert.ok(!html.includes('id="composer-options"'));
  assert.match(html, /id="reasoning"/);
  assert.match(html, /id="prompt" rows="3"/);
});

test('idle agents hide follow-up mode, expose Run now and keep independent Stop targets', () => {
  const previous = globalThis.document;
  const ui = mount();
  globalThis.document = ui.doc as unknown as Document;
  try {
    const agents = [
      { id: 'a', alias: 'coder', accountId: 'account', provider: 'codex' as const },
      { id: 'b', alias: 'rev', accountId: 'account', provider: 'codex' as const },
    ];
    const state: ChatRenderState = {
      sessionId: 's',
      accounts: [],
      agents,
      history: [],
      pendingApprovals: [],
      view: 'chat',
      agentExecution: { a: { taskId: 'running', turnId: 'native', canSteer: true } },
      activeAgentId: 'a',
      busy: true,
      tasks: [
        {
          id: 'running',
          agentId: 'a',
          agentAlias: 'coder',
          description: 'work',
          status: 'running',
          partialResult: '',
          startedAt: '2026-12-16',
        },
        ...['one', 'two'].map((id, i) => ({
          id,
          agentId: 'b',
          description: id,
          status: 'queued' as const,
          partialResult: '',
          queueOrder: i + 1,
          startedAt: '2026-12-16',
        })),
      ],
    };
    ui.send({ type: 'state', state });
    const prompt = ui.doc.getElementById('prompt');
    const mode = ui.doc.getElementById('submit-mode');
    mode.value = 'steer';
    prompt.value = '@rev independent';
    ui.doc.getElementById('send').dispatch('click');
    const submission = ui.messages.at(-1)!;
    assert.equal(submission.agentId, 'b');
    assert.equal(submission.mode, 'queue');
    assert.equal(submission.taskId, undefined);
    assert.equal(submission.turnId, undefined);
    ui.send({ type: 'promptAccepted', requestId: submission.requestId });
    const selector = ui.doc.getElementById('agent-select');
    selector.value = 'rev';
    selector.dispatch('change');
    assert.equal(ui.doc.getElementById('submit-mode').hidden, true);
    assert.equal(ui.doc.getElementById('stop').hidden, true);
    assert.match(ui.doc.getElementById('agent-status').textContent, /Available/);
    const items = ui.doc.getElementById('queue-items');
    const run = descendants(items, (node) => node.title === 'Run now');
    assert.equal(run.length, 2);
    assert.equal(run[1].hidden, false);
    ui.send({
      type: 'state',
      state: {
        ...state,
        agents: [agents[0], { ...agents[1], executionBlockedReason: 'Provider unavailable' }],
      },
    });
    const blocked = descendants(items, (node) => node.title === 'Run now');
    assert.equal(blocked.length, 2);
    assert.ok(blocked.every((button) => button.disabled));
    ui.send({ type: 'state', state });
    const restored = descendants(items, (node) => node.title === 'Run now');
    assert.equal(restored[1].disabled, false);
    restored[1].dispatch('click');
    const action = ui.messages.at(-1)!;
    assert.equal(action.action, 'run');
    assert.equal(action.agentId, 'b');
    assert.deepEqual(Array.from(action.ids as string[]), ['two']);
    const front = descendants(items, (node) => node.title === 'Move to front');
    assert.equal(front[0].disabled, true);
    front[1].dispatch('click');
    assert.deepEqual(Array.from(ui.messages.at(-1)!.ids as string[]), ['two', 'one']);
    const independentStop = descendants(
      ui.doc.getElementById('history'),
      (node) => node.title === 'Stop @coder',
    );
    assert.ok(independentStop.length);
    independentStop[0].dispatch('click');
    assert.equal(ui.messages.at(-1)?.agentId, 'a');
    assert.equal(ui.messages.at(-1)?.taskId, 'running');
  } finally {
    globalThis.document = previous;
  }
});

test('stream updates preserve the open agent picker, menu, selection and composer size', () => {
  const previous = globalThis.document;
  const ui = mount();
  globalThis.document = ui.doc as unknown as Document;
  try {
    const state: ChatRenderState = {
      sessionId: 's',
      accounts: [],
      agents: [
        { id: 'a', alias: 'coder', accountId: 'account', provider: 'codex' },
        { id: 'b', alias: 'rev', accountId: 'account', provider: 'codex' },
      ],
      history: [],
      pendingApprovals: [],
      view: 'chat',
      agentExecution: { a: { taskId: 'active', turnId: 'turn', canSteer: true } },
    };
    ui.send({ type: 'state', state });
    const select = ui.doc.getElementById('agent-select');
    const option = select.children[1];
    const focused = Object.assign(ui.doc, { activeElement: select as typeof select | null });
    const modelControl = ui.doc.getElementById('model');
    const prompt = ui.doc.getElementById('prompt');
    prompt.style.height = '180px';
    for (let i = 0; i < 30; i++)
      ui.send({
        type: 'state',
        state: { ...state, streaming: { agentAlias: 'coder', partialText: 'x'.repeat(i) } },
      });
    assert.equal(select.children[1], option);
    assert.equal(focused.activeElement, select);
    select.value = 'rev';
    select.dispatch('change');
    assert.equal(ui.doc.getElementById('send').textContent, '↑');
    assert.equal(ui.doc.getElementById('model').disabled, false);
    ui.send({ type: 'state', state });
    assert.equal(select.value, 'rev');
    assert.equal(select.children[1], option);
    assert.equal(ui.doc.getElementById('model'), modelControl);
    assert.equal(prompt.style.height, '180px');
    focused.activeElement = null;
    select.dispatch('blur');
    assert.equal(select.value, 'rev');
  } finally {
    globalThis.document = previous;
  }
});

test('working agents select Queue or Steer with one Send and retain rejected instructions', () => {
  const previous = globalThis.document;
  const ui = mount();
  globalThis.document = ui.doc as unknown as Document;
  try {
    const state: ChatRenderState = {
      sessionId: 's',
      accounts: [],
      agents: [{ id: 'a', alias: 'coder', accountId: 'account', provider: 'codex' }],
      history: [],
      pendingApprovals: [],
      view: 'chat',
      defaultSubmitMode: 'queue',
      agentExecution: { a: { taskId: 'active', turnId: 'native', canSteer: true } },
    };
    ui.send({ type: 'state', state });
    assert.equal(ui.doc.getElementById('send').textContent, '↑');
    assert.equal(ui.doc.getElementById('submit-mode').hidden, false);
    ui.doc.getElementById('submit-mode').value = 'steer';
    ui.doc.getElementById('submit-mode').dispatch('change');
    const prompt = ui.doc.getElementById('prompt');
    prompt.value = 'Also analyze security vulnerabilities';
    ui.doc.getElementById('send').dispatch('click');
    const message = ui.messages.at(-1)!;
    assert.equal(message.mode, 'steer');
    assert.equal(message.agentId, 'a');
    assert.equal(message.taskId, 'active');
    assert.equal(message.turnId, 'native');
    ui.send({ type: 'state', state: { ...state, error: 'Native turn rejected steering' } });
    assert.equal(prompt.value, 'Also analyze security vulnerabilities');
    ui.send({ type: 'state', state: { ...state, defaultSubmitMode: 'steer' } });
    assert.equal(ui.doc.getElementById('send').dataset.mode, 'steer');

    ui.send({
      type: 'state',
      state: {
        ...state,
        agentExecution: {},
        history: [
          {
            agentId: 'a',
            taskId: 'active',
            role: 'user',
            content: 'Also analyze security vulnerabilities',
            timestamp: 'now',
            steered: true,
          },
        ],
      },
    });
    assert.equal(ui.doc.getElementById('send').textContent, '↑');
    assert.equal(ui.doc.getElementById('submit-mode').hidden, true);
    assert.ok(ui.doc.getElementById('history').textContent.includes('You · Steered @coder'));
  } finally {
    globalThis.document = previous;
  }
});

test('Copilot composer presents tool approvals without claiming a Codex sandbox', () => {
  const previous = globalThis.document;
  const ui = mount();
  globalThis.document = ui.doc as unknown as Document;
  try {
    ui.send({
      type: 'state',
      state: {
        sessionId: 's',
        accounts: [],
        agents: [{ id: 'cp', alias: 'reviewer', accountId: 'cp-account', provider: 'copilot' }],
        history: [],
        pendingApprovals: [],
        view: 'chat',
      },
    });
    assert.equal(ui.doc.getElementById('permission-label').textContent, 'Tool approvals');
    assert.match(ui.doc.getElementById('permissions').title, /no OS sandbox guarantee/);
    assert.equal(ui.doc.getElementById('permissions').disabled, false);
    ui.doc.getElementById('permissions').dispatch('click');
    assert.equal(ui.messages.at(-1)?.type, 'configurePermissions');
    assert.equal(ui.messages.at(-1)?.agentAlias, 'reviewer');
  } finally {
    globalThis.document = previous;
  }
});

for (const provider of ['antigravity', 'claude', 'copilot'] as const)
  test(
    provider +
      ' hides unsupported steering and queues follow-ups despite a global Steer preference',
    () => {
      const previous = globalThis.document;
      const ui = mount();
      globalThis.document = ui.doc as unknown as Document;
      try {
        const state: ChatRenderState = {
          sessionId: 's',
          accounts: [],
          agents: [{ id: 'g', alias: 'gem', accountId: 'google', provider }],
          antigravityAvailable: true,
          claudeAvailable: true,
          history: [],
          pendingApprovals: [],
          view: 'chat',
          defaultSubmitMode: 'steer',
          agentExecution: { g: { taskId: 'active', canSteer: false } },
          tasks: [
            {
              id: 'queued',
              agentId: 'g',
              description: 'Later question',
              status: 'queued',
              queueOrder: 1,
              startedAt: '2026-12-17',
              partialResult: '',
            },
          ],
        };
        ui.send({ type: 'state', state });
        assert.equal(ui.doc.getElementById('submit-mode').hidden, true);
        assert.equal(ui.doc.getElementById('send').disabled, false);
        assert.equal(ui.doc.getElementById('send').dataset.mode, 'queue');
        assert.match(ui.doc.getElementById('send').title, /Queue: run after/);
        assert.doesNotMatch(ui.doc.getElementById('send').title, /other action/);
        const steer = descendants(
          ui.doc.getElementById('queue-items'),
          (node) => node.title === 'Steer now',
        )[0];
        assert.equal(steer.hidden, true);
        const prompt = ui.doc.getElementById('prompt');
        prompt.value = 'Follow up after this turn';
        ui.doc.getElementById('send').dispatch('click');
        const request = ui.messages.at(-1)!;
        assert.equal(request.type, 'submitPrompt');
        assert.equal(request.mode, 'queue');
        ui.send({ type: 'promptAccepted', requestId: request.requestId });
        prompt.value = 'Keep this draft';
        prompt.listeners.get('keydown')![0]({
          key: 'Enter',
          metaKey: true,
          shiftKey: true,
          isComposing: false,
          preventDefault() {},
        } as never);
        assert.equal(prompt.value, 'Keep this draft');
        assert.match(ui.doc.getElementById('error').textContent, /steering is not verified/);
        assert.equal(ui.messages.filter((message) => message.type === 'submitPrompt').length, 1);
      } finally {
        globalThis.document = previous;
      }
    },
  );

test('dollar completion previews personal skills and sends a selected skill to any provider without changing @ mentions', () => {
  const previous = globalThis.document;
  const ui = mount();
  globalThis.document = ui.doc as unknown as Document;
  try {
    const agents = ['codex', 'copilot', 'claude', 'antigravity'].map((provider, i) => ({
      id: 'agent' + i,
      alias: 'alias' + i,
      accountId: 'account' + i,
      provider,
    }));
    ui.send({
      type: 'state',
      state: {
        sessionId: 'test',
        agents,
        accounts: [],
        history: [],
        view: 'chat',
        pendingApprovals: [],
        claudeAvailable: true,
        antigravityAvailable: true,
      },
    });
    const prompt = ui.doc.getElementById('prompt'),
      menu = ui.doc.getElementById('mentions'),
      skills = ui.doc.getElementById('selected-skills');
    const input = (value: string) => {
      prompt.value = value;
      prompt.selectionStart = value.length;
      prompt.dispatch('input');
    };
    const key = (key: string) =>
      prompt.listeners.get('keydown')![0]({ key, preventDefault() {}, target: prompt } as never);
    const catalog = [
      { name: 'review-it', digest: 'abc', description: '<img> Check changes' },
      { name: 'teach-it', digest: 'def', description: 'Explain' },
    ];
    input('@ali');
    assert.equal(menu.children.length, 4);
    key('Escape');
    input('$rev');
    key('Escape');
    ui.send({ type: 'skillList', skills: catalog });
    assert.equal(menu.hidden, true);
    input('cost $20 today');
    assert.equal(menu.hidden, true);
    for (const [i, agent] of agents.entries()) {
      const select = ui.doc.getElementById('agent-select');
      select.value = agent.alias;
      select.dispatch('change');
      input('$rev');
      assert.equal(ui.messages.at(-1)?.type, 'listSkills');
      ui.send({ type: 'skillList', skills: catalog });
      assert.equal(menu.children.length, 1);
      assert.match(menu.textContent, /review-it.*Check changes/);
      if (i === 0) menu.children[0].dispatch('mousedown');
      else key('Tab');
      assert.equal(prompt.value, '$review-it ');
      assert.equal(skills.hidden, false);
      const details = skills.children[0].children[0];
      details.open = true;
      details.dispatch('toggle');
      assert.equal(ui.messages.at(-1)?.type, 'previewSkill');
      ui.send({
        type: 'skillPreview',
        name: 'review-it',
        digest: 'abc',
        instructions: 'Check <script> tags',
      });
      assert.match(skills.textContent, /Check <script> tags/);
      input('$review-it my request');
      ui.doc.getElementById('send').dispatch('click');
      const message = ui.messages.at(-1)!;
      assert.equal(message.type, 'submitPrompt');
      assert.equal(message.skillAccountId, agent.accountId);
      assert.equal(message.agentId, agent.id);
      assert.equal(message.mode, 'queue');
      assert.equal(JSON.stringify(message.skills), '[{"name":"review-it","digest":"abc"}]');
      ui.send({ type: 'promptAccepted', requestId: message.requestId });
      assert.equal(skills.hidden, true);
    }
    input('$');
    ui.send({ type: 'skillList', skills: catalog });
    key('ArrowDown');
    key('Enter');
    assert.equal(prompt.value, '$teach-it ');
    input('ordinary prompt');
    assert.equal(skills.hidden, true);
  } finally {
    globalThis.document = previous;
  }
});

test('restored skill choices belong to their original draft session and can be removed', () => {
  const previous = globalThis.document;
  try {
    for (const sessionId of ['draft', 'different']) {
      const ui = mount({
        draft: '$review-it check',
        sessionId: 'draft',
        skills: [{ name: 'review-it', digest: 'abc' }],
      });
      globalThis.document = ui.doc as unknown as Document;
      ui.send({
        type: 'state',
        state: {
          sessionId,
          accounts: [],
          agents: [],
          history: [],
          view: 'chat',
          pendingApprovals: [],
        },
      });
      const skills = ui.doc.getElementById('selected-skills');
      assert.equal(skills.hidden, sessionId !== 'draft');
      if (sessionId === 'draft') {
        descendants(skills, (n) => n.title === 'Remove $review-it')[0].dispatch('click');
        assert.equal(skills.hidden, true);
        assert.equal(ui.doc.getElementById('prompt').value, 'check');
      }
    }
  } finally {
    globalThis.document = previous;
  }
});

test('chat distinguishes attached skills from plain tokens and opens the Claude tool input for review', () => {
  const previous = globalThis.document;
  const ui = mount();
  globalThis.document = ui.doc as unknown as Document;
  try {
    const state: ChatRenderState = {
      sessionId: 'session',
      accounts: [],
      view: 'chat',
      claudeAvailable: true,
      agents: [{ id: 'a', alias: 'cla', provider: 'claude', accountId: 'account' }],
      history: [
        {
          taskId: 'task',
          agentId: 'a',
          role: 'user',
          content: '$document-it record',
          timestamp: 'time',
        },
      ],
      tasks: [
        {
          id: 'task',
          agentId: 'a',
          description: '$document-it record',
          startedAt: 'time',
          status: 'running',
          partialResult: '',
        },
      ],
      pendingApprovals: [],
    };
    ui.send({ type: 'state', state });
    const history = ui.doc.getElementById('history');
    assert.doesNotMatch(history.textContent, /Attached/);
    state.tasks![0].skills = [{ name: 'document-it', instructions: 'private body' }];
    state.pendingApprovals = [
      {
        requestId: 'approval',
        accountId: 'account',
        sessionId: 'session',
        agentId: 'a',
        taskId: 'task',
        method: 'claude/can_use_tool',
        summary: 'Write',
        context: { input: { file_path: 'decision.md', content: '<script>example</script>' } },
      },
    ];
    ui.send({ type: 'state', state });
    assert.match(history.textContent, /You · Attached to @cla · \$document-it/);
    assert.doesNotMatch(history.textContent, /private body/);
    const card = descendants(history, (node) => node.className === 'approval')[0];
    assert.match(card.textContent, /Write/);
    assert.match(card.textContent, /decision.md/);
    assert.match(card.textContent, /<script>example<\/script>/);
    assert.ok(
      descendants(card, (node) => node.open === true && node.textContent.includes('Tool input'))
        .length,
    );
  } finally {
    globalThis.document = previous;
  }
});
