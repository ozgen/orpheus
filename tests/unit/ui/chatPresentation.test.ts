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
    const jump = doc.getElementById('jump-request');
    assert.equal(jump.hidden, false);
    assert.match(jump.textContent, /2 pending/);
    const beforeJump = messages.length;
    jump.dispatch('click');
    jump.dispatch('click');
    assert.equal(messages.length, beforeJump);
    assert.ok(approvals.every((a) => Reflect.get(a, 'tabIndex') === -1));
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
    history.scrollTop = 860;
    history.dispatch('scroll');
    receive({ data: { type: 'state', state } });
    assert.equal(history.scrollTop, 860);
    const latest = doc.getElementById('jump-latest');
    assert.equal(latest.hidden, false);
    latest.dispatch('click');
    assert.equal(latest.hidden, true);
    history.scrollTop = 25;
    state.tasks[0].responseParts[1] = { ...activity('command-2'), command: 'echo updated' };
    receive({ data: { type: 'state', state } });
    assert.equal(history.scrollTop, 25);
    assert.equal(command.open, true);
    assert.equal(descendants(history, (node) => node.className === 'approval')[0], approvals[0]);
    assert.equal(descendants(history, (node) => node.className === 'message user').length, 1);
    const question = {
      id: 'ask',
      alias: 'coder',
      index: 0,
      count: 1,
      blocking: true,
      question: {
        header: 'Context',
        question: 'Which?',
        options: [{ label: 'Optional', description: 'Default' }],
      },
      reviews: [{ alias: 'rev', text: 'Choice 1', recommendation: 0 }],
    };
    receive({ data: { type: 'state', state: { ...state, questions: [question] } } });
    const action = (prefix: string) =>
      descendants(
        history,
        (node) => node.tagName === 'button' && node.textContent.startsWith(prefix),
      )[0];
    const discuss = action('Discuss with multiple');
    receive({ data: { type: 'state', state: { ...state, questions: [question] } } });
    assert.ok(discuss);
    assert.equal(action('Discuss with multiple'), discuss);
    action('Accept recommendation').dispatch('click');
    assert.deepEqual(JSON.parse(JSON.stringify(messages.at(-1))), {
      type: 'questionAction',
      id: 'ask',
      action: 'option',
      index: 0,
    });
    receive({
      data: {
        type: 'state',
        state: {
          ...state,
          questions: [
            { ...question, reviews: [], question: { isSecret: true, question: 'Secret' } },
          ],
        },
      },
    });
    assert.equal(action('Ask another agent'), undefined);
    assert.equal(action('Discuss with multiple'), undefined);
    const failed = {
      ...state,
      pendingApprovals: [],
      busy: false,
      tasks: [{ ...state.tasks[0], status: 'failed', failureReason: 'quota', responseParts: [] }],
      takeoverTasks: ['task'],
    };
    receive({ data: { type: 'state', state: failed } });
    action('Continue with another agent').dispatch('click');
    assert.deepEqual(JSON.parse(JSON.stringify(messages.at(-1))), {
      type: 'takeoverTask',
      taskId: 'task',
      sessionId: 'session',
    });
    const draft = {
      ...failed,
      handover: { id: 'draft', sessionId: 'session', recipient: '@cla', text: 'Task details' },
    };
    receive({ data: { type: 'state', state: draft } });
    doc.getElementById('handover-text').value = 'Edited by user';
    receive({ data: { type: 'state', state: draft } });
    doc.getElementById('handover-send').dispatch('click');
    assert.deepEqual(JSON.parse(JSON.stringify(messages.at(-1))), {
      type: 'sendHandover',
      sessionId: 'session',
      id: 'draft',
      text: 'Edited by user',
    });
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
  assert.ok(html.includes('id="add-to-chat" type="button" class="quiet" hidden'));
  assert.ok(html.indexOf('id="agent-select"') < html.indexOf('id="permissions"'));
  assert.ok(html.indexOf('id="permissions"') < html.indexOf('id="model"'));
  assert.ok(html.indexOf('src="local/markdown.js"') < html.indexOf('src="local/chat.js"'));
});

function mountPresentation(
  requestAnimationFrame = (run: () => void) => run(),
  saved: Record<string, unknown> = {},
) {
  const doc = testDocument();
  const messages: Record<string, unknown>[] = [];
  const savedStates: Record<string, unknown>[] = [];
  const listeners = new Map<string, ((event: unknown) => void)[]>();
  let receive!: (event: unknown) => void;
  const browser = {
    requestAnimationFrame,
    innerWidth: 320,
    innerHeight: 600,
    addEventListener: (name: string, handler: (event: unknown) => void) => {
      if (name === 'message') receive = handler;
      listeners.set(name, [...(listeners.get(name) || []), handler]);
    },
  };
  runInNewContext(source, {
    document: doc,
    window: browser,
    setInterval: () => 0,
    OrpheusMarkdown: markdown,
    acquireVsCodeApi: () => ({
      getState: () => saved,
      setState: (state: Record<string, unknown>) => savedStates.push(state),
      postMessage: (message: Record<string, unknown>) => messages.push(message),
    }),
  });
  return {
    doc,
    messages,
    savedStates,
    window: browser,
    fire: (name: string, event: unknown = {}) => {
      for (const listener of listeners.get(name) || []) listener(event);
    },
    deliver: (data: unknown) => receive({ data }),
    state: (state: unknown) => receive({ data: { type: 'state', state } }),
  };
}

function selectChatText(
  ui: ReturnType<typeof mountPresentation>,
  text: string,
  container = ui.doc.getElementById('history'),
) {
  const selection = {
    isCollapsed: false,
    rangeCount: 1,
    toString: () => text,
    getRangeAt: () => ({
      commonAncestorContainer: container,
      getBoundingClientRect: () => ({ left: 290, top: 80, bottom: 120 }),
    }),
    removeAllRanges: () => {
      selection.isCollapsed = true;
    },
  };
  Object.assign(ui.window, { getSelection: () => selection });
  Object.assign(ui.doc.getElementById('add-to-chat'), {
    getBoundingClientRect: () => ({ width: 110, height: 30 }),
  });
  return selection;
}

