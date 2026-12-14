(function () {
  const vscode = acquireVsCodeApi();
  const byId = (id) => document.getElementById(id);

  let currentState = { accounts: [], agents: [], modelsByAccount: {} };
  let editingId = null; // null => creating a new agent

  function isAliasTaken(agents, alias, excludingId) {
    return agents.some((a) => a.id !== excludingId && a.alias === alias);
  }

  function showSection(name) {
    for (const tab of document.querySelectorAll('.tab')) {
      tab.classList.toggle('active', tab.dataset.section === name);
    }
    byId('section-agents').hidden = name !== 'agents';
    byId('section-accounts').hidden = name !== 'accounts';
    byId('section-delegation').hidden = name !== 'delegation';
    byId('section-settings').hidden = name !== 'settings';
    // Refresh on each visit because chat context and connection state can change while open.
    if (name === 'delegation' || name === 'settings') vscode.postMessage({ type: 'ready' });
  }
  for (const tab of document.querySelectorAll('.tab')) {
    tab.addEventListener('click', () => showSection(tab.dataset.section));
  }

  function accountLabel(accountId) {
    return currentState.accounts.find((a) => a.id === accountId)?.label ?? 'Account removed';
  }

  function agentStatusLabel(status) {
    if (status === 'accountRemoved') return 'Account removed';
    if (status === 'accountDisconnected') return 'Needs reauthentication';
    return '';
  }

  function renderAgentsList() {
    const list = byId('agents-list');
    list.replaceChildren();
    byId('agents-empty').hidden = currentState.agents.length > 0;
    for (const agent of currentState.agents) {
      const card = document.createElement('div');
      card.className = 'card';

      const meta = document.createElement('div');
      meta.className = 'meta';
      const title = document.createElement('span');
      title.className = 'title';
      title.textContent = agent.displayName
        ? `${agent.displayName} (@${agent.alias})`
        : `@${agent.alias}`;
      const subtitle = document.createElement('span');
      subtitle.className = 'subtitle';
      const statusLabel = agentStatusLabel(agent.status);
      subtitle.textContent = `${accountLabel(agent.accountId)} · ${agent.model || 'default model'}${statusLabel ? ` · ${statusLabel}` : ''}`;
      meta.append(title, subtitle);

      const actions = document.createElement('div');
      actions.className = 'actions';
      const editBtn = document.createElement('button');
      editBtn.className = 'secondary';
      editBtn.textContent = 'Edit';
      editBtn.addEventListener('click', () => openAgentForm(agent));
      const dupBtn = document.createElement('button');
      dupBtn.className = 'secondary';
      dupBtn.textContent = 'Duplicate';
      dupBtn.addEventListener('click', () =>
        vscode.postMessage({ type: 'duplicateAgent', id: agent.id }),
      );
      const delBtn = document.createElement('button');
      delBtn.className = 'danger';
      delBtn.textContent = 'Delete';
      // Confirm host-side because VS Code webviews disable window.confirm().
      delBtn.addEventListener('click', () => {
        vscode.postMessage({ type: 'deleteAgent', id: agent.id });
      });
      actions.append(editBtn, dupBtn, delBtn);

      card.append(meta, actions);
      list.appendChild(card);
    }
  }

  function populateAccountOptions(agent) {
    const select = byId('agent-accountId');
    const previous = select.value;
    select.replaceChildren();
    for (const account of currentState.accounts) {
      const option = document.createElement('option');
      option.value = account.id;
      option.textContent = account.label;
      select.appendChild(option);
    }
    // Keep a removed account visible so editing cannot silently substitute another account.
    if (agent?.accountId && !currentState.accounts.some((a) => a.id === agent.accountId)) {
      const removed = document.createElement('option');
      removed.value = agent.accountId;
      removed.textContent = 'Account removed — reassign to continue';
      select.appendChild(removed);
    }
    if (currentState.accounts.some((a) => a.id === previous) || previous === agent?.accountId)
      select.value = previous;
  }

  function populateModelOptions(accountId, selectedModel, selectedEffort) {
    const models = currentState.modelsByAccount[accountId] || [];
    const modelSelect = byId('agent-model');
    modelSelect.replaceChildren(new Option('Provider default', ''));
    for (const model of models) {
      modelSelect.appendChild(new Option(model.displayName, model.model));
    }
    modelSelect.value = selectedModel || '';

    const effortSelect = byId('agent-reasoningEffort');
    effortSelect.replaceChildren(new Option('Provider default', ''));
    const current = models.find((m) => m.model === selectedModel);
    for (const option of current?.supportedReasoningEfforts || []) {
      effortSelect.appendChild(new Option(option.reasoningEffort, option.reasoningEffort));
    }
    effortSelect.value = selectedEffort || '';

    if (!currentState.modelsByAccount[accountId] && accountId) {
      vscode.postMessage({ type: 'loadModels', accountId });
    }
  }

  function openAgentForm(agent) {
    editingId = agent ? agent.id : null;
    byId('agent-form-title').textContent = agent ? `Edit @${agent.alias}` : 'New agent';
    byId('agent-alias').value = agent?.alias || '';
    byId('agent-displayName').value = agent?.displayName || '';
    byId('agent-role').value = agent?.role || '';
    byId('agent-instructions').value = agent?.instructions || '';
    byId('agent-permissionMode').value = agent?.permissionMode || '';
    byId('agent-approvalPolicy').value = agent?.approvalPolicy || '';
    byId('agent-executionTimeoutSeconds').value = agent?.executionTimeoutSeconds ?? '';
    byId('agent-networkAccess').checked = Boolean(agent?.networkAccess);
    byId('agent-delegationAuthorization').value = agent?.delegationAuthorization || '';
    populateAccountOptions(agent);
    byId('agent-accountId').value = agent?.accountId || currentState.accounts[0]?.id || '';
    populateModelOptions(byId('agent-accountId').value, agent?.model, agent?.reasoningEffort);
    byId('agent-duplicate').hidden = !agent;
    byId('agent-delete').hidden = !agent;
    byId('agent-form-error').hidden = true;
    byId('agent-form').hidden = false;
  }

  byId('agent-new').addEventListener('click', () => openAgentForm(null));
  byId('agent-cancel').addEventListener('click', () => {
    byId('agent-form').hidden = true;
  });
  byId('agent-accountId').addEventListener('change', (event) => {
    populateModelOptions(event.target.value, undefined, undefined);
  });
  byId('agent-duplicate').addEventListener('click', () => {
    if (editingId) vscode.postMessage({ type: 'duplicateAgent', id: editingId });
    byId('agent-form').hidden = true;
  });
  byId('agent-delete').addEventListener('click', () => {
    if (editingId) {
      vscode.postMessage({ type: 'deleteAgent', id: editingId });
      byId('agent-form').hidden = true;
    }
  });
  byId('agent-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const alias = byId('agent-alias').value.trim();
    const accountId = byId('agent-accountId').value;
    const errorEl = byId('agent-form-error');
    if (!alias || !accountId) {
      errorEl.textContent = 'Alias and account are required.';
      errorEl.hidden = false;
      return;
    }
    if (isAliasTaken(currentState.agents, alias, editingId || undefined)) {
      errorEl.textContent = `Alias "${alias}" is already in use.`;
      errorEl.hidden = false;
      return;
    }
    const agent = {
      id: editingId || undefined,
      alias,
      displayName: byId('agent-displayName').value.trim() || undefined,
      role: byId('agent-role').value.trim() || undefined,
      accountId,
      provider: 'codex',
      instructions: byId('agent-instructions').value.trim() || undefined,
      model: byId('agent-model').value || undefined,
      reasoningEffort: byId('agent-reasoningEffort').value || undefined,
      permissionMode: byId('agent-permissionMode').value || undefined,
      approvalPolicy: byId('agent-approvalPolicy').value || undefined,
      networkAccess: byId('agent-networkAccess').checked,
      executionTimeoutSeconds:
        byId('agent-executionTimeoutSeconds').value === ''
          ? undefined
          : Number(byId('agent-executionTimeoutSeconds').value),
      delegationAuthorization: byId('agent-delegationAuthorization').value || undefined,
    };
    vscode.postMessage(editingId ? { type: 'updateAgent', agent } : { type: 'createAgent', agent });
  });

  function renderAccountsList() {
    const list = byId('accounts-list');
    list.replaceChildren();
    byId('accounts-empty').hidden = currentState.accounts.length > 0;
    for (const account of currentState.accounts) {
      const card = document.createElement('div');
      card.className = 'card';

      const meta = document.createElement('div');
      meta.className = 'meta';
      const title = document.createElement('span');
      title.className = 'title';
      title.textContent = account.label;
      const subtitle = document.createElement('span');
      subtitle.className = 'subtitle';
      const quota = account.quota
        ? ` · ${Math.round(account.quota.usedPercent)}% used`
        : account.quotaUnavailable
          ? ' · Usage unavailable'
          : '';
      subtitle.textContent = `${account.connected ? 'Connected' : 'Disconnected'} · ${account.agentCount} agent(s)${quota}`;
      meta.append(title, subtitle);

      const actions = document.createElement('div');
      actions.className = 'actions';
      const renameBtn = document.createElement('button');
      renameBtn.className = 'secondary';
      renameBtn.textContent = 'Rename';
      // Prompt host-side because VS Code webviews disable window.prompt().
      renameBtn.addEventListener('click', () => {
        vscode.postMessage({ type: 'renameAccount', id: account.id });
      });
      const reauthBtn = document.createElement('button');
      reauthBtn.className = 'secondary';
      reauthBtn.textContent = 'Reauthenticate';
      reauthBtn.addEventListener('click', () =>
        vscode.postMessage({ type: 'reauthenticateAccount', id: account.id }),
      );
      const disconnectBtn = document.createElement('button');
      disconnectBtn.className = 'danger';
      disconnectBtn.textContent = 'Disconnect';
      disconnectBtn.addEventListener('click', () => {
        vscode.postMessage({ type: 'disconnectAccount', id: account.id });
      });
      actions.append(renameBtn, reauthBtn, disconnectBtn);

      card.append(meta, actions);
      list.appendChild(card);
    }
  }
  byId('account-new').addEventListener('click', () =>
    vscode.postMessage({ type: 'createAccount' }),
  );

  let delegationDefaultsAppliedFor = null;
  let previewRequestToken = 0;
  let delegationSubmitting = false;

  function agentLabel(agent) {
    return agent.displayName ? `${agent.displayName} (@${agent.alias})` : `@${agent.alias}`;
  }

  function populateDelegationAgentOptions() {
    const fromSelect = byId('delegation-fromAlias');
    const toSelect = byId('delegation-toAlias');
    const selectable = currentState.agents.filter((a) => a.status !== 'accountRemoved');
    const previousFrom = fromSelect.value;
    fromSelect.replaceChildren();
    for (const agent of selectable) {
      fromSelect.appendChild(new Option(agentLabel(agent), agent.alias));
    }
    if (selectable.some((a) => a.alias === previousFrom)) fromSelect.value = previousFrom;

    const context = currentState.delegationContext;
    if (context && delegationDefaultsAppliedFor !== context.sessionId) {
      delegationDefaultsAppliedFor = context.sessionId;
      if (context.defaultFromAlias) fromSelect.value = context.defaultFromAlias;
    }

    const previousTo = toSelect.value;
    toSelect.replaceChildren();
    for (const agent of selectable) {
      if (agent.alias === fromSelect.value) continue;
      toSelect.appendChild(new Option(agentLabel(agent), agent.alias));
    }
    if (selectable.some((a) => a.alias === previousTo && a.alias !== fromSelect.value))
      toSelect.value = previousTo;
  }

  function requestDelegationPreview() {
    const fromAlias = byId('delegation-fromAlias').value;
    const toAlias = byId('delegation-toAlias').value;
    const sessionId = currentState.delegationContext?.sessionId;
    previewRequestToken += 1;
    if (fromAlias && toAlias && fromAlias !== toAlias && sessionId)
      vscode.postMessage({
        type: 'previewDelegation',
        sessionId,
        fromAlias,
        toAlias,
        token: previewRequestToken,
      });
  }

  function renderDelegationInfo() {
    const context = currentState.delegationContext;
    byId('delegation-context').textContent = context
      ? `Conversation: ${context.workspaceLabel || 'General conversation (no workspace)'}${context.busy ? ' · Busy: this conversation is currently running a turn' : ''}`
      : '';

    const fromAgent = currentState.agents.find(
      (a) => a.alias === byId('delegation-fromAlias').value,
    );
    const toAgent = currentState.agents.find((a) => a.alias === byId('delegation-toAlias').value);
    byId('delegation-accounts').textContent =
      fromAgent && toAgent
        ? `${agentLabel(fromAgent)}: ${accountLabel(fromAgent.accountId)} · ${agentLabel(toAgent)}: ${accountLabel(toAgent.accountId)}`
        : '';

    const preview = currentState.delegationPreview;
    const previewEl = byId('delegation-preview');
    let definitivelyProhibited = false;
    if (!preview) previewEl.textContent = '';
    else if ('error' in preview) previewEl.textContent = `Preview unavailable: ${preview.error}`;
    else {
      const perm = preview.permissionCeiling;
      definitivelyProhibited = preview.decision === 'deny';
      previewEl.textContent =
        `Preview (re-checked on submit): ${preview.decision}` +
        `${preview.crossAccount ? ' · cross-account consent required' : ''}` +
        `${!preview.alreadyParticipating ? ' · not yet in this conversation (treated as ask)' : ''}` +
        ` · effective permission: ${perm.permissionMode} / ${perm.approvalPolicy} / ${perm.networkAccess ? 'network allowed' : 'no network'}` +
        // Disconnected providers connect lazily when the turn runs.
        `${preview.providerConnected ? '' : ' · provider not yet connected (will connect automatically)'}`;
    }

    byId('delegation-submit').disabled =
      Boolean(context?.busy) || delegationSubmitting || definitivelyProhibited;
  }

  function resetDelegationForm() {
    byId('delegation-task').value = '';
    byId('delegation-form-error').hidden = true;
    delegationDefaultsAppliedFor = null;
    populateDelegationAgentOptions();
    renderDelegationInfo();
    requestDelegationPreview();
  }

  byId('delegation-fromAlias').addEventListener('change', () => {
    populateDelegationAgentOptions();
    renderDelegationInfo();
    requestDelegationPreview();
  });
  byId('delegation-toAlias').addEventListener('change', () => {
    renderDelegationInfo();
    requestDelegationPreview();
  });
  byId('delegation-cancel').addEventListener('click', () => resetDelegationForm());
  byId('delegation-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const fromAlias = byId('delegation-fromAlias').value;
    const toAlias = byId('delegation-toAlias').value;
    const task = byId('delegation-task').value.trim();
    const sessionId = currentState.delegationContext?.sessionId;
    const errorEl = byId('delegation-form-error');
    if (!fromAlias || !toAlias || fromAlias === toAlias) {
      errorEl.textContent = 'Choose two different agents.';
      errorEl.hidden = false;
      return;
    }
    if (!task) {
      errorEl.textContent = 'Describe the task to delegate.';
      errorEl.hidden = false;
      return;
    }
    if (!sessionId) {
      errorEl.textContent = 'No active conversation to delegate from. Reopen this tab.';
      errorEl.hidden = false;
      return;
    }
    errorEl.hidden = true;
    // Block duplicate submissions until the acknowledgement; retain text on failure.
    delegationSubmitting = true;
    byId('delegation-submit').disabled = true;
    vscode.postMessage({ type: 'submitDelegation', sessionId, fromAlias, toAlias, task });
  });

  function mechanismLabel(mechanism) {
    if (mechanism === 'mcp') return 'MCP (local server)';
    if (mechanism === 'dynamicTools') return 'Dynamic tools (experimental)';
    return 'Not yet connected';
  }

  function renderSettingsTab() {
    const values = currentState.settingsValues;
    if (values) {
      byId('setting-delegationEnabled').checked = Boolean(values.delegationEnabled);
      byId('setting-mcpDelegationEnabled').checked = Boolean(values.mcpDelegationEnabled);
    }

    const mechanisms = currentState.accountMechanisms || [];
    const list = byId('settings-accounts');
    list.replaceChildren();
    byId('settings-accounts-empty').hidden = mechanisms.length > 0;
    for (const account of mechanisms) {
      const card = document.createElement('div');
      card.className = 'card';

      const meta = document.createElement('div');
      meta.className = 'meta';
      const title = document.createElement('span');
      title.className = 'title';
      title.textContent = account.label;
      const subtitle = document.createElement('span');
      subtitle.className = 'subtitle';
      subtitle.textContent = `Configured: ${mechanismLabel(account.configuredMechanism)} · Active: ${mechanismLabel(account.activeMechanism)}`;
      meta.append(title, subtitle);

      if (account.reconnectRequired) {
        const note = document.createElement('span');
        note.className = 'info-line';
        // Disconnect deletes the account and credentials; restarting preserves them.
        note.textContent =
          'Setting changed — restart the Extension Development Host to apply it to this account.';
        meta.append(note);
      }
      if (account.mcpFailureReason) {
        const note = document.createElement('span');
        note.className = 'info-line';
        note.textContent = `MCP failed to start: ${account.mcpFailureReason} — using dynamic tools instead.`;
        meta.append(note);
      }

      card.append(meta);
      list.appendChild(card);
    }
  }

  byId('setting-delegationEnabled').addEventListener('change', (event) => {
    vscode.postMessage({
      type: 'updateSetting',
      key: 'delegationEnabled',
      value: event.target.checked,
    });
  });
  byId('setting-mcpDelegationEnabled').addEventListener('change', (event) => {
    vscode.postMessage({
      type: 'updateSetting',
      key: 'mcpDelegationEnabled',
      value: event.target.checked,
    });
  });

  function render() {
    byId('error').textContent = currentState.error || '';
    byId('error').hidden = !currentState.error;
    renderAgentsList();
    renderAccountsList();
    renderSettingsTab();
    if (!byId('agent-form').hidden) {
      populateModelOptions(
        byId('agent-accountId').value,
        byId('agent-model').value,
        byId('agent-reasoningEffort').value,
      );
    }
    byId('delegation-unavailable').hidden = currentState.agents.length >= 2;
    byId('delegation-form').hidden = currentState.agents.length < 2;
    populateDelegationAgentOptions();
    renderDelegationInfo();

    const result = currentState.delegationSubmitResult;
    if (result) {
      delegationSubmitting = false;
      const errorEl = byId('delegation-form-error');
      if (result.ok) {
        byId('delegation-task').value = '';
        errorEl.hidden = true;
      } else {
        errorEl.textContent = result.error || 'Delegation failed.';
        errorEl.hidden = false;
      }
      renderDelegationInfo();
    }
  }

  window.addEventListener('message', (event) => {
    if (event.data?.type === 'agentSaved') byId('agent-form').hidden = true;
    if (event.data?.type === 'showSection') showSection(event.data.section);
    if (event.data?.type === 'state') {
      const incoming = event.data.state;
      // Ignore responses to superseded preview requests.
      if (
        incoming.delegationPreviewToken !== undefined &&
        incoming.delegationPreviewToken !== previewRequestToken
      ) {
        incoming.delegationPreview = currentState.delegationPreview;
        incoming.delegationPreviewToken = currentState.delegationPreviewToken;
      }
      currentState = incoming;
      render();
    }
  });

  showSection(document.body.dataset.initialSection || 'agents');
  vscode.postMessage({ type: 'ready' });
})();
