import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { testDocument, descendants } from '../../fixtures/webview/dom.ts';

const source = await readFile(new URL('../../../media/management.js', import.meta.url), 'utf8');

test('Claude management and authentication are independent from inference readiness', () => {
  const ui = mount();
  ui.send({
    agents: [],
    claudeAccountManagementAvailable: true,
    modelsByAccount: {},
    accounts: [
      {
        id: 'c',
        provider: 'claude',
        label: 'Offline',
        connected: false,
        agentCount: 0,
        claude: {
          runtime: 'available',
          version: '2.1.351 (Claude Code)',
          authentication: 'authenticated',
          authMethod: 'claude.ai',
          inferenceReady: false,
          inferenceReason: 'pending authorization review',
          delegation: 'blocked',
          delegationReason: 'Inference is blocked',
        },
        quota: { status: 'unavailable', refreshing: false },
      },
    ],
  });
  const list = ui.doc.getElementById('accounts-list');
  assert.match(list.textContent, /Native authentication: authenticated \(claude.ai\)/);
  assert.match(list.textContent, /Inference: blocked · pending authorization/);
  assert.match(list.textContent, /2.1.351/);
  const diagnostics = descendants(list, (n) => n.tagName === 'details')[0];
  assert.equal(diagnostics.open, false);
  assert.match(diagnostics.textContent, /Connection details/);
  assert.match(diagnostics.textContent, /2.1.351/);
  assert.match(list.textContent, /Chat blocked · pending authorization/);
  assert.doesNotMatch(list.textContent, /SIWC|Native Codex/);
  const buttons = descendants(list, (node) => node.tagName === 'button');
  for (const name of ['Check authentication', 'Reauthenticate', 'Rename', 'Remove'])
    assert.equal(buttons.find((button) => button.textContent === name)?.disabled, false);
  const refreshBtn = buttons.find((button) => button.textContent === 'Refresh usage');
  assert.equal(refreshBtn?.disabled, true);
  assert.equal(refreshBtn?.hidden, true);
  assert.doesNotMatch(list.textContent, /Usage unavailable|Quota refresh failed/);
  ui.doc.getElementById('agent-new').dispatch('click');
  const option = ui.doc
    .getElementById('agent-accountId')
    .children.find((node) => node.value === 'c');
  assert.equal(option?.disabled, false);
  // Model/reasoningEffort are real Claude CLI flags (--model/--effort); only
  // permission-mode-style fields stay Codex-only (asserted elsewhere in this file).
  assert.equal(ui.doc.getElementById('agent-model').disabled, false);
  assert.equal(ui.doc.getElementById('agent-reasoningEffort').disabled, false);
  ui.doc.getElementById('agent-alias').value = 'native';
  ui.doc.getElementById('agent-form').dispatch('submit');
  const created = ui.messages
    .slice()
    .reverse()
    .find((message) => message.type === 'createAgent')!;
  assert.ok(created);
  assert.equal((created.agent as { provider: string }).provider, 'claude');
  assert.equal((created.agent as { networkAccess?: boolean }).networkAccess, undefined);
});

test('Claude account status label distinguishes unsupported, unauthenticated, unavailable and disconnected', () => {
  const base = {
    agents: [],
    modelsByAccount: {},
    claudeAvailable: true,
    accounts: [
      {
        id: 'c',
        provider: 'claude',
        label: 'Offline',
        connected: false,
        agentCount: 0,
        claude: {
          runtime: 'available',
          authentication: 'authenticated',
          inferenceReady: true,
        },
      },
    ],
  };
  const ui = mount();

  ui.send({ ...base, claudeAvailable: false });
  assert.match(ui.doc.getElementById('accounts-list').textContent, /Unsupported · 0 agent/);

  ui.send({
    ...base,
    accounts: [
      { ...base.accounts[0], claude: { ...base.accounts[0].claude, authentication: 'required' } },
    ],
  });
  assert.match(ui.doc.getElementById('accounts-list').textContent, /Unauthenticated · 0 agent/);

  ui.send({
    ...base,
    accounts: [
      { ...base.accounts[0], claude: { ...base.accounts[0].claude, runtime: 'unavailable' } },
    ],
  });
  assert.match(
    ui.doc.getElementById('accounts-list').textContent,
    /Temporarily unavailable · 0 agent/,
  );

  ui.send(base);
  assert.match(ui.doc.getElementById('accounts-list').textContent, /Disconnected · 0 agent/);

  ui.send({ ...base, accounts: [{ ...base.accounts[0], connected: true }] });
  assert.match(ui.doc.getElementById('accounts-list').textContent, /Connected · 0 agent/);
});

