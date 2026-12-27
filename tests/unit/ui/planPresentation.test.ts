import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import * as markdown from '../../../src/ui/markdownBrowser.ts';
import { testDocument, descendants } from '../../fixtures/webview/dom.ts';
import type { ChatRenderState } from '../../../src/ui/chatProtocol.ts';
import type { CollaborationPlan } from '../../../src/sessions/sessions.types.ts';

const source = await readFile(new URL('../../../media/chat.js', import.meta.url), 'utf8');

test('Claude composer remains unavailable and cannot submit through keyboard or button', () => {
  const ui = mountPresentation();
  const previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    ui.state({
      ...baseState([]),
      agents: [{ id: 'c', alias: 'claude', accountId: 'c', provider: 'claude' }],
    });
    for (const name of ['send', 'model', 'reasoning', 'permissions', 'compact-context'])
      assert.equal(ui.doc.getElementById(name).disabled, true, name);
    assert.match(ui.doc.getElementById('agent-status').textContent, /Unavailable/);
    ui.doc.getElementById('prompt').value = 'Do not run';
    ui.doc.getElementById('send').dispatch('click');
    assert.equal(
      ui.messages.some((message) => message.type === 'submitPrompt'),
      false,
    );
  } finally {
    globalThis.document = previous;
  }
});

test('an available Claude agent is selectable and submits, while native-only controls stay disabled', () => {
  const ui = mountPresentation();
  const previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    ui.state({
      ...baseState([]),
      claudeAvailable: true,
      busy: false,
      agents: [{ id: 'c', alias: 'claude', accountId: 'c', provider: 'claude' }],
    });
    assert.equal(ui.doc.getElementById('send').disabled, false);
    // model/reasoning are real Claude CLI flags (--model/--effort); permissions and
    // compact-context stay disabled — Claude has only one enforceable permission ceiling
    // and no native compaction exposed.
    for (const name of ['model', 'reasoning'])
      assert.equal(ui.doc.getElementById(name).disabled, false, name);
    for (const name of ['permissions', 'compact-context'])
      assert.equal(ui.doc.getElementById(name).disabled, true, name);
    assert.match(ui.doc.getElementById('agent-status').textContent, /Available/);
    ui.doc.getElementById('prompt').value = 'Run this';
    ui.doc.getElementById('send').dispatch('click');
    assert.equal(
      ui.messages.some((message) => message.type === 'submitPrompt'),
      true,
    );
  } finally {
    globalThis.document = previous;
  }
});

function mountPresentation() {
  const doc = testDocument();
  const messages: Record<string, unknown>[] = [];
  let receive!: (event: unknown) => void;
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
      postMessage: (message: Record<string, unknown>) => messages.push(message),
    }),
  });
  return {
    doc,
    messages,
    state: (state: ChatRenderState) => receive({ data: { type: 'state', state } }),
  };
}

function basePlan(overrides: Partial<CollaborationPlan> = {}): CollaborationPlan {
  return {
    id: 'plan-1',
    objective: 'Ship the feature',
    proposedByAgentId: 'architect',
    proposedByAlias: 'architect',
    status: 'pending',
    tasks: [
      {
        id: 't1',
        description: 'Implement the change',
        acceptanceCriteria: 'All tests pass',
        suggestedAssigneeAgentId: 'coder',
        suggestedAssigneeAlias: 'coder',
      },
    ],
    createdAt: '2026-12-17T00:00:00Z',
    revision: 1,
    ...overrides,
  };
}

function baseState(plans: CollaborationPlan[]): ChatRenderState {
  return {
    sessionId: 'session-1',
    accounts: [],
    pendingApprovals: [],
    view: 'chat',
    agents: [
      { id: 'architect', alias: 'architect', accountId: 'account', provider: 'codex' },
      { id: 'coder', alias: 'coder', accountId: 'account', provider: 'codex' },
    ],
    history: [],
    plans,
  };
}

function findPlanCards(doc: ReturnType<typeof testDocument>) {
  return descendants(doc.body as unknown as Parameters<typeof descendants>[0], (node) =>
    node.className.split(' ').includes('plan-card'),
  );
}

function buttonByText(root: unknown, text: string) {
  return descendants(
    root as Parameters<typeof descendants>[0],
    (node) => node.tagName === 'button',
  ).find((node) => node.textContent === text);
}

