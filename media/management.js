(function () {
  const vscode = acquireVsCodeApi();
  const byId = (id) => document.getElementById(id);

  let currentState = { accounts: [], agents: [], modelsByAccount: {} };
  let editingId = null; // null => creating a new agent
  let quotaResetTimer;

  function providerAvailable(provider) {
    return (
      provider === 'codex' ||
      provider === 'copilot' ||
      provider === 'antigravity' ||
      (provider === 'claude' && currentState.claudeAvailable === true)
    );
  }
  function isAliasTaken(agents, alias, excludingId) {
    return agents.some((a) => a.id !== excludingId && a.alias === alias);
  }

  function showSection(name) {
    clearTimeout(quotaResetTimer);
    for (const tab of document.querySelectorAll('.tab')) {
      tab.classList.toggle('active', tab.dataset.section === name);
    }
    byId('section-agents').hidden = name !== 'agents';
    byId('section-accounts').hidden = name !== 'accounts';
    byId('section-delegation').hidden = name !== 'delegation';
    byId('section-settings').hidden = name !== 'settings';
    // Refresh on each visit because chat context and connection state can change while open.
    if (name === 'delegation' || name === 'settings') vscode.postMessage({ type: 'ready' });
    if (name === 'accounts') {
      vscode.postMessage({ type: 'refreshQuota' });
      scheduleQuotaReset();
    }
  }
  for (const tab of document.querySelectorAll('.tab')) {
    tab.addEventListener('click', () => showSection(tab.dataset.section));
  }

  function accountLabel(accountId) {
    return currentState.accounts.find((a) => a.id === accountId)?.label ?? 'Account removed';
  }

  function agentStatusLabel(status) {
    if (status === 'executionBlocked') return 'Configured · Execution blocked';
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
      subtitle.textContent = `${accountLabel(agent.accountId)} · ${agent.model || 'default model'}${statusLabel ? ` · ${statusLabel}` : ''}${agent.blockingReason ? ` · ${agent.blockingReason}` : ''}`;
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

  function providerOf(accountId) {
    return currentState.accounts.find((a) => a.id === accountId)?.provider;
  }

  function providerLabel(provider) {
    return (
      {
        codex: 'Codex',
        copilot: 'GitHub Copilot',
        claude: 'Claude (native CLI)',
        antigravity: 'Gemini (Antigravity)',
      }[provider] || 'Unsupported provider'
    );
  }

  function populateAccountOptions(agent) {
    const select = byId('agent-accountId');
    const previous = select.value;
    select.replaceChildren();
    for (const account of currentState.accounts) {
      const option = document.createElement('option');
      option.value = account.id;
      option.disabled =
        account.provider === 'claude'
          ? !currentState.claudeAccountManagementAvailable
          : !providerAvailable(account.provider);
      option.textContent = `${account.label} (${providerLabel(account.provider)})`;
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

  function populateModelOptions(accountId, selectedModel, selectedEffort, selectedSpeed) {
    const catalogLoaded = currentState.modelsByAccount[accountId] !== undefined;
    const models = currentState.modelsByAccount[accountId] || [];
    const modelSelect = byId('agent-model');
    modelSelect.replaceChildren(new Option('Provider default', ''));
    for (const model of models) {
      modelSelect.appendChild(new Option(model.displayName ?? model.id, model.id));
    }
    if (selectedModel && !models.some((m) => m.id === selectedModel)) {
      // Catalog not loaded yet (or model no longer offered); keep the id selected
      // so a later catalog load can resolve it instead of silently reverting to default.
      modelSelect.appendChild(new Option(selectedModel, selectedModel));
    }
    modelSelect.value = selectedModel || '';

    const effortSelect = byId('agent-reasoningEffort');
    effortSelect.replaceChildren(new Option('Provider default', ''));
    const current = models.find((m) => m.id === selectedModel);
    for (const option of current?.reasoningEfforts || []) {
      effortSelect.appendChild(new Option(option.effort, option.effort));
    }
    effortSelect.value = selectedEffort || '';

    const speedSelect = byId('agent-speed');
    speedSelect.replaceChildren(new Option('Standard', 'standard'), new Option('Fast', 'fast'));
    const fastOption = speedSelect.lastElementChild;
    const warning = byId('agent-speed-unsupported');
    const fastConfirmedSupported = catalogLoaded && !!current?.supportsFastSpeed;
    const fastConfirmedUnsupported = catalogLoaded && !current?.supportsFastSpeed;
    // Disabled whenever support isn't positively confirmed yet — blocks a *new*
    // Fast pick both while loading and once it's confirmed unsupported, but
    // never clears an already-selected value out from under the user.
    fastOption.disabled = !fastConfirmedSupported;
    speedSelect.value = selectedSpeed === 'fast' ? 'fast' : 'standard';
    // Never silently downgrade a saved Fast preference. While pending, leave it
    // selected with no warning (it may yet be confirmed). Once the catalog
    // positively rules it out, keep it selected but surface the conflict and
    // require the user to explicitly change it (enforced again at submit).
    warning.hidden = !(selectedSpeed === 'fast' && fastConfirmedUnsupported);

    if (!catalogLoaded && accountId) {
      vscode.postMessage({ type: 'loadModels', accountId });
    }
  }

  // Permission mode / approval policy are Codex-only capabilities today (enforced
  // host-side by ChatViewProvider.configurePermissions); hide them for other providers
  // rather than show controls that silently do nothing. Antigravity has no listModels
  // capability at all; Claude's model/reasoningEffort are real CLI flags, just not
  // account-verified — see ClaudeAdapter.listModels().
  function updateCapabilityFieldsVisibility(accountId) {
    const isCodex = providerOf(accountId) === 'codex';
    const isAntigravity = providerOf(accountId) === 'antigravity';
    byId('agent-model').disabled = isAntigravity;
    byId('agent-reasoningEffort').disabled = isAntigravity;
    byId('agent-permissionMode-field').hidden = !isCodex;
    byId('agent-approvalPolicy-field').hidden = !isCodex;
    byId('agent-networkAccess-field').hidden = !isCodex;
    byId('agent-speed-field').hidden = !isCodex;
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
    populateModelOptions(
      byId('agent-accountId').value,
      agent?.model,
      agent?.reasoningEffort,
      agent?.speed,
    );
    updateCapabilityFieldsVisibility(byId('agent-accountId').value);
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
    populateModelOptions(event.target.value, undefined, undefined, undefined);
    updateCapabilityFieldsVisibility(event.target.value);
  });
  byId('agent-model').addEventListener('change', (event) => {
    // Fast's availability is model-level, not account-level; re-evaluate it
    // whenever the model changes, resetting effort/speed for the new model.
    populateModelOptions(byId('agent-accountId').value, event.target.value, undefined, undefined);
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
    if (
      providerOf(accountId) === 'codex' &&
      byId('agent-speed').value === 'fast' &&
      byId('agent-speed').lastElementChild.disabled
    ) {
      errorEl.textContent =
        'Fast speed is not confirmed for the selected model. Choose Standard, or select a model that supports Fast.';
      errorEl.hidden = false;
      return;
    }
    const agent = {
      id: editingId || undefined,
      alias,
      displayName: byId('agent-displayName').value.trim() || undefined,
      role: byId('agent-role').value.trim() || undefined,
      accountId,
      provider: providerOf(accountId),
      instructions: byId('agent-instructions').value.trim() || undefined,
      model: byId('agent-model').value || undefined,
      reasoningEffort: byId('agent-reasoningEffort').value || undefined,
      speed: providerOf(accountId) === 'codex' ? byId('agent-speed').value || undefined : undefined,
      permissionMode: byId('agent-permissionMode').value || undefined,
      approvalPolicy: byId('agent-approvalPolicy').value || undefined,
      networkAccess: byId('agent-networkAccess').checked,
      executionTimeoutSeconds:
        byId('agent-executionTimeoutSeconds').value === ''
          ? undefined
          : Number(byId('agent-executionTimeoutSeconds').value),
      delegationAuthorization: byId('agent-delegationAuthorization').value || undefined,
    };
    if (agent.provider === 'claude' || agent.provider === 'antigravity') {
      const previous = currentState.agents.find((entry) => entry.id === editingId);
      agent.permissionMode =
        previous?.provider === agent.provider ? previous.permissionMode : undefined;
      agent.approvalPolicy =
        previous?.provider === agent.provider ? previous.approvalPolicy : undefined;
      agent.networkAccess =
        previous?.provider === agent.provider ? previous.networkAccess : undefined;
    }
    vscode.postMessage(editingId ? { type: 'updateAgent', agent } : { type: 'createAgent', agent });
  });

  function quotaLine(parent, text, className = 'usage-line') {
    const line = document.createElement('div');
    line.className = className;
    line.textContent = text;
    parent.appendChild(line);
    return line;
  }

  function resetLabel(resetsAt) {
    if (resetsAt === undefined) return 'Reset unavailable';
    return `Resets ${new Date(resetsAt * 1000).toLocaleString()}`;
  }

  function scheduleQuotaReset() {
    clearTimeout(quotaResetTimer);
    if (byId('section-accounts').hidden) return;
    const resets = currentState.accounts.flatMap((account) =>
      (account.quota?.info?.buckets || []).flatMap((bucket) =>
        [bucket.primary, bucket.secondary, bucket.individualLimit]
          .filter((window) => window?.resetsAt !== undefined && window.resetsAt * 1000 > Date.now())
          .map((window) => window.resetsAt * 1000),
      ),
    );
    if (resets.length)
      quotaResetTimer = setTimeout(
        () => {
          renderAccountsList();
          scheduleQuotaReset();
        },
        Math.min(Math.max(1, Math.min(...resets) - Date.now()), 2147483647),
      );
  }

  function renderQuota(parent, account) {
    const quota = account.quota;
    const info = quota?.info;
    const passedReset = info?.buckets.some((bucket) =>
      [bucket.primary, bucket.secondary, bucket.individualLimit].some(
        (window) => window?.resetsAt !== undefined && window.resetsAt * 1000 <= Date.now(),
      ),
    );
    const status =
      info && (passedReset || !account.connected) ? 'stale' : quota?.status || 'unavailable';
    const group = document.createElement('div');
    group.className = 'account-usage';
    group.setAttribute('aria-label', `Usage for ${account.label}`);
    const label = {
      available: 'Usage',
      unavailable: 'Usage unavailable',
      stale: 'Usage stale · last known values',
      exhausted: 'Limit exhausted',
    }[status];
    const header = quotaLine(
      group,
      quota?.refreshing ? `${label} · Refreshing…` : label,
      'usage-status',
    );
    header.dataset.status = status;
    if (quota?.error && quota.error !== 'Provider disconnected') {
      const reason =
        account.provider === 'codex' &&
        quota.error.includes('authentication required to read rate limits')
          ? 'Quota is unavailable for this sign-in method in the current Codex runtime.'
          : 'Quota refresh failed.';
      quotaLine(group, reason).title = quota.error;
    }
    for (const bucket of info?.buckets || []) {
      if (
        !bucket.primary &&
        !bucket.secondary &&
        !bucket.credits &&
        !bucket.individualLimit &&
        !bucket.rateLimitReachedType &&
        bucket.spendControlReached === undefined
      )
        continue;
      quotaLine(group, bucket.name || bucket.id || 'Account usage', 'usage-bucket');
      for (const [kind, window] of [
        ['Primary', bucket.primary],
        ['Secondary', bucket.secondary],
      ]) {
        if (!window) continue;
        const duration =
          window.windowDurationMins === undefined
            ? `${kind} window`
            : window.windowDurationMins % 1440 === 0
              ? `${window.windowDurationMins / 1440}d`
              : window.windowDurationMins % 60 === 0
                ? `${window.windowDurationMins / 60}h`
                : `${window.windowDurationMins.toLocaleString()} min`;
        const remaining = window.remainingPercent.toLocaleString(undefined, {
          maximumSignificantDigits: 12,
        });
        const line = quotaLine(
          group,
          `${duration} · ${remaining}% remaining · ${resetLabel(window.resetsAt)}`,
        );
        line.title = `${kind}: ${window.usedPercent}% used · ${resetLabel(window.resetsAt)}`;
        if (window.remainingPercent <= 0) line.dataset.exhausted = 'true';
      }
      if (bucket.individualLimit) {
        const spend = bucket.individualLimit;
        const remaining =
          spend.limit === 'unlimited'
            ? 'No spend cap'
            : spend.remainingPercent === undefined
              ? 'Remaining unavailable'
              : `${spend.remainingPercent}% remaining`;
        quotaLine(
          group,
          `Spend: ${spend.used} / ${spend.limit}${spend.unit ? ` ${spend.unit}` : ''} · ${remaining} · ${resetLabel(spend.resetsAt)}`,
        );
      }
      if (bucket.credits) {
        const credits = bucket.credits;
        quotaLine(
          group,
          credits.unlimited
            ? 'Credits: unlimited'
            : credits.balance !== undefined
              ? `Credits: ${credits.balance}`
              : credits.hasCredits
                ? 'Credits available · balance unavailable'
                : 'No extra credits reported',
        );
      }
      if (bucket.rateLimitReachedType)
        quotaLine(group, `Provider limit: ${bucket.rateLimitReachedType.replaceAll('_', ' ')}`);
      if (bucket.spendControlReached) quotaLine(group, 'Provider spend limit reached');
    }
    if (info?.ordinaryUsageAllowed !== undefined)
      quotaLine(
        group,
        `Provider reports included usage ${info.ordinaryUsageAllowed ? 'allowed' : 'unavailable'}`,
      );
    if (info?.observedAt !== undefined)
      quotaLine(group, `Last update: ${new Date(info.observedAt).toLocaleString()}`);
    parent.appendChild(group);
  }

  // SIWC is temporarily disabled; an existing non-native Codex account can no longer
  // authenticate/reconnect and needs an explicit migration to Native Codex (see Reauthenticate).
  function isLegacySiwc(account) {
    return (
      account.provider === 'codex' &&
      account.authenticationMethod !== 'native' &&
      currentState.codexSiwcEnabled === false
    );
  }

  // Claude/Antigravity distinguish unsupported/unavailable/unauthenticated/disconnected.
  function accountStatusLabel(account) {
    if (account.provider === 'claude') {
      if (!currentState.claudeAvailable) return 'Unsupported';
      const status = account.claude;
      if (status?.runtime === 'unavailable') return 'Temporarily unavailable';
      if (status?.authentication && !['authenticated', 'unchecked'].includes(status.authentication))
        return 'Unauthenticated';
      return account.connected ? 'Connected' : 'Disconnected';
    }
    if (account.provider === 'antigravity') {
      const status = account.antigravity;
      if (status?.runtime === 'unavailable') return 'Temporarily unavailable';
      if (status?.authentication && !['authenticated', 'unchecked'].includes(status.authentication))
        return 'Unauthenticated';
      return account.connected ? 'Connected' : 'Disconnected';
    }
    return account.connected ? 'Connected' : 'Disconnected';
  }

  function connectionDetails(meta, account, lines, readiness) {
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = 'Connection details';
    details.append(summary);
    details.open = expandedAccounts.has(account.id);
    details.addEventListener('toggle', () => {
      if (details.open) expandedAccounts.add(account.id);
      else expandedAccounts.delete(account.id);
    });
    for (const text of lines) {
      const note = document.createElement('span');
      note.className = 'info-line';
      note.textContent = text;
      details.append(note);
    }
    if (!readiness?.inferenceReady) {
      const warning = document.createElement('span');
      warning.className = 'info-line';
      warning.textContent =
        'Chat blocked · ' +
        (readiness?.inferenceReason || readiness?.runtimeReason || 'Check connection details.');
      meta.append(warning);
    }
    meta.append(details);
  }
  const expandedAccounts = new Set();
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
      subtitle.textContent = `${accountStatusLabel(account)} · ${account.agentCount} agent(s)`;
      subtitle.textContent +=
        account.provider === 'antigravity'
          ? ' · Gemini (Antigravity)'
          : account.provider === 'claude'
            ? ' · Claude (native CLI)'
            : account.provider === 'copilot'
              ? ' · GitHub Copilot'
              : account.provider === 'codex'
                ? account.authenticationMethod === 'native'
                  ? ' · Native Codex'
                  : isLegacySiwc(account)
                    ? ' · SIWC (legacy — migrate to Native Codex)'
                    : ' · SIWC'
                : ' · Unsupported provider';
      meta.append(title, subtitle);
      const grants = (currentState.repositoryGrants ?? []).filter(
        (g) => g.accountId === account.id,
      );
      if (grants.length) {
        const heading = document.createElement('strong');
        heading.textContent = 'Repository permissions';
        meta.append(heading);
        for (const grant of grants) {
          const row = document.createElement('span');
          row.className = 'info-line';
          row.textContent =
            '@' +
            grant.alias +
            ' · ' +
            (grant.mode === 'workspaceWrite' ? 'Read and write' : 'Read only') +
            ' · ' +
            grant.path +
            ' ';
          const revoke = document.createElement('button');
          revoke.className = 'secondary';
          revoke.textContent = 'Revoke';
          revoke.addEventListener('click', () =>
            vscode.postMessage({ type: 'revokeRepositoryGrant', id: grant.id }),
          );
          row.append(revoke);
          meta.append(row);
        }
      }
      if (account.provider === 'claude') {
        const status = account.claude;
        const lines = [
          `Runtime: ${status?.runtime || 'unchecked'}${status?.version ? ` · ${status.version}` : ''}${status?.runtimeReason ? ` · ${status.runtimeReason}` : ''}`,
          `Native authentication: ${status?.authentication || 'unchecked'}${status?.authMethod ? ` (${status.authMethod})` : ''}${status?.authenticationReason ? ` · ${status.authenticationReason}` : ''}`,
          `Inference: ${status?.inferenceReady ? 'ready' : 'blocked'} · ${status?.inferenceReason || 'Readiness is checked separately from account configuration'}`,
          `Delegation: ${status?.delegation || 'blocked'} · ${status?.delegationReason || 'Requires inference readiness, Orpheus authorization and a supported permission ceiling'}`,
        ];
        if (status?.executable) lines.push(`Executable: ${status.executable}`);
        if (status?.configDirectory) lines.push(`Account directory: ${status.configDirectory}`);
        connectionDetails(meta, account, lines, status);
        for (const grant of (currentState.fileGrants || []).filter(
          (g) => g.accountId === account.id,
        )) {
          const agent = currentState.agents.find((a) => a.id === grant.agentId);
          const row = document.createElement('span');
          row.className = 'info-line';
          row.textContent = `@${agent?.alias || grant.agentId} · ${grant.tool} · ${grant.sessionId ? 'Conversation ' + grant.sessionId : 'Always in workspace'} · ${grant.workspace} `;
          const revoke = document.createElement('button');
          revoke.className = 'secondary';
          revoke.textContent = 'Revoke';
          revoke.addEventListener('click', () =>
            vscode.postMessage({ type: 'revokeClaudeFileGrant', id: grant.id }),
          );
          row.append(revoke);
          meta.append(row);
        }
        for (const grant of (currentState.nativeExecutionGrants || []).filter(
          (g) => g.accountId === account.id && !g.revokedAt,
        )) {
          const row = document.createElement('span');
          row.className = 'info-line';
          row.textContent = `Native execution: trusted in ${grant.workspace} since ${new Date(grant.createdAt).toLocaleString()} `;
          const revoke = document.createElement('button');
          revoke.className = 'secondary';
          revoke.textContent = 'Revoke';
          revoke.addEventListener('click', () =>
            vscode.postMessage({ type: 'revokeNativeExecutionGrant', id: grant.id }),
          );
          row.append(revoke);
          meta.append(row);
        }
      }
      if (account.provider === 'antigravity') {
        const status = account.antigravity;
        connectionDetails(
          meta,
          account,
          [
            status?.singleAccountExplanation || 'One native Google account; multiple agents.',
            `Runtime: ${status?.runtime || 'unchecked'}${status?.version ? ` · ${status.version}` : ''}${status?.runtimeReason ? ` · ${status.runtimeReason}` : ''}`,
            `Native Google authentication: ${status?.authentication || 'unchecked'}${status?.identity ? ` · ${status.identity}` : ''}${status?.authenticationReason ? ` · ${status.authenticationReason}` : ''}`,
            `Chat: ${status?.inferenceReady ? 'ready' : 'blocked'} · ${status?.inferenceReason || 'Readiness is checked separately.'}`,
            'Delegation and unverified permission modes are disabled.',
            status?.executable
              ? `Executable: ${status.executable}`
              : 'Set a native executable path if automatic detection fails.',
            `Available models: ${(status?.models || []).map((model) => model.displayName || model.id).join(', ') || 'Not yet discovered'}${status?.modelError ? ` · ${status.modelError}` : ''}`,
          ],
          status,
        );
      }
      // Quota monitoring is unsupported for Claude by design, not a transient failure; the
      // status block above already covers it. Showing "Quota refresh failed" here would mislead.
      if (account.provider !== 'claude') renderQuota(meta, account);

      const actions = document.createElement('div');
      actions.className = 'actions';
      const refreshBtn = document.createElement('button');
      refreshBtn.className = 'secondary';
      refreshBtn.textContent = 'Refresh usage';
      refreshBtn.hidden = account.provider === 'claude';
      refreshBtn.disabled =
        (account.provider === 'antigravity'
          ? account.antigravity?.authentication !== 'authenticated'
          : !account.connected) || !!account.quota?.refreshing;
      refreshBtn.addEventListener('click', () => {
        refreshBtn.disabled = true;
        vscode.postMessage({ type: 'refreshQuota', accountId: account.id });
      });
      const renameBtn = document.createElement('button');
      renameBtn.className = 'secondary';
      renameBtn.textContent = 'Rename';
      // Prompt host-side because VS Code webviews disable window.prompt().
      renameBtn.addEventListener('click', () => {
        vscode.postMessage({ type: 'renameAccount', id: account.id });
      });
      const reauthBtn = document.createElement('button');
      reauthBtn.className = 'secondary';
      reauthBtn.textContent = isLegacySiwc(account)
        ? 'Migrate to Native Codex'
        : (account.provider === 'claude' && account.claude?.authentication !== 'authenticated') ||
            (account.provider === 'antigravity' &&
              account.antigravity?.authentication !== 'authenticated')
          ? 'Authenticate'
          : 'Reauthenticate';
      reauthBtn.disabled =
        account.provider === 'antigravity'
          ? account.antigravity?.runtime !== 'available' ||
            account.antigravity?.authentication === 'inProgress'
          : account.provider === 'claude'
            ? !currentState.claudeAccountManagementAvailable ||
              account.claude?.runtime !== 'available' ||
              account.claude?.authentication === 'inProgress'
            : account.provider !== 'codex';
      reauthBtn.addEventListener('click', () =>
        vscode.postMessage({ type: 'reauthenticateAccount', id: account.id }),
      );
      const disconnectBtn = document.createElement('button');
      disconnectBtn.className = 'danger';
      disconnectBtn.textContent = 'Remove';
      disconnectBtn.addEventListener('click', () => {
        vscode.postMessage({ type: 'disconnectAccount', id: account.id });
      });
      const connectionBtn = document.createElement('button');
      connectionBtn.className = 'secondary';
      connectionBtn.textContent =
        account.provider === 'claude' || account.provider === 'antigravity'
          ? 'Check authentication'
          : account.connected
            ? 'Stop provider'
            : 'Reconnect';
      connectionBtn.disabled =
        account.provider === 'antigravity'
          ? account.antigravity?.authentication === 'inProgress'
          : account.provider === 'claude'
            ? !currentState.claudeAccountManagementAvailable ||
              account.claude?.authentication === 'inProgress'
            : !providerAvailable(account.provider) || (isLegacySiwc(account) && !account.connected);
      connectionBtn.addEventListener('click', () =>
        vscode.postMessage({
          type:
            account.provider !== 'antigravity' && account.connected
              ? 'stopAccountProvider'
              : 'connectAccount',
          id: account.id,
        }),
      );
      actions.append(refreshBtn, renameBtn, reauthBtn, connectionBtn);
      if (account.provider === 'antigravity') {
        const pathButton = document.createElement('button');
        pathButton.className = 'secondary';
        pathButton.textContent = 'Set executable path';
        pathButton.addEventListener('click', () =>
          vscode.postMessage({ type: 'configureAntigravityExecutable' }),
        );
        actions.append(pathButton);
      }
      if (account.authenticationMethod === 'native') {
        const logoutBtn = document.createElement('button');
        logoutBtn.className = 'secondary';
        logoutBtn.textContent = 'Sign out';
        logoutBtn.addEventListener('click', () =>
          vscode.postMessage({ type: 'logoutAccount', id: account.id }),
        );
        actions.append(logoutBtn);
      }
      actions.append(disconnectBtn);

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
    const selectable = currentState.agents.filter(
      (a) => a.status !== 'accountRemoved' && a.provider !== 'antigravity',
    );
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

  const selectedAuthorizationTeammates = new Set();
  let authorizationRoster;
  function renderAuthorizations() {
    const source = currentState.agents.find((a) => a.alias === byId('delegation-fromAlias').value);
    const signature = JSON.stringify([
      source?.id,
      currentState.agents.map((a) => [a.id, a.alias, a.accountId]),
    ]);
    if (signature !== authorizationRoster) {
      authorizationRoster = signature;
      selectedAuthorizationTeammates.clear();
      byId('authorization-teammates').replaceChildren();
      for (const agent of currentState.agents.filter((a) => a.id !== source?.id)) {
        const label = document.createElement('label'),
          check = document.createElement('input');
        check.type = 'checkbox';
        check.addEventListener('change', () => {
          if (check.checked) selectedAuthorizationTeammates.add(agent.id);
          else selectedAuthorizationTeammates.delete(agent.id);
        });
        label.append(
          check,
          document.createTextNode(
            ` ${source?.alias ?? 'Origin'} → @${agent.alias} · ${accountLabel(agent.accountId)}`,
          ),
        );
        byId('authorization-teammates').appendChild(label);
      }
    }
    const list = byId('authorization-list');
    list.replaceChildren();
    for (const grant of currentState.delegationGrants || []) {
      const from = currentState.agents.find((a) => a.id === grant.fromAgentId),
        to = currentState.agents.find((a) => a.id === grant.toAgentId);
      const row = document.createElement('div');
      row.className = 'card';
      const meta = document.createElement('div');
      meta.className = 'meta';
      const title = document.createElement('span');
      title.className = 'title';
      title.textContent = `@${from?.alias ?? grant.fromAgentId} → @${to?.alias ?? grant.toAgentId}`;
      title.title = `Agent IDs: ${grant.fromAgentId} → ${grant.toAgentId}`;
      const accounts = document.createElement('span');
      accounts.className = 'subtitle';
      accounts.textContent = `${accountLabel(grant.fromAccountId)} (${grant.fromProvider}) → ${accountLabel(grant.toAccountId)} (${grant.toProvider})`;
      accounts.title = `Account IDs: ${grant.fromAccountId} → ${grant.toAccountId}`;
      const scope = document.createElement('span');
      scope.className = 'subtitle';
      scope.textContent = `${grant.scope === 'session' ? 'Conversation ' + grant.sessionId : 'Workspace'} · ${grant.workspace ?? 'General conversation'} · ${grant.revokedAt ? 'Inactive: ' + grant.reason : 'Active'}`;
      meta.append(title, accounts, scope);
      const revoke = document.createElement('button');
      revoke.className = 'secondary';
      revoke.textContent = 'Revoke';
      revoke.disabled = !!grant.revokedAt;
      revoke.addEventListener('click', () =>
        vscode.postMessage({ type: 'revokeDelegation', id: grant.id }),
      );
      row.append(meta, revoke);
      list.appendChild(row);
    }
  }
  byId('authorization-grant').addEventListener('click', () => {
    const source = currentState.agents.find((a) => a.alias === byId('delegation-fromAlias').value);
    if (!source || !selectedAuthorizationTeammates.size) return;
    vscode.postMessage({
      type: 'grantDelegation',
      sessionId: currentState.delegationContext?.sessionId,
      fromAgentId: source.id,
      toAgentIds: [...selectedAuthorizationTeammates],
      scope: byId('authorization-scope').value,
      bidirectional: byId('authorization-both').checked,
    });
  });

  function renderDelegationInfo() {
    renderAuthorizations();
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
        `${preview.crossAccount ? (preview.decision === 'allow' ? ' · cross-account transfer authorized by directed grant' : ' · cross-account consent required') : ''}` +
        `${preview.decision === 'allow' ? ' · directed grant ' + (preview.authorizationGrantId || '').slice(0, 8) : preview.decision === 'ask' ? ' · manual approval required' : ''}` +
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
    if (mechanism === 'unavailable') return 'Unavailable outside the extension development host';
    if (mechanism === 'mcp') return 'MCP (local server)';
    if (mechanism === 'mcpPending') return 'MCP awaiting session bridge connection';
    if (mechanism === 'dynamicTools') return 'Dynamic tools (experimental)';
    return 'Not yet connected';
  }

  byId('setting-defaultPromptSubmitMode').addEventListener('change', () =>
    vscode.postMessage({
      type: 'updateSetting',
      key: 'defaultPromptSubmitMode',
      value: byId('setting-defaultPromptSubmitMode').value,
    }),
  );
  function renderSettingsTab() {
    const values = currentState.settingsValues;
    if (values) {
      byId('setting-defaultPromptSubmitMode').value = values.defaultPromptSubmitMode || 'queue';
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
        note.textContent = `MCP failed: ${account.mcpFailureReason}${account.activeMechanism === 'dynamicTools' ? ' — using dynamic tools instead.' : ' — no dynamic-tools fallback for this provider.'}`;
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
        byId('agent-speed').value,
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
      scheduleQuotaReset();
    }
  });

  showSection(document.body.dataset.initialSection || 'agents');
  vscode.postMessage({ type: 'ready' });
})();