test('Antigravity account status label distinguishes unauthenticated and unavailable from disconnected', () => {
  const base = {
    agents: [],
    modelsByAccount: {},
    accounts: [
      {
        id: 'g',
        provider: 'antigravity',
        label: 'Google',
        connected: false,
        agentCount: 0,
        antigravity: {
          runtime: 'available',
          authentication: 'authenticated',
          inferenceReady: true,
          singleAccountExplanation: 'One native Google account supports multiple agents.',
          models: [],
        },
      },
    ],
  };
  const ui = mount();

  ui.send({
    ...base,
    accounts: [
      {
        ...base.accounts[0],
        antigravity: { ...base.accounts[0].antigravity, authentication: 'required' },
      },
    ],
  });
  assert.match(ui.doc.getElementById('accounts-list').textContent, /Unauthenticated · 0 agent/);

  ui.send({
    ...base,
    accounts: [
      {
        ...base.accounts[0],
        antigravity: { ...base.accounts[0].antigravity, runtime: 'unavailable' },
      },
    ],
  });
  assert.match(
    ui.doc.getElementById('accounts-list').textContent,
    /Temporarily unavailable · 0 agent/,
  );

  ui.send(base);
  assert.match(ui.doc.getElementById('accounts-list').textContent, /Disconnected · 0 agent/);
});

function mount() {
  const doc = testDocument();
  doc.body.dataset.initialSection = 'accounts';
  const messages: Record<string, unknown>[] = [];
  const timers: (() => void)[] = [];
  let receive!: (event: unknown) => void;
  runInNewContext(source, {
    document: doc,
    Option: function (text: string, value: string) {
      const option = doc.createElement('option');
      option.textContent = text;
      option.value = value;
      return option;
    },
    window: {
      addEventListener: (_name: string, handler: (event: unknown) => void) => {
        receive = handler;
      },
    },
    clearTimeout() {},
    setTimeout: (callback: () => void) => {
      timers.push(callback);
      return timers.length;
    },
    acquireVsCodeApi: () => ({
      postMessage: (message: Record<string, unknown>) => messages.push(message),
    }),
  });
  return {
    doc,
    messages,
    timers,
    send: (state: unknown) => receive({ data: { type: 'state', state } }),
  };
}

const future = Math.floor(Date.now() / 1000) + 3600;
function state(status = 'available') {
  return {
    agents: [],
    modelsByAccount: {},
    accounts: [
      {
        id: 'one',
        provider: 'codex',
        label: 'Primary account',
        connected: true,
        agentCount: 2,
        quota: {
          status,
          refreshing: false,
          info: {
            observedAt: Date.now(),
            buckets: [
              {
                id: 'codex',
                primary: {
                  usedPercent: 25,
                  remainingPercent: 75,
                  windowDurationMins: 300,
                  resetsAt: future,
                },
                secondary: {
                  usedPercent: 90,
                  remainingPercent: 10,
                  windowDurationMins: 10080,
                  resetsAt: future + 86400,
                },
                credits: { hasCredits: true, unlimited: false, balance: '12.30' },
              },
              {
                id: 'review',
                name: 'Code review',
                secondary: { usedPercent: 100, remainingPercent: 0 },
              },
              {
                id: 'spend',
                individualLimit: {
                  used: '5.25',
                  limit: '20',
                  unit: 'usd',
                  remainingPercent: 73.75,
                  resetsAt: future,
                },
              },
            ],
          },
        },
      },
    ],
  };
}