test('Add to chat quotes selected text in the existing draft without sending or changing agents', () => {
  const ui = mountPresentation();
  const previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    ui.state(delegatedState());
    const prompt = ui.doc.getElementById('prompt');
    prompt.value = 'Explain this part';
    const agent = ui.doc.getElementById('agent-select').value;
    const selection = selectChatText(ui, '  First line\nSecond line  ');
    ui.doc.getElementById('history').dispatch('pointerup');
    const popup = ui.doc.getElementById('add-to-chat');
    assert.equal(popup.hidden, false);
    assert.equal(popup.style.left, '202px');
    assert.equal(popup.style.top, '44px');
    popup.dispatch('click');
    const expected = 'Explain this part\n\n>   First line\n> Second line  ';
    assert.equal(prompt.value, 'Explain this part');
    assert.equal(ui.savedStates.at(-1)?.draft, 'Explain this part');
    const card = ui.doc.getElementById('selected-quotes').firstElementChild;
    const details = card.firstElementChild;
    assert.equal(details.open, false);
    assert.equal(details.firstElementChild.textContent, 'First line Second line');
    assert.equal(details.children[1].value, '  First line\nSecond line  ');
    assert.equal(ui.doc.getElementById('agent-select').value, agent);
    assert.equal(selection.isCollapsed, true);
    assert.equal(popup.hidden, true);
    assert.equal(ui.messages.filter((m) => m.type === 'submitPrompt').length, 0);
    ui.doc.getElementById('send').dispatch('click');
    const submitted = ui.messages.find((m) => m.type === 'submitPrompt');
    assert.equal(submitted?.text, expected);
    assert.equal(submitted?.agentAlias, agent);
    ui.deliver({ type: 'promptAccepted', requestId: submitted?.requestId });
    assert.equal(prompt.value, '');
    assert.equal(ui.doc.getElementById('selected-quotes').hidden, true);
  } finally {
    globalThis.document = previous;
  }
});

test('compact quote cards preserve full selections across reload and quote-only conversation drafts', () => {
  const ui = mountPresentation();
  const previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    const state = { ...delegatedState(), workspaceId: 'original' };
    ui.state(state);
    const text = 'Selected evidence '.repeat(50) + '\nLast selected line';
    selectChatText(ui, text);
    ui.doc.getElementById('history').dispatch('pointerup');
    ui.doc.getElementById('add-to-chat').dispatch('click');
    assert.equal(ui.doc.getElementById('prompt').value, '');
    const saved = ui.savedStates.at(-1)!;
    const restored = mountPresentation(undefined, saved);
    globalThis.document = restored.doc as unknown as Document;
    restored.state(state);
    assert.equal(
      restored.doc.getElementById('selected-quotes').firstElementChild.firstElementChild.children[1]
        .value,
      text,
    );
    restored.state({ ...state, workspaceId: 'another' });
    assert.equal(restored.doc.getElementById('selected-quotes').hidden, true);
    restored.doc.getElementById('send').dispatch('click');
    assert.equal(restored.messages.filter((m) => m.type === 'submitPrompt').length, 0);
    restored.state(state);
    restored.doc.getElementById('send').dispatch('click');
    const request = restored.messages.find((m) => m.type === 'submitPrompt');
    assert.equal(request?.text, '> ' + text.replaceAll('\n', '\n> '));
    assert.equal(request?.workspaceId, 'original');
  } finally {
    globalThis.document = previous;
  }
});

test('quote cards can be edited or removed and a late acknowledgement preserves quote edits', () => {
  const ui = mountPresentation();
  const previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    ui.state(delegatedState());
    selectChatText(ui, 'Original selection');
    ui.doc.getElementById('history').dispatch('pointerup');
    ui.doc.getElementById('add-to-chat').dispatch('click');
    const list = ui.doc.getElementById('selected-quotes');
    const editor = list.firstElementChild.firstElementChild.children[1];
    editor.value = 'Edited selection';
    editor.dispatch('input');
    assert.equal(
      list.firstElementChild.firstElementChild.firstElementChild.textContent,
      'Edited selection',
    );
    ui.doc.getElementById('send').dispatch('click');
    const request = ui.messages.find((m) => m.type === 'submitPrompt');
    assert.equal(request?.text, '> Edited selection');
    editor.value = 'New unsent selection';
    editor.dispatch('input');
    ui.deliver({ type: 'promptAccepted', requestId: request?.requestId });
    assert.equal(list.hidden, false);
    assert.equal(editor.value, 'New unsent selection');
    list.firstElementChild.children[1].dispatch('click');
    assert.equal(list.hidden, true);
    assert.equal(ui.doc.getElementById('prompt').value, '');
    const submittedCount = ui.messages.filter((m) => m.type === 'submitPrompt').length;
    ui.doc.getElementById('send').dispatch('click');
    assert.equal(ui.messages.filter((m) => m.type === 'submitPrompt').length, submittedCount);
  } finally {
    globalThis.document = previous;
  }
});

test('Add to chat rejects selections outside the conversation and dismisses on navigation', () => {
  const ui = mountPresentation();
  const previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    const state = delegatedState();
    ui.state(state);
    const popup = ui.doc.getElementById('add-to-chat');
    selectChatText(ui, 'Outside the conversation', ui.doc.body);
    ui.doc.getElementById('history').dispatch('pointerup');
    assert.equal(popup.hidden, true);
    selectChatText(ui, '   ');
    ui.doc.getElementById('history').dispatch('pointerup');
    assert.equal(popup.hidden, true);
    const selection = selectChatText(ui, 'Quoted text');
    for (const event of ['scroll', 'resize', 'pointerdown', 'keyup']) {
      ui.doc.getElementById('history').dispatch('pointerup');
      assert.equal(popup.hidden, false);
      ui.fire(event, { key: 'Escape' });
      assert.equal(popup.hidden, true);
    }
    ui.fire('keyup', { key: 'Shift' });
    assert.equal(popup.hidden, false);
    selection.isCollapsed = true;
    ui.fire('selectionchange');
    assert.equal(popup.hidden, true);
    selection.isCollapsed = false;
    ui.doc.getElementById('history').dispatch('pointerup');
    ui.state({ ...state, workspaceId: 'other-workspace' });
    assert.equal(popup.hidden, true);
    popup.dispatch('click');
    assert.equal(ui.doc.getElementById('prompt').value, '');
    ui.doc.getElementById('history').dispatch('pointerup');
    ui.state({ ...state, workspaceId: 'other-workspace', view: 'history' });
    assert.equal(popup.hidden, true);
    popup.dispatch('click');
    assert.equal(ui.doc.getElementById('prompt').value, '');
    assert.equal(ui.messages.filter((m) => m.type === 'submitPrompt').length, 0);
  } finally {
    globalThis.document = previous;
  }
});