// vm.runInNewContext gives posted messages a different-realm Object.prototype, so
// assert.deepEqual (which checks [[Prototype]] by ===) cannot be used on them directly.
function assertMessage(actual: unknown, expected: Record<string, unknown>) {
  for (const [key, value] of Object.entries(expected))
    assert.equal((actual as Record<string, unknown>)?.[key], value, `field "${key}"`);
  assert.deepEqual(
    Object.keys(actual as Record<string, unknown>).sort(),
    Object.keys(expected).sort(),
  );
}

test('a pending plan defaults to expanded with a compact header, and approving auto-collapses it', () => {
  const ui = mountPresentation();
  const previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    const plan = basePlan();
    ui.state(baseState([plan]));
    const panel = ui.doc.getElementById('plan-panel');
    assert.equal(panel.hidden, false);
    const [row] = findPlanCards(ui.doc);
    assert.ok(row, 'plan card should render');
    assert.equal(row.open, true, 'a pending plan is expanded by default');
    const summary = descendants(row, (n) => n.tagName === 'summary')[0];
    assert.match(summary.textContent, /Pending/);
    assert.match(summary.textContent, /Ship the feature/);
    assert.match(summary.textContent, /1 task/);
    assert.match(summary.textContent, /@coder/);

    const approve = buttonByText(row, 'Approve')!;
    approve.dispatch('click');
    assertMessage(ui.messages.at(-1), {
      type: 'decidePlan',
      sessionId: 'session-1',
      planId: 'plan-1',
      revision: 1,
      decision: 'approved',
    });

    ui.state(baseState([{ ...plan, status: 'approved', revision: 2 }]));
    const [sameRow] = findPlanCards(ui.doc);
    assert.equal(sameRow, row, 'the card is reused, not recreated');
    assert.equal(sameRow.open, false, 'approval auto-collapses the plan');
    assert.match(sameRow.textContent, /does not start execution or grant delegation authorization/);
    assert.ok(buttonByText(sameRow, 'Dismiss'));
  } finally {
    globalThis.document = previous;
  }
});

test('manually re-expanding a decided plan survives an unrelated re-render', () => {
  const ui = mountPresentation();
  const previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    const decided = basePlan({ status: 'approved', revision: 2 });
    ui.state(baseState([decided]));
    const [row] = findPlanCards(ui.doc);
    assert.equal(row.open, false);
    // Simulate the user clicking the native summary to expand it.
    row.open = true;

    // A second plan appears, forcing renderPlans to re-run for every visible card.
    const second = basePlan({ id: 'plan-2', objective: 'A different objective' });
    ui.state(baseState([decided, second]));
    const [reusedRow] = findPlanCards(ui.doc).filter((n) => n !== undefined);
    assert.equal(reusedRow, row);
    assert.equal(row.open, true, 'manual expansion must not be reset by an unrelated re-render');
  } finally {
    globalThis.document = previous;
  }
});

test('an open editing draft is preserved across an unrelated streaming re-render', () => {
  const ui = mountPresentation();
  const previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    const plan = basePlan();
    ui.state(baseState([plan]));
    const [row] = findPlanCards(ui.doc);
    buttonByText(row, 'Edit')!.dispatch('click');

    const [afterEditOpen] = findPlanCards(ui.doc);
    const descriptionField = descendants(afterEditOpen, (n) => n.tagName === 'textarea')[0];
    descriptionField.value = 'Uncommitted draft text';

    // Unrelated change elsewhere in state triggers a full re-render pass.
    const second = basePlan({ id: 'plan-2', objective: 'Another plan' });
    ui.state(baseState([plan, second]));

    const [stillEditingRow] = findPlanCards(ui.doc);
    assert.equal(stillEditingRow, row);
    const stillDescriptionField = descendants(stillEditingRow, (n) => n.tagName === 'textarea')[0];
    assert.equal(stillDescriptionField, descriptionField, 'the editor DOM node is reused');
    assert.equal(stillDescriptionField.value, 'Uncommitted draft text');
  } finally {
    globalThis.document = previous;
  }
});