test('Accounts shows all reported windows and spend limits once for a shared account, with explicit refresh', () => {
  const ui = mount();
  ui.send(state('exhausted'));
  const list = ui.doc.getElementById('accounts-list');
  assert.equal(list.children.length, 1);
  assert.match(list.textContent, /2 agent\(s\)/);
  assert.match(list.textContent, /75% remaining/);
  assert.match(list.textContent, /10% remaining/);
  assert.match(list.textContent, /0% remaining/);
  assert.match(list.textContent, /73.75% remaining/);
  assert.match(list.textContent, /Reset unavailable/);
  assert.match(list.textContent, /Credits: 12.30/);
  assert.match(list.textContent, /Code review/);
  assert.match(list.textContent, /Limit exhausted/);
  assert.equal(ui.messages.filter((message) => message.type === 'refreshQuota').length, 1);
  ui.send(state());
  ui.send(state());
  assert.equal(ui.messages.filter((message) => message.type === 'refreshQuota').length, 1);
  const refresh = descendants(
    list,
    (node) => node.tagName === 'button' && node.textContent === 'Refresh usage',
  )[0];
  refresh.dispatch('click');
  assert.equal(refresh.disabled, true);
  assert.equal(ui.messages.at(-1)?.accountId, 'one');
  assert.equal(ui.messages.at(-1)?.type, 'refreshQuota');
});

test('unavailable quota stays distinct from exhausted or stale data and never shows an invented zero', () => {
  const ui = mount();
  const value = state();
  value.accounts[0].quota = {
    status: 'unavailable',
    refreshing: false,
    error: 'codex account authentication required to read rate limits',
  } as never;
  ui.send(value);
  const list = ui.doc.getElementById('accounts-list');
  assert.match(list.textContent, /Usage unavailable/);
  assert.match(list.textContent, /unavailable for this sign-in method/);
  assert.ok(!list.textContent.includes('%'));
  value.accounts[0].quota = {
    ...state().accounts[0].quota,
    status: 'stale',
    error: 'network failure',
  } as never;
  value.accounts[0].quota.status = 'stale';
  ui.send(value);
  assert.match(list.textContent, /last known values/);
  assert.match(list.textContent, /refresh failed/);
  assert.match(list.textContent, /75% remaining/);
});

test('a passed provider reset only marks data stale; reset timers do not issue provider reads', () => {
  const ui = mount();
  const value = state();
  value.accounts[0].quota.info.buckets[0].primary!.resetsAt = Math.floor(Date.now() / 1000) - 1;
  ui.send(value);
  assert.match(ui.doc.getElementById('accounts-list').textContent, /Usage stale/);
  assert.match(ui.doc.getElementById('accounts-list').textContent, /75% remaining/);
  const reads = ui.messages.filter((message) => message.type === 'refreshQuota').length;
  ui.timers.at(-1)!();
  assert.equal(ui.messages.filter((message) => message.type === 'refreshQuota').length, reads);
});

test('delegation authorization batch UI sends explicit identities, direction and scope', () => {
  const ui = mount();
  ui.send({
    accounts: [
      { id: 'one', label: 'One', provider: 'codex', connected: true },
      { id: 'two', label: 'Two', provider: 'copilot', connected: true },
    ],
    agents: [
      { id: 'a', alias: 'origin', accountId: 'one', provider: 'codex' },
      { id: 'b', alias: 'reviewer', accountId: 'two', provider: 'copilot' },
      { id: 'c', alias: 'helper', accountId: 'one', provider: 'codex' },
    ],
    modelsByAccount: {},
    delegationContext: { sessionId: 's', workspaceLabel: 'Repo', busy: false },
    delegationGrants: [],
  });
  ui.doc.getElementById('delegation-fromAlias').value = 'origin';
  ui.doc.getElementById('delegation-fromAlias').dispatch('change');
  const checks = descendants(
    ui.doc.getElementById('authorization-teammates'),
    (n) => n.tagName === 'input',
  );
  assert.equal(checks.length, 2);
  for (const check of checks) {
    check.checked = true;
    check.dispatch('change');
  }
  ui.doc.getElementById('authorization-scope').value = 'workspace';
  ui.doc.getElementById('authorization-both').checked = true;
  ui.doc.getElementById('authorization-grant').dispatch('click');
  const request = ui.messages.at(-1)!;
  assert.equal(request.type, 'grantDelegation');
  assert.equal(request.fromAgentId, 'a');
  assert.deepEqual(Array.from(request.toAgentIds as string[]), ['b', 'c']);
  assert.equal(request.scope, 'workspace');
  assert.equal(request.bidirectional, true);
  assert.equal(request.sessionId, 's');
});