function delegatedState(): import('../../../src/ui/chatProtocol.ts').ChatRenderState {
  return {
    sessionId: 'delegation-session',
    accounts: [],
    pendingApprovals: [],
    view: 'chat',
    agents: [
      { id: 'coder', alias: 'coder', accountId: 'account', provider: 'codex' },
      { id: 'reviewer', alias: 'reviewer', accountId: 'account', provider: 'codex' },
    ],
    tasks: [
      {
        id: 'parent',
        agentId: 'coder',
        description: 'Check the patch',
        status: 'completed',
        startedAt: '2026-12-14T12:00:00Z',
        partialResult: 'Originating final response',
      },
      {
        id: 'child',
        agentId: 'reviewer',
        delegatedBy: 'coder',
        parentTaskId: 'parent',
        description: 'Review the patch',
        status: 'completed',
        startedAt: '2026-12-14T12:00:01Z',
        partialResult: 'Complete delegated response',
        responseParts: [
          { type: 'text', id: 'review', text: 'Complete delegated response' },
          {
            type: 'activity',
            id: 'check',
            kind: 'commandExecution',
            title: 'Run checks',
            status: 'completed',
            command: 'npm test',
            output: 'Checks passed',
          },
        ],
      },
    ],
    history: [
      {
        taskId: 'parent',
        agentId: 'coder',
        role: 'user',
        content: 'Check the patch',
        timestamp: 'time',
      },
      {
        taskId: 'child',
        delegatedBy: 'coder',
        agentId: 'reviewer',
        role: 'user',
        content: 'Delegated by coder: Review the patch',
        timestamp: 'time',
      },
      {
        taskId: 'child',
        agentId: 'reviewer',
        role: 'assistant',
        content: 'Complete delegated response',
        timestamp: 'time',
      },
      {
        taskId: 'parent',
        agentId: 'coder',
        role: 'assistant',
        content: 'Originating final response',
        timestamp: 'time',
      },
    ],
  };
}

test('delegated responses collapse under their originating response while direct replies remain normal', () => {
  const ui = mountPresentation();
  const previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    const state = delegatedState();
    const persisted = JSON.stringify(state);
    ui.state(state);
    const history = ui.doc.getElementById('history');
    assert.equal(history.children.length, 2);
    const parent = history.children[1];
    assert.equal(parent.firstElementChild.textContent, '@coder');
    const delegation = descendants(parent, (node) => node.dataset.taskId === 'child')[0];
    assert.equal(delegation.tagName, 'details');
    assert.equal(delegation.open, false);
    assert.match(
      delegation.firstElementChild.textContent,
      /@reviewer.*Completed.*Review the patch/,
    );
    assert.match(delegation.textContent, /Complete delegated response/);
    assert.match(delegation.textContent, /Checks passed/);
    assert.match(parent.textContent, /Originating final response/);
    assert.equal(descendants(history, (node) => node.className === 'message user').length, 1);
    const copy = descendants(delegation, (node) => node.className.includes('copy-response'))[0];
    copy.dispatch('click');
    assert.equal(ui.messages.at(-1)?.text, 'Complete delegated response');
    assert.equal(JSON.stringify(state), persisted);

    state.tasks!.push({
      id: 'direct',
      agentId: 'reviewer',
      description: 'Direct request',
      status: 'completed',
      startedAt: 'time',
      partialResult: 'Complete delegated response',
    });
    state.history.push({
      taskId: 'direct',
      agentId: 'reviewer',
      role: 'assistant',
      content: 'Complete delegated response',
      timestamp: 'time',
    });
    ui.state(state);
    assert.equal(history.lastElementChild.firstElementChild.textContent, '@reviewer');
    assert.equal(
      descendants(history.lastElementChild, (node) => node.dataset.taskId === 'child').length,
      0,
    );

    delegation.open = true;
    delegation.dispatch('toggle');
    ui.state({ ...state, sessionId: 'other', tasks: [], history: [] });
    ui.state(JSON.parse(persisted));
    assert.equal(descendants(history, (node) => node.dataset.taskId === 'child')[0].open, false);
  } finally {
    globalThis.document = previous;
  }
});

test('delegated streaming preserves expansion and leaves pending approvals outside collapsed activities', () => {
  const ui = mountPresentation();
  const previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    const state = delegatedState();
    state.busy = true;
    state.activeAlias = 'coder';
    state.tasks![0].status = 'running';
    state.tasks![1].status = 'running';
    state.tasks![1].responseParts = [{ type: 'text', id: 'review', text: 'Partial review' }];
    state.history = state.history.filter((entry) => entry.role === 'user');
    state.pendingApprovals = [
      {
        requestId: 'approval',
        accountId: 'account',
        sessionId: state.sessionId,
        taskId: 'child',
        agentId: 'reviewer',
        agentAlias: 'reviewer',
        method: 'item/commandExecution/requestApproval',
        summary: 'Run tests',
      },
    ];
    ui.state(state);
    const history = ui.doc.getElementById('history');
    const delegation = descendants(history, (node) => node.dataset.taskId === 'child')[0];
    assert.equal(delegation.open, false);
    assert.match(delegation.firstElementChild.textContent, /Waiting for approval/);
    const approval = descendants(history, (node) => node.className === 'approval')[0];
    assert.equal(approval.parentElement, history);
    descendants(approval, (node) => node.tagName === 'button')[0].dispatch('click');
    assert.equal(ui.messages.at(-1)?.requestId, 'approval');

    delegation.open = true;
    delegation.dispatch('toggle');
    state.pendingApprovals = [];
    state.tasks![1].responseParts[0] = {
      type: 'text',
      id: 'review',
      text: 'Partial review continued',
    };
    ui.state(state);
    assert.equal(descendants(history, (node) => node.dataset.taskId === 'child')[0], delegation);
    assert.equal(delegation.open, true);
    assert.match(delegation.textContent, /Partial review continued/);
    assert.match(delegation.firstElementChild.textContent, /Running/);
    state.tasks![1].status = 'completed';
    ui.state(state);
    assert.equal(delegation.open, true);
    assert.match(delegation.firstElementChild.textContent, /Completed/);
  } finally {
    globalThis.document = previous;
  }
});