test('a decided plan can be dismissed and later reopened without losing its persisted data', () => {
  const ui = mountPresentation();
  const previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    const decided = basePlan({ status: 'rejected', revision: 2, decisionReason: 'Not needed' });
    ui.state(baseState([decided]));
    const [row] = findPlanCards(ui.doc);
    row.open = true;
    buttonByText(row, 'Dismiss')!.dispatch('click');
    assertMessage(ui.messages.at(-1), {
      type: 'dismissPlan',
      sessionId: 'session-1',
      planId: 'plan-1',
      dismissed: true,
    });

    ui.state(baseState([{ ...decided, dismissed: true }]));
    assert.equal(findPlanCards(ui.doc).length, 0, 'a dismissed plan leaves the active panel');
    const panel = ui.doc.getElementById('plan-panel');
    assert.equal(panel.hidden, false, 'the panel stays visible to host the dismissed-plans toggle');
    assert.match(panel.textContent, /1 dismissed plan/);

    const reopen = buttonByText(panel, 'Reopen')!;
    reopen.dispatch('click');
    assertMessage(ui.messages.at(-1), {
      type: 'dismissPlan',
      sessionId: 'session-1',
      planId: 'plan-1',
      dismissed: false,
    });
  } finally {
    globalThis.document = previous;
  }
});

test('long task descriptions and criteria render as their own wrapping lines, not only inside a hover tooltip', () => {
  const ui = mountPresentation();
  const previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    const plan = basePlan({
      tasks: [
        {
          id: 't1',
          description: 'A'.repeat(200),
          acceptanceCriteria: 'B'.repeat(200),
          suggestedAssigneeAgentId: 'coder',
          suggestedAssigneeAlias: 'coder',
          dependsOn: [],
        },
      ],
    });
    ui.state(baseState([plan]));
    const [row] = findPlanCards(ui.doc);
    const description = descendants(row, (n) => n.className === 'plan-task-description')[0];
    const criteria = descendants(row, (n) => n.className === 'plan-task-criteria')[0];
    assert.equal(description.textContent, 'A'.repeat(200));
    assert.match(criteria.textContent, /^Acceptance: B+$/);
  } finally {
    globalThis.document = previous;
  }
});

test('the plan panel stays hidden with no plans and reappears once one is proposed', () => {
  const ui = mountPresentation();
  const previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    ui.state(baseState([]));
    assert.equal(ui.doc.getElementById('plan-panel').hidden, true);
    ui.state(baseState([basePlan()]));
    assert.equal(ui.doc.getElementById('plan-panel').hidden, false);
  } finally {
    globalThis.document = previous;
  }
});

test('an approved plan offers a Cancel action; cancelling it auto-collapses the card and removes the action', () => {
  const ui = mountPresentation();
  const previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    const approved = basePlan({ status: 'approved', revision: 2 });
    ui.state(baseState([approved]));
    const [row] = findPlanCards(ui.doc);
    assert.equal(row.open, false);
    row.open = true; // expand to reach the action, as a real user would

    const cancel = buttonByText(row, 'Cancel plan')!;
    assert.ok(cancel, 'an approved plan offers a Cancel action');
    assert.equal(buttonByText(row, 'Approve'), undefined, 'no re-approval action is offered');
    cancel.dispatch('click');
    assertMessage(ui.messages.at(-1), {
      type: 'cancelPlan',
      sessionId: 'session-1',
      planId: 'plan-1',
      revision: 2,
    });

    ui.state(
      baseState([{ ...approved, status: 'cancelled', revision: 3, cancellationReason: 'Changed' }]),
    );
    const [sameRow] = findPlanCards(ui.doc);
    assert.equal(sameRow, row);
    assert.equal(sameRow.open, false, 'cancellation auto-collapses the plan');
    assert.match(sameRow.textContent, /Cancelled: Changed/);
    assert.match(sameRow.textContent, /can no longer be approved or executed/);
    assert.equal(
      buttonByText(sameRow, 'Cancel plan'),
      undefined,
      'a cancelled plan cannot be cancelled again',
    );
    assert.ok(buttonByText(sameRow, 'Dismiss'));
  } finally {
    globalThis.document = previous;
  }
});