test('Gemini account management exposes native status, models and quota while agent tuning and delegation stay disabled', () => {
  const ui = mount();
  ui.send({
    agents: [],
    modelsByAccount: {},
    accounts: [
      {
        id: 'g',
        provider: 'antigravity',
        label: 'Google',
        connected: false,
        agentCount: 0,
        antigravity: {
          runtime: 'available',
          version: '1.5.32',
          authentication: 'authenticated',
          identity: 'fixture@example.invalid',
          inferenceReady: true,
          inferenceReason: 'Conversation only',
          singleAccountExplanation: 'One native Google account supports multiple agents.',
          executable: '/native/agy',
          models: [{ id: 'gemini-4-hydrogen-high', displayName: 'Gemini 4 High' }],
        },
        quota: {
          status: 'available',
          refreshing: false,
          info: {
            observedAt: Date.now(),
            buckets: [
              {
                name: 'Gemini Models · Weekly Limit Remaining',
                primary: { remainingPercent: 75, usedPercent: 25 },
              },
            ],
          },
        },
      },
    ],
  });
  const list = ui.doc.getElementById('accounts-list');
  assert.match(list.textContent, /Gemini \(Antigravity\)/);
  assert.match(list.textContent, /authenticated/);
  assert.match(list.textContent, /Gemini 4 High/);
  assert.match(list.textContent, /75%/);
  assert.doesNotMatch(list.textContent, /Native Codex|SIWC/);
  const buttons = descendants(list, (node) => node.tagName === 'button');
  for (const name of [
    'Check authentication',
    'Reauthenticate',
    'Refresh usage',
    'Set executable path',
  ])
    assert.equal(buttons.find((node) => node.textContent === name)?.disabled, false);
  buttons.find((node) => node.textContent === 'Set executable path')!.dispatch('click');
  assert.equal(ui.messages.at(-1)?.type, 'configureAntigravityExecutable');
  ui.doc.getElementById('agent-new').dispatch('click');
  assert.equal(ui.doc.getElementById('agent-model').disabled, true);
  assert.equal(ui.doc.getElementById('agent-reasoningEffort').disabled, true);
  assert.equal(ui.doc.getElementById('agent-permissionMode-field').hidden, true);
  ui.doc.getElementById('agent-alias').value = 'google';
  ui.doc.getElementById('agent-form').dispatch('submit');
  const saved = ui.messages
    .slice()
    .reverse()
    .find((message) => message.type === 'createAgent')?.agent as Record<string, unknown>;
  assert.equal(saved.provider, 'antigravity');
  assert.equal(saved.model, undefined);
  assert.equal(saved.networkAccess, undefined);
});

function openCodexAgentForEdit(ui: ReturnType<typeof mount>, agent: Record<string, unknown>) {
  ui.send({
    agents: [agent],
    accounts: [{ id: 'one', label: 'Codex', provider: 'codex', connected: true, agentCount: 1 }],
    modelsByAccount: {},
  });
  descendants(
    ui.doc.getElementById('agents-list'),
    (node) => node.tagName === 'button' && node.textContent === 'Edit',
  )[0].dispatch('click');
  return agent;
}

test('Speed preserves a saved Fast preference while the model catalog is still loading, and blocks saving until confirmed', () => {
  const ui = mount();
  openCodexAgentForEdit(ui, {
    id: 'a',
    alias: 'coder',
    accountId: 'one',
    provider: 'codex',
    model: 'fake-model',
    speed: 'fast',
  });
  assert.equal(ui.doc.getElementById('agent-speed').value, 'fast');
  assert.equal(ui.doc.getElementById('agent-speed').lastElementChild.disabled, true);
  assert.equal(ui.doc.getElementById('agent-speed-unsupported').hidden, true);
  assert.ok(ui.messages.some((m) => m.type === 'loadModels' && m.accountId === 'one'));

  ui.doc.getElementById('agent-form').dispatch('submit');
  assert.equal(ui.doc.getElementById('agent-form-error').hidden, false);
  assert.match(ui.doc.getElementById('agent-form-error').textContent, /not confirmed/);
  assert.equal(
    ui.messages.some((m) => m.type === 'updateAgent' || m.type === 'createAgent'),
    false,
  );
});