test('nested and failed delegations keep full details and retry identities, including tasks without response history', () => {
  const ui = mountPresentation();
  const previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    const state = delegatedState();
    state.tasks!.push({
      id: 'nested',
      agentId: 'helper',
      agentAlias: 'helper',
      parentTaskId: 'child',
      delegatedBy: 'reviewer',
      description: 'Nested check',
      status: 'failed',
      startedAt: 'time',
      partialResult: '',
      error: 'Check failed',
    });
    ui.state(state);
    const history = ui.doc.getElementById('history');
    const child = descendants(history, (node) => node.dataset.taskId === 'child')[0];
    const nested = descendants(child, (node) => node.dataset.taskId === 'nested')[0];
    assert.equal(nested.open, false);
    assert.match(nested.firstElementChild.textContent, /@helper.*Failed.*Nested check/);
    assert.match(nested.textContent, /Check failed/);
    state.pendingApprovals = [
      {
        requestId: 'nested-approval',
        accountId: 'account',
        sessionId: state.sessionId,
        taskId: 'nested',
        agentId: 'helper',
        method: 'item/commandExecution/requestApproval',
        summary: 'Nested approval',
      },
    ];
    ui.state(state);
    assert.equal(
      descendants(history, (node) => node.className === 'approval')[0].parentElement,
      history,
    );
    descendants(nested, (node) => node.className === 'retry-task')[0].dispatch('click');
    assert.equal(ui.messages.at(-1)?.taskId, 'nested');
    for (const status of ['cancelled', 'interrupted', 'timedOut'] as const) {
      state.tasks![2].status = status;
      ui.state(state);
      assert.match(nested.firstElementChild.textContent, /Cancelled|Interrupted|Timed out/);
    }
    state.tasks![2].status = 'running';
    state.tasks![2].partialResult = 'New retry output';
    state.history.push({
      taskId: 'nested',
      agentId: 'helper',
      role: 'assistant',
      content: 'Old attempt output',
      timestamp: 'time',
      responseParts: [{ type: 'text', id: 'old', text: 'Old attempt output' }],
    });
    ui.state(state);
    assert.ok(nested.textContent.includes('New retry output'));
    assert.ok(!nested.textContent.includes('Old attempt output'));
    state.tasks![1].parentTaskId = 'missing-parent';
    ui.state(state);
    assert.equal(child.parentElement, history);
  } finally {
    globalThis.document = previous;
  }
});

test('history titles retain full tooltips and compact native buttons preserve action routing', () => {
  const ui = mountPresentation();
  const previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    const state = delegatedState();
    const title = 'A very long conversation title '.repeat(30);
    state.view = 'history';
    state.sessions = [
      {
        id: 'long',
        title,
        lastActivity: '2026-12-14T12:00:00Z',
        participantAliases: ['coder'],
      },
    ];
    ui.state(state);
    const history = ui.doc.getElementById('history-items');
    const renderedTitle = descendants(
      history,
      (node) => node.className === 'history-item-title',
    )[0];
    assert.equal(renderedTitle.title, title);
    const actions = descendants(history, (node) => node.className === 'history-item-actions')[0];
    assert.equal(actions.children.length, 2);
    for (const [index, label] of ['Rename conversation', 'Delete conversation'].entries()) {
      const button = actions.children[index];
      assert.equal(button.tagName, 'button');
      assert.equal(button.type, 'button');
      assert.equal(button.title, label);
      assert.equal(button.attributes.get('aria-label'), label);
      assert.equal(button.textContent, '');
      assert.equal(button.firstElementChild.attributes.get('aria-hidden'), 'true');
      button.dispatch('click');
      assert.equal(ui.messages.at(-1)?.type, index === 0 ? 'renameSession' : 'deleteSession');
      assert.equal(ui.messages.at(-1)?.sessionId, 'long');
    }
  } finally {
    globalThis.document = previous;
  }
});

test('Gemini chat exposes only conversation execution and preserves other providers', () => {
  const doc = testDocument();
  const previous = globalThis.document;
  globalThis.document = doc as unknown as Document;
  let receive!: (event: unknown) => void;
  try {
    runInNewContext(source, {
      document: doc,
      window: {
        addEventListener: (_name: string, handler: typeof receive) => {
          receive = handler;
        },
      },
      setInterval: () => 0,
      OrpheusMarkdown: markdown,
      acquireVsCodeApi: () => ({ getState: () => ({}), setState() {}, postMessage() {} }),
    });
    const state = {
      sessionId: 's',
      accounts: [],
      agents: [
        {
          id: 'g',
          alias: 'google',
          provider: 'antigravity',
          permissionMode: 'readOnly',
          approvalPolicy: 'never',
          networkAccess: false,
          executionBlockedReason: undefined as string | undefined,
        },
      ],
      antigravityAvailable: true,
      history: [],
      tasks: [],
      pendingApprovals: [],
      busy: false,
      view: 'chat',
      composerAgentAlias: 'google',
    };
    receive({ data: { type: 'state', state } });
    assert.equal(doc.getElementById('agent-select').children[0].title, 'Gemini (Antigravity)');
    for (const id of ['permissions', 'model', 'reasoning', 'compact-context'])
      assert.equal(doc.getElementById(id).disabled, true);
    assert.match(doc.getElementById('permission-label').textContent, /Conversation/);
    state.agents[0].executionBlockedReason = 'Unverified permission configuration';
    receive({ data: { type: 'state', state } });
    assert.match(doc.getElementById('agent-select').textContent, /Unavailable/);
    state.antigravityAvailable = false;
    receive({ data: { type: 'state', state } });
    assert.match(doc.getElementById('agent-select').textContent, /Unavailable/);
  } finally {
    globalThis.document = previous;
  }
});