test('a pending or rejected plan never offers a Cancel action', () => {
  const ui = mountPresentation();
  const previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    const pending = basePlan();
    ui.state(baseState([pending]));
    const [pendingRow] = findPlanCards(ui.doc);
    assert.equal(buttonByText(pendingRow, 'Cancel plan'), undefined);

    const rejected = basePlan({ status: 'rejected', revision: 2 });
    ui.state(baseState([rejected]));
    const [rejectedRow] = findPlanCards(ui.doc);
    rejectedRow.open = true;
    assert.equal(buttonByText(rejectedRow, 'Cancel plan'), undefined);
  } finally {
    globalThis.document = previous;
  }
});

test('a dismissed cancelled plan is listed with its correct status label in the dismissed-plans disclosure', () => {
  const ui = mountPresentation();
  const previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    const cancelled = basePlan({ status: 'cancelled', revision: 3, dismissed: true });
    ui.state(baseState([cancelled]));
    assert.equal(findPlanCards(ui.doc).length, 0);
    const panel = ui.doc.getElementById('plan-panel');
    assert.match(panel.textContent, /Cancelled · Ship the feature/);
  } finally {
    globalThis.document = previous;
  }
});

test('execution controls and per-task progress reflect the plan execution state', () => {
  const ui = mountPresentation();
  const previous = globalThis.document;
  globalThis.document = ui.doc as unknown as Document;
  try {
    const approved = basePlan({ status: 'approved', revision: 2 });
    ui.state(baseState([approved]));
    let [row] = findPlanCards(ui.doc);
    row.open = true;
    assert.ok(buttonByText(row, 'Start execution'));
    assert.equal(buttonByText(row, 'Pause'), undefined);
    assert.equal(buttonByText(row, 'Stop'), undefined);

    const running = {
      ...approved,
      execution: {
        status: 'running' as const,
        taskRuns: { t1: { status: 'running' as const } },
        currentTaskId: 't1',
        startedAt: '2026-12-18T00:00:00Z',
      },
    };
    ui.state(baseState([running]));
    [row] = findPlanCards(ui.doc);
    assert.ok(buttonByText(row, 'Pause'));
    assert.ok(buttonByText(row, 'Stop'));
    assert.equal(buttonByText(row, 'Start execution'), undefined);
    const progress = descendants(row, (n) => n.className.startsWith('plan-task-progress'))[0];
    assert.equal(progress.textContent, 'Running');
    assert.match(descendants(row, (n) => n.tagName === 'summary')[0].textContent, /Running/);

    buttonByText(row, 'Pause')!.dispatch('click');
    assertMessage(ui.messages.at(-1), {
      type: 'pausePlanExecution',
      sessionId: 'session-1',
      planId: 'plan-1',
    });
    buttonByText(row, 'Stop')!.dispatch('click');
    assertMessage(ui.messages.at(-1), {
      type: 'cancelPlanExecution',
      sessionId: 'session-1',
      planId: 'plan-1',
    });

    const paused = {
      ...approved,
      execution: {
        status: 'paused' as const,
        taskRuns: { t1: { status: 'completed' as const } },
        startedAt: '2026-12-18T00:00:00Z',
      },
    };
    ui.state(baseState([paused]));
    [row] = findPlanCards(ui.doc);
    const resume = buttonByText(row, 'Resume execution')!;
    resume.dispatch('click');
    assertMessage(ui.messages.at(-1), {
      type: 'startPlanExecution',
      sessionId: 'session-1',
      planId: 'plan-1',
    });
  } finally {
    globalThis.document = previous;
  }
});

for (const status of ['interrupted', 'cancelled'] as const)
  test(`a ${status} task shows a named retry-and-resume action`, () => {
    const ui = mountPresentation();
    const previous = globalThis.document;
    globalThis.document = ui.doc as unknown as Document;
    try {
      const plan = {
        ...basePlan({ status: 'approved', revision: 2 }),
        execution: {
          status: status === 'cancelled' ? ('failed' as const) : ('paused' as const),
          taskRuns: { t1: { status } },
          startedAt: '2026-12-18T00:00:00Z',
        },
      };
      ui.state(baseState([plan]));
      const [row] = findPlanCards(ui.doc);
      row.open = true;
      const retry = buttonByText(row, 'Retry task "t1" and resume')!;
      assert.ok(retry);
      retry.dispatch('click');
      assertMessage(ui.messages.at(-1), {
        type: 'startPlanExecution',
        sessionId: 'session-1',
        planId: 'plan-1',
        retryInterruptedTaskId: 't1',
      });
    } finally {
      globalThis.document = previous;
    }
  });