test('Speed keeps a Fast preference selected and allows saving once the catalog confirms support', () => {
  const ui = mount();
  const agent = openCodexAgentForEdit(ui, {
    id: 'a',
    alias: 'coder',
    accountId: 'one',
    provider: 'codex',
    model: 'fake-model',
    speed: 'fast',
  });
  ui.send({
    agents: [agent],
    accounts: [{ id: 'one', label: 'Codex', provider: 'codex', connected: true, agentCount: 1 }],
    modelsByAccount: {
      one: [{ id: 'fake-model', displayName: 'Fake model', supportsFastSpeed: true }],
    },
  });
  assert.equal(ui.doc.getElementById('agent-speed').value, 'fast');
  assert.equal(ui.doc.getElementById('agent-speed').lastElementChild.disabled, false);
  assert.equal(ui.doc.getElementById('agent-speed-unsupported').hidden, true);

  ui.doc.getElementById('agent-form').dispatch('submit');
  const saved = ui.messages
    .slice()
    .reverse()
    .find((m) => m.type === 'updateAgent')?.agent as Record<string, unknown>;
  assert.equal(saved.speed, 'fast');
});

test('Speed never silently downgrades a Fast preference once the catalog rules it out — it warns and blocks saving until the user explicitly changes it', () => {
  const ui = mount();
  const agent = openCodexAgentForEdit(ui, {
    id: 'a',
    alias: 'coder',
    accountId: 'one',
    provider: 'codex',
    model: 'fake-model-no-fast',
    speed: 'fast',
  });
  ui.send({
    agents: [agent],
    accounts: [{ id: 'one', label: 'Codex', provider: 'codex', connected: true, agentCount: 1 }],
    modelsByAccount: { one: [{ id: 'fake-model-no-fast', displayName: 'No fast' }] },
  });
  assert.equal(ui.doc.getElementById('agent-speed').value, 'fast');
  assert.equal(ui.doc.getElementById('agent-speed').lastElementChild.disabled, true);
  assert.equal(ui.doc.getElementById('agent-speed-unsupported').hidden, false);

  ui.doc.getElementById('agent-form').dispatch('submit');
  assert.equal(ui.doc.getElementById('agent-form-error').hidden, false);
  assert.equal(
    ui.messages.some((m) => m.type === 'updateAgent'),
    false,
  );

  ui.doc.getElementById('agent-speed').value = 'standard';
  ui.doc.getElementById('agent-form').dispatch('submit');
  const saved = ui.messages
    .slice()
    .reverse()
    .find((m) => m.type === 'updateAgent')?.agent as Record<string, unknown>;
  assert.equal(saved.speed, 'standard');
});

test('Speed field and its help text are hidden for non-Codex accounts, and a stale value is never persisted for them', () => {
  const ui = mount();
  ui.send({
    agents: [],
    accounts: [
      { id: 'one', label: 'Codex', provider: 'codex', connected: true, agentCount: 0 },
      { id: 'two', label: 'Copilot', provider: 'copilot', connected: true, agentCount: 0 },
    ],
    modelsByAccount: {},
  });
  ui.doc.getElementById('agent-new').dispatch('click');
  assert.equal(ui.doc.getElementById('agent-speed-field').hidden, false);
  ui.doc.getElementById('agent-accountId').value = 'two';
  ui.doc.getElementById('agent-accountId').dispatch('change');
  assert.equal(ui.doc.getElementById('agent-speed-field').hidden, true);
  // Simulate a stale 'fast' value surviving on the (hidden) control regardless of how it got there.
  ui.doc.getElementById('agent-speed').value = 'fast';
  ui.doc.getElementById('agent-alias').value = 'helper';
  ui.doc.getElementById('agent-form').dispatch('submit');
  const saved = ui.messages
    .slice()
    .reverse()
    .find((m) => m.type === 'createAgent')?.agent as Record<string, unknown>;
  assert.equal(saved.provider, 'copilot');
  assert.equal(saved.speed, undefined);
});