test('Gemini readiness changes refresh the composer without switching agents or losing the draft', () => {
  const doc = testDocument();
  const previous = globalThis.document;
  globalThis.document = doc as unknown as Document;
  const messages: Record<string, unknown>[] = [];
  let receive!: (event: unknown) => void;
  try {
    runInNewContext(source, {
      document: doc,
      window: {
        addEventListener: (_name: string, handler: typeof receive) => {
          receive = handler;
        },
      },
      setInterval: () => 0,
      OrpheusMarkdown: markdown,
      acquireVsCodeApi: () => ({
        getState: () => ({ agent: 'gem', draft: 'My existing draft' }),
        setState() {},
        postMessage: (message: Record<string, unknown>) => messages.push(message),
      }),
    });
    const state = {
      sessionId: 'session',
      accounts: [{ id: 'google', connected: false }],
      agents: [
        {
          id: 'gem-agent',
          alias: 'gem',
          accountId: 'google',
          provider: 'antigravity',
          executionBlockedReason: 'Authentication has not been checked' as string | undefined,
        },
      ],
      antigravityAvailable: false,
      history: [],
      tasks: [],
      pendingApprovals: [],
      busy: false,
      view: 'chat',
    };
    const update = () =>
      receive({ data: { type: 'state', state: JSON.parse(JSON.stringify(state)) } });
    update();
    assert.equal(doc.getElementById('agent-select').value, 'gem');
    assert.equal(doc.getElementById('send').disabled, true);
    assert.match(doc.getElementById('agent-status').textContent, /Unavailable/);
    state.antigravityAvailable = true;
    state.agents[0].executionBlockedReason = undefined;
    update();
    assert.equal(doc.getElementById('agent-select').value, 'gem');
    assert.equal(doc.getElementById('send').disabled, false);
    assert.match(doc.getElementById('agent-status').textContent, /Available/);
    assert.equal(doc.getElementById('prompt').disabled, false);
    assert.equal(doc.getElementById('prompt').value, 'My existing draft');
    for (const id of ['permissions', 'model', 'reasoning', 'compact-context'])
      assert.equal(doc.getElementById(id).disabled, true);
    doc.getElementById('send').dispatch('click');
    assert.equal(messages.at(-1)?.type, 'submitPrompt');
    assert.equal(messages.at(-1)?.agentId, 'gem-agent');
    assert.equal(messages.at(-1)?.text, 'My existing draft');
    state.agents[0].executionBlockedReason = 'Unsupported permission configuration';
    update();
    assert.equal(doc.getElementById('send').disabled, true);
    const banner = doc.getElementById('error');
    assert.match(banner.textContent, /Unsupported permission configuration/);
    const selector = doc.getElementById('agent-select');
    state.accounts.push({ id: 'codex', connected: true });
    state.agents.push({
      id: 'coder',
      alias: 'coder',
      accountId: 'codex',
      provider: 'codex',
      executionBlockedReason: undefined,
    });
    update();
    selector.value = 'coder';
    selector.dispatch('change');
    assert.equal(banner.hidden, true);
    assert.equal(doc.getElementById('status').textContent, 'Connected');
    selector.value = 'gem';
    selector.dispatch('change');
    assert.equal(banner.hidden, false);
    assert.equal(doc.getElementById('status').textContent, 'Unavailable');
    state.agents[0].executionBlockedReason = undefined;
    update();
    assert.equal(banner.hidden, true);
    assert.equal(doc.getElementById('send').disabled, false);
    state.antigravityAvailable = false;
    update();
    assert.equal(doc.getElementById('send').disabled, true);
    assert.equal(
      messages.filter((message) => message.type === 'composerAgentSelected').length,
      3,
      'only initial selection and two explicit switches should trigger checks',
    );
  } finally {
    globalThis.document = previous;
  }
});

test('Gemini capacity progress renders before response text and settles without duplicating activity', () => {
  const previous = globalThis.document;
  const ui = mountPresentation();
  globalThis.document = ui.doc as unknown as Document;
  try {
    const activity = {
      type: 'activity',
      id: 'native-request',
      kind: 'providerRequest',
      title: 'Waiting for Gemini model capacity',
      status: 'inProgress',
      detail: 'Native runtime reported HTTP 503. Retry 1 waits 18s.',
    };
    const state = {
      sessionId: 's',
      accounts: [],
      agents: [{ id: 'g', alias: 'gem', provider: 'antigravity' }],
      antigravityAvailable: true,
      history: [{ taskId: 'task', agentId: 'g', role: 'user', content: 'Question' }],
      tasks: [
        {
          id: 'task',
          agentId: 'g',
          status: 'running',
          partialResult: '',
          startedAt: '2026-12-17T16:01:34Z',
          responseParts: [activity],
        },
      ],
      pendingApprovals: [],
      view: 'chat',
      busy: true,
    };
    ui.state(state);
    const history = ui.doc.getElementById('history');
    assert.match(history.textContent, /Waiting for Gemini model capacity/);
    assert.match(history.textContent, /HTTP 503/);
    state.tasks[0].status = 'completed';
    state.tasks[0].responseParts = [
      {
        ...activity,
        title: 'Gemini request completed',
        status: 'completed',
        detail: 'Native stop reason: end_turn.',
      },
    ];
    ui.state({
      ...state,
      busy: false,
      history: [
        ...state.history,
        {
          taskId: 'task',
          agentId: 'g',
          role: 'assistant',
          content: '',
          responseParts: state.tasks[0].responseParts,
          timestamp: '2026-12-17T16:05:13Z',
        },
      ],
    });
    assert.match(history.textContent, /Gemini request completed/);
    assert.doesNotMatch(history.textContent, /Waiting for Gemini model capacity/);
    assert.equal(descendants(history, (node) => node.className === 'execution-activity').length, 1);
  } finally {
    globalThis.document = previous;
  }
});

test('stream updates preserve the text segment, progress and stop button', () => {
  const ui = mountPresentation(),
    previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    const s = delegatedState();
    s.history = s.history.slice(0, 1);
    s.tasks = s.tasks!.slice(0, 1);
    s.busy = true;
    const t = s.tasks[0];
    t.status = 'running';
    const hist = ui.doc.getElementById('history'),
      nodes = (cls: string) => descendants(hist, (n) => n.className === cls)[0];
    const replies = new Set(),
      progress = new Set(),
      stop = new Set();
    for (let i = 1; i <= 30; i++) {
      t.responseParts = [{ id: 'one', type: 'text', text: 'word '.repeat(i) }];
      ui.state(s);
      replies.add(nodes('markdown message-segment'));
      progress.add(nodes('execution-progress'));
      stop.add(nodes('execution-progress').children.at(-1));
    }
    assert.equal(replies.size, 1);
    assert.equal(progress.size, 1);
    assert.equal(stop.size, 1);
  } finally {
    globalThis.document = previous;
  }
});

test('incremental chat rejects stale frames and requests a snapshot on a gap', () => {
  const ui = mountPresentation(),
    previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    const s = delegatedState();
    s.history = s.history.slice(0, 1);
    s.tasks = s.tasks!.slice(0, 1);
    s.busy = true;
    const task = s.tasks[0];
    task.status = 'running';
    task.responseParts = [];
    ui.deliver({ type: 'state', sequence: 1, state: s });
    const push = (sequence: number, text: string) =>
      ui.deliver({
        type: 'responseUpdate',
        sequence,
        sessionId: s.sessionId,
        taskId: task.id,
        startedAt: task.startedAt,
        parts: [{ type: 'text', id: 'part', text }],
      });
    push(2, 'first');
    push(2, 'stale');
    const history = ui.doc.getElementById('history');
    assert.match(history.textContent, /first/);
    assert.doesNotMatch(history.textContent, /stale/);
    const count = ui.messages.length;
    push(4, 'gap');
    push(5, 'missing');
    assert.equal(ui.messages.length, count + 1);
    assert.equal(ui.messages.at(-1)?.type, 'ready');
    ui.deliver({ type: 'state', sequence: 6, state: s });
    push(7, 'resumed');
    assert.match(history.textContent, /resumed/);
  } finally {
    globalThis.document = previous;
  }
});

test('Ask another agent previews the destination and an editable quote without sending', () => {
  const ui = mountPresentation(),
    previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    const s = delegatedState();
    s.accounts = [
      { id: 'account', label: 'Work', connected: true },
      { id: 'other', label: 'Personal', connected: true },
    ];
    s.agents[1].accountId = 'other';
    ui.state(s);
    const actions = descendants(ui.doc.getElementById('history'), (node) =>
      node.className.includes('ask-agent'),
    );
    actions.at(-1)!.dispatch('click');
    assert.equal(
      ui.messages.some((m) => m.type === 'submitPrompt'),
      false,
    );
    assert.match(
      ui.doc.getElementById('discussion-route').textContent,
      /coder.*reviewer.*Codex.*Personal/,
    );
    const quote = ui.doc.getElementById('discussion-quote');
    assert.equal(quote.value, 'Originating final response');
    quote.value = 'Second proposal';
    ui.doc.getElementById('prompt').value = 'Accept point one. Check point two.';
    ui.doc.getElementById('send').dispatch('click');
    const request = ui.messages.at(-1)!;
    assert.equal(request.type, 'submitPrompt');
    assert.equal(request.agentId, 'reviewer');
    assert.equal((request.discussion as { quote: string }).quote, 'Second proposal');
    assert.equal((request.discussion as { sourceTaskId: string }).sourceTaskId, 'parent');
    assert.equal(request.mode, 'queue');
    ui.deliver({ type: 'promptAccepted', requestId: request.requestId });
    assert.equal(ui.doc.getElementById('discussion').hidden, true);
  } finally {
    globalThis.document = previous;
  }
});

test('return action previews only final text, uses the original account and waits for Send', () => {
  const ui = mountPresentation();
  const previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    const s = delegatedState();
    s.agents.push({ id: 'extra', alias: 'extra', provider: 'codex', accountId: 'other' });
    const task = s.tasks![0];
    task.recipientAccountId = 'account';
    task.reviewFor = { agentId: 'reviewer', accountId: 'account', threadRef: 'original' };
    task.finishedAt = 'time';
    task.responseParts = [
      { type: 'text', id: 'p', text: 'private progress' },
      { type: 'text', id: 'f', text: 'Decision evidence', finalAnswer: true },
    ];
    ui.state(s);
    const action = descendants(
      ui.doc.getElementById('history'),
      (n) => n.className.includes('return-review') && !n.hidden,
    )[0];
    assert.match(action.textContent, /Return to @reviewer/);
    assert.ok(
      descendants(
        ui.doc.getElementById('history'),
        (n) => n.className === 'author' && n.textContent.includes('Reviewing @reviewer'),
      ).length,
    );
    action.dispatch('click');
    assert.equal(ui.doc.getElementById('discussion-preview').open, true);
    const quote = ui.doc.getElementById('discussion-quote');
    assert.equal(quote.value, 'Decision evidence');
    assert.equal(
      ui.messages.some((m) => m.type === 'submitPrompt'),
      false,
    );
    quote.value = 'Edited evidence';
    ui.doc.getElementById('send').dispatch('click');
    const sent = ui.messages.at(-1)!;
    assert.equal(sent.agentId, 'reviewer');
    assert.equal(sent.mode, 'queue');
    assert.equal((sent.discussion as { returning: boolean }).returning, true);
    assert.equal((sent.discussion as { quote: string }).quote, 'Edited evidence');
    s.agents[1].accountId = 'other';
    ui.state(s);
    assert.equal(action.hidden, true);
  } finally {
    globalThis.document = previous;
  }
});