test('Changing the selected model within a Codex account re-evaluates Fast support and resets Speed to Standard', () => {
  const ui = mount();
  ui.send({
    agents: [],
    accounts: [{ id: 'one', label: 'Codex', provider: 'codex', connected: true, agentCount: 0 }],
    modelsByAccount: {
      one: [
        { id: 'fake-model', displayName: 'Fake model', supportsFastSpeed: true },
        { id: 'fake-model-no-fast', displayName: 'No fast' },
      ],
    },
  });
  ui.doc.getElementById('agent-new').dispatch('click');
  ui.doc.getElementById('agent-model').value = 'fake-model';
  ui.doc.getElementById('agent-model').dispatch('change');
  assert.equal(ui.doc.getElementById('agent-speed').lastElementChild.disabled, false);
  ui.doc.getElementById('agent-speed').value = 'fast';

  ui.doc.getElementById('agent-model').value = 'fake-model-no-fast';
  ui.doc.getElementById('agent-model').dispatch('change');
  assert.equal(ui.doc.getElementById('agent-speed').value, 'standard');
  assert.equal(ui.doc.getElementById('agent-speed').lastElementChild.disabled, true);
  assert.equal(ui.doc.getElementById('agent-speed-unsupported').hidden, true);
});

test('a legacy SIWC Codex account is labeled for migration, offers "Migrate to Native Codex", and blocks a doomed reconnect', () => {
  const ui = mount();
  ui.send({
    agents: [],
    modelsByAccount: {},
    codexSiwcEnabled: false,
    accounts: [
      {
        id: 'legacy',
        label: 'Old ChatGPT account',
        provider: 'codex',
        connected: false,
        agentCount: 1,
      },
      {
        id: 'native',
        label: 'Native account',
        provider: 'codex',
        authenticationMethod: 'native',
        connected: true,
        agentCount: 1,
      },
    ],
  });
  const list = ui.doc.getElementById('accounts-list');
  assert.match(list.textContent, /SIWC \(legacy — migrate to Native Codex\)/);
  assert.doesNotMatch(list.textContent, /Native account.*SIWC/s);
  const buttons = descendants(list, (node) => node.tagName === 'button');
  const migrateBtn = buttons.find((button) => button.textContent === 'Migrate to Native Codex');
  assert.ok(migrateBtn, 'expected a "Migrate to Native Codex" button for the legacy account');
  assert.equal(migrateBtn?.disabled, false);
  const reconnectBtn = buttons.find((button) => button.textContent === 'Reconnect');
  assert.equal(reconnectBtn?.disabled, true);
  migrateBtn!.dispatch('click');
  const sent = ui.messages.find((m) => m.type === 'reauthenticateAccount') as
    { type: string; id: string } | undefined;
  assert.equal(sent?.type, 'reauthenticateAccount');
  assert.equal(sent?.id, 'legacy');
});

test('a Native Codex account keeps ordinary Reauthenticate/Reconnect even while SIWC is disabled', () => {
  const ui = mount();
  ui.send({
    agents: [],
    modelsByAccount: {},
    codexSiwcEnabled: false,
    accounts: [
      {
        id: 'native',
        label: 'Native account',
        provider: 'codex',
        authenticationMethod: 'native',
        connected: false,
        agentCount: 0,
      },
    ],
  });
  const list = ui.doc.getElementById('accounts-list');
  assert.match(list.textContent, /Native Codex/);
  assert.doesNotMatch(list.textContent, /legacy|migrate/i);
  const buttons = descendants(list, (node) => node.tagName === 'button');
  assert.equal(buttons.find((b) => b.textContent === 'Reauthenticate')?.disabled, false);
  assert.equal(buttons.find((b) => b.textContent === 'Reconnect')?.disabled, false);
});