test('a late send acknowledgement preserves edits to either part of a discussion', () => {
  const previous = globalThis.document;
  try {
    for (const edited of ['prompt', 'discussion-quote']) {
      const ui = mountPresentation();
      globalThis.document = ui.doc as unknown as Document;
      ui.state(delegatedState());
      const element = ui.doc.getElementById;
      descendants(element('history'), (node) => node.className.includes('ask-agent'))
        .at(-1)!
        .dispatch('click');
      const prompt = element('prompt');
      const quote = element('discussion-quote');
      prompt.value = 'Check this choice';
      quote.value = 'First version';
      element('send').dispatch('click');
      const first = ui.messages.at(-1)!;
      assert.equal(first.type, 'submitPrompt');
      element(edited).value = 'New draft';
      ui.deliver({ type: 'promptAccepted', requestId: first.requestId });
      assert.equal(element('discussion').hidden, false);
      assert.equal(prompt.value, edited === 'prompt' ? 'New draft' : 'Check this choice');
      assert.equal(quote.value, edited === 'discussion-quote' ? 'New draft' : 'First version');
      element('send').dispatch('click');
      const second = ui.messages.at(-1)!;
      assert.notEqual(second.requestId, first.requestId);
      assert.equal((second.discussion as { quote: string }).quote, quote.value);
      assert.equal(second.text, prompt.value);
      assert.equal(second.agentId, first.agentId);
    }
  } finally {
    globalThis.document = previous;
  }
});

test('Markdown questions support review, back, custom answers and refresh without sending', () => {
  const ui = mountPresentation();
  const previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    const state = delegatedState();
    state.history.at(-1)!.content =
      '**When to capture?**\n\n- At checkout\n- At shipment\n\nWhich region?\n\n1. Single\n2. Multiple';
    ui.state(state);
    const panel = descendants(
      ui.doc.body,
      (node) => node.attributes.get('aria-label') === 'Reply to questions',
    )[0];
    const prompt = ui.doc.getElementById('prompt');
    const button = (label: string) =>
      descendants(panel, (n) => n.tagName === 'button' && n.textContent === label)[0];
    assert.equal(panel.hidden, false);
    assert.equal(button('Next').disabled, true);
    const [header, choices, actions] = panel.children;
    assert.equal(header.className, 'choice-header');
    assert.equal(choices.className, 'choice-body');
    assert.equal(button('At shipment').parentElement, choices);
    assert.equal(button('Next').parentElement?.parentElement, actions);
    assert.equal(actions.className, 'choice-actions');
    prompt.value = 'Existing draft';
    button('At shipment').dispatch('click');
    ui.state(state);
    button('Next').dispatch('click');
    button('Back').dispatch('click');
    assert.equal(button('At shipment').attributes.get('aria-pressed'), 'true');
    button('Next').dispatch('click');
    const custom = descendants(panel, (n) => n.tagName === 'input')[0];
    custom.value = 'EU only';
    custom.dispatch('input');
    button('Review answers').dispatch('click');
    assert.equal(
      prompt.value,
      'Existing draft\n\nWhen to capture?\nAt shipment\n\nWhich region?\nEU only',
    );
    assert.equal(panel.hidden, true);
    assert.ok(!ui.messages.some((m) => m.type === 'submitPrompt' || m.type === 'questionAction'));
  } finally {
    globalThis.document = previous;
  }
});

test('reply choices ignore examples, ordinary lists, active turns and earlier messages', () => {
  const ui = mountPresentation();
  const previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    const state = delegatedState();
    const panel = descendants(
      ui.doc.body,
      (node) => node.attributes.get('aria-label') === 'Reply to questions',
    )[0];
    for (const content of [
      'Options\n- A\n- B',
      '~~~\nChoose?\n- A\n- B\n~~~',
      '> Choose?\n> - A\n> - B',
      'Choose?\n- A',
    ]) {
      state.history.at(-1)!.content = content;
      ui.state(state);
      assert.equal(panel.hidden, true);
    }
    state.history.at(-1)!.content = 'Choose?\n- A\n- B';
    ui.state({ ...state, busy: true });
    assert.equal(panel.hidden, true);
    ui.state(state);
    assert.equal(panel.hidden, false);
    ui.state({
      ...state,
      history: [...state.history, { role: 'user', agentId: 'coder', content: 'B' }],
    });
    assert.equal(panel.hidden, true);
  } finally {
    globalThis.document = previous;
  }
});

test('live Markdown choices preserve selections as more questions arrive and respect the selected agent', () => {
  const ui = mountPresentation();
  const previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    const state = delegatedState();
    state.history = state.history.slice(0, 1);
    state.tasks = state.tasks!.slice(0, 1);
    const task = state.tasks[0];
    task.status = 'running';
    task.responseParts = [];
    state.busy = true;
    ui.deliver({ type: 'state', sequence: 1, state });
    const push = (sequence: number, text: string) =>
      ui.deliver({
        type: 'responseUpdate',
        sequence,
        sessionId: state.sessionId,
        taskId: task.id,
        startedAt: task.startedAt,
        parts: [{ type: 'text', id: 'part', text }],
      });
    const panel = descendants(
      ui.doc.body,
      (node) => node.attributes.get('aria-label') === 'Reply to questions',
    )[0];
    const button = (label: string) =>
      descendants(panel, (n) => n.tagName === 'button' && n.textContent === label)[0];
    const first = 'Which provider?\n- One\n- Many';
    push(2, first);
    assert.equal(panel.hidden, false);
    button('One').dispatch('click');
    push(3, first + '\n\nWhere?\n- EU\n- US');
    assert.equal(button('One').attributes.get('aria-pressed'), 'true');
    button('Next').dispatch('click');
    button('EU').dispatch('click');
    assert.equal(
      button('Review answers').parentElement?.parentElement?.className,
      'choice-actions',
    );
    ui.doc.getElementById('agent-select').value = 'reviewer';
    button('Review answers').dispatch('click');
    assert.equal(ui.doc.getElementById('prompt').value, '');
    assert.match(panel.textContent, /Return to @coder/);
  } finally {
    globalThis.document = previous;
  }
});

test('context selector shows the recipient, sends only chosen ids, and resets after acceptance or agent switches', () => {
  const ui = mountPresentation();
  const previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    const state = {
      ...delegatedState(),
      recentCount: 6,
      contextLimit: 24000,
      contextMessages: Array.from({ length: 8 }, (_, i) => ({
        id: String(i),
        author: '@cla',
        text: 'URL design ' + i,
      })),
    };
    const field = ui.doc.getElementById;
    ui.state(state);
    assert.equal(field('context-preview').hidden, true);
    field('context-mode').value = 'selected';
    field('context-mode').dispatch('change');
    assert.equal(ui.messages.at(-1)?.type, 'setContextMode');
    ui.state({ ...state, contextMode: 'selected' });
    field('prompt').value = 'Review the design';
    const boxes = () => descendants(field('context-list'), (n) => n.type === 'checkbox');
    const select = () => {
      const box = boxes()[7];
      box.checked = true;
      box.dispatch('change');
    };
    select();
    assert.match(field('context-summary').textContent, /1 message → @coder/);
    field('agent-select').value = 'reviewer';
    field('agent-select').dispatch('change');
    assert.equal(boxes()[7].checked, false);
    field('send').dispatch('click');
    assert.match(field('error').textContent, /Select a message/);
    select();
    field('send').dispatch('click');
    const request = ui.messages.at(-1)!;
    assert.equal(
      JSON.stringify(request.contextSelection),
      JSON.stringify({ mode: 'selected', accountId: 'account', ids: ['7'] }),
    );
    ui.deliver({ type: 'promptAccepted', requestId: request.requestId });
    assert.equal(boxes()[7].checked, false);
    ui.state({ ...state, contextMode: 'shared' });
    assert.equal(field('context-list').children.length, 6);
    field('prompt').value = '@coder Review the design';
    field('prompt').dispatch('input');
    assert.match(field('context-summary').textContent, /6 messages → @coder/);
    field('send').dispatch('click');
    assert.equal(
      JSON.stringify(ui.messages.at(-1)?.contextSelection),
      JSON.stringify({ mode: 'shared', accountId: 'account', ids: ['2', '3', '4', '5', '6', '7'] }),
    );
  } finally {
    globalThis.document = previous;
  }
});

test('agent search switches the selected recipient without sending a draft and notices can be dismissed', () => {
  const ui = mountPresentation();
  const previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    const state = { ...delegatedState(), warning: 'Service is unavailable' };
    ui.state(state);
    const field = ui.doc.getElementById;
    field('dismiss-notice').dispatch('click');
    ui.state(state);
    assert.equal(field('error').hidden, true);
    ui.state({ ...state, warning: 'A different warning' });
    assert.equal(field('error').hidden, false);
    field('prompt').value = 'Keep my draft';
    field('agent-filter').value = 'REV';
    field('agent-filter').dispatch('input');
    const results = field('agent-results');
    assert.equal(results.children.length, 1);
    assert.match(results.textContent, /@reviewer/);
    results.children[0].dispatch('click');
    assert.equal(field('agent-select').value, 'reviewer');
    assert.equal(field('agent-picker').textContent, '@reviewer');
    assert.equal(field('prompt').value, 'Keep my draft');
    assert.ok(!ui.messages.some((m) => m.type === 'submitPrompt'));
  } finally {
    globalThis.document = previous;
  }
});

test('History shows other workspaces by default and opens duplicate ids directly in the owning chat', () => {
  let frame!: () => void;
  const ui = mountPresentation((run) => {
    frame = run;
  });
  const previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    const state = delegatedState();
    state.view = 'history';
    const local = {
      id: 'default',
      title: 'Local',
      workspace: '/work/a',
      lastActivity: '',
      participantAliases: [],
    };
    state.sessions = [
      local,
      { ...local, title: 'Remote', workspace: '/work/backend', previewId: 'preview-b' },
    ];
    ui.state(state);
    const list = ui.doc.getElementById('history-items');
    const rows = () => descendants(list, (node) => node.className === 'history-item-open');
    assert.equal(rows().length, 2);
    const actions = descendants(list, (node) => node.className === 'history-item-actions');
    assert.equal(actions.length, 2);
    for (const [index, type] of ['renamePreview', 'deletePreview'].entries()) {
      actions[1].children[index].dispatch('click');
      assert.deepEqual({ ...ui.messages.at(-1) }, { type, previewId: 'preview-b' });
    }
    const search = ui.doc.getElementById('history-search');
    search.value = 'backend';
    search.dispatch('input');
    assert.equal(rows().length, 1);
    rows()[0].dispatch('click');
    assert.deepEqual(
      { ...ui.messages.at(-1) },
      { type: 'openWorkspaceChat', previewId: 'preview-b' },
    );
    assert.ok(!list.textContent.includes('Continue in workspace'));
    let focused = false;
    Object.assign(ui.doc.getElementById('prompt'), {
      focus: () => {
        focused = true;
      },
    });
    ui.state({
      ...state,
      view: 'chat',
      workspaceId: 'backend',
      workspaceLabel: '/work/backend',
      workspacePath: '/work/backend',
    });
    assert.equal(ui.doc.getElementById('workspace-label').textContent, 'backend');
    assert.equal(focused, false);
    frame();
    assert.ok(focused);
    assert.equal(ui.doc.getElementById('composer').parentElement!.hidden, false);
    ui.state(state);
    assert.equal(rows().length, 2);
  } finally {
    globalThis.document = previous;
  }
});

test('switching to a resumed conversation keeps the original unsent draft separate', () => {
  const ui = mountPresentation();
  const previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    const state = delegatedState();
    ui.state(state);
    const input = ui.doc.getElementById('prompt');
    input.value = 'Private draft';
    input.dispatch('input');
    ui.state({ ...state, workspaceId: 'other' });
    assert.equal(input.value, '');
    input.value = 'Other draft';
    input.dispatch('input');
    ui.state(state);
    assert.equal(input.value, 'Private draft');
    ui.state({ ...state, workspaceId: 'other' });
    assert.equal(input.value, 'Other draft');
    ui.state({ ...state, sessionId: 'second' });
    assert.equal(input.value, '');
    ui.state(state);
    assert.equal(input.value, 'Private draft');
  } finally {
    globalThis.document = previous;
  }
});

test('a recreated History webview focuses its first chat only when the document has focus', () => {
  const previous = globalThis.document;
  try {
    for (const focused of [true, false]) {
      let frame: (() => void) | undefined;
      const ui = mountPresentation((run) => {
        frame = run;
      });
      globalThis.document = ui.doc as unknown as Document;
      Object.assign(ui.doc, { hasFocus: () => focused });
      let calls = 0;
      Object.assign(ui.doc.getElementById('prompt'), { focus: () => calls++ });
      ui.state({ ...delegatedState(), workspaceId: 'backend', view: 'chat' });
      frame?.();
      assert.equal(calls, focused ? 1 : 0);
    }
  } finally {
    globalThis.document = previous;
  }
});
