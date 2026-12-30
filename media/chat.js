(function () {
  const api = acquireVsCodeApi();
  const vscode = {
    getState: () => api.getState(),
    setState: (state) => api.setState(state),
    postMessage: (message) =>
      api.postMessage(
        currentState.workspaceId ? { ...message, workspaceId: currentState.workspaceId } : message,
      ),
  };
  const chatKey = (state) =>
    state.workspaceId && state.sessionId
      ? JSON.stringify([state.workspaceId, state.sessionId])
      : state.sessionId;
  const byId = (id) => document.getElementById(id);
  const agentSelect = byId('agent-select');
  const historyEl = byId('history');
  const promptEl = byId('prompt');
  const mentionsEl = byId('mentions');
  const attachmentsEl = byId('attachments');
  const attachBtn = byId('attach');
  const historyListEl = byId('history-list');
  const historyItemsEl = byId('history-items');
  const historySearchEl = byId('history-search');
  let currentState = { accounts: [], agents: [], history: [], pendingApprovals: [], view: 'chat' };
  const saved = vscode.getState() || {};
  promptEl.value = saved.draft || '';
  let selectedSkills = saved.skills || [];
  let quotedSelections = saved.quotes || [];
  const drafts = new Map(saved.drafts || []);
  let skillCatalog;
  let loadingSkills = false;
  let wantsSkills = false;

  // Mirrors src/ui/relativeTime.ts because the webview cannot import host modules.
  function providerAvailable(provider) {
    return (
      provider === 'codex' ||
      provider === 'copilot' ||
      (provider === 'claude' && currentState.claudeAvailable === true) ||
      (provider === 'antigravity' && currentState.antigravityAvailable === true)
    );
  }
  function agentAvailable(agent) {
    return !!agent && providerAvailable(agent.provider) && !agent.executionBlockedReason;
  }
  function formatRelativeTime(iso) {
    const then = new Date(iso).getTime();
    if (Number.isNaN(then)) return '';
    const diff = Date.now() - then;
    const MIN = 60000;
    const HOUR = 60 * MIN;
    const DAY = 24 * HOUR;
    const WEEK = 7 * DAY;
    if (diff < MIN) return 'Just now';
    if (diff < HOUR) return `${Math.floor(diff / MIN)}m ago`;
    if (diff < DAY) return `${Math.floor(diff / HOUR)}h ago`;
    if (diff < WEEK) return `${Math.floor(diff / DAY)}d ago`;
    return new Date(then).toLocaleDateString();
  }

  function save() {
    vscode.setState({
      draft: promptEl.value,
      drafts: [...drafts],
      agent: agentSelect.value,
      skills: selectedSkills,
      quotes: quotedSelections,
      sessionId: chatKey(currentState),
    });
  }

  function resizePrompt() {
    promptEl.style.height = 'auto';
    promptEl.style.height = Math.min(240, Math.max(44, promptEl.scrollHeight || 44)) + 'px';
  }
  resizePrompt();
  function renderQuotedSelections() {
    const list = byId('selected-quotes');
    list.hidden = !quotedSelections.length;
    list.replaceChildren();
    quotedSelections.forEach((quote, index) => {
      const card = document.createElement('div');
      card.className = 'quoted-selection';
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = quote.replace(/\s+/g, ' ').trim() || 'Quoted selection';
      summary.title = 'Review and edit quoted selection';
      const input = document.createElement('textarea');
      input.rows = 4;
      input.value = quote;
      input.setAttribute('aria-label', 'Quoted selection ' + (index + 1));
      input.addEventListener('input', () => {
        quotedSelections[index] = input.value;
        summary.textContent = input.value.replace(/\s+/g, ' ').trim() || 'Quoted selection';
        save();
      });
      details.append(summary, input);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'quiet';
      remove.textContent = '×';
      remove.setAttribute('aria-label', 'Remove quoted selection ' + (index + 1));
      remove.addEventListener('click', () => {
        quotedSelections.splice(index, 1);
        renderQuotedSelections();
        save();
      });
      card.append(details, remove);
      list.appendChild(card);
    });
  }
  renderQuotedSelections();
  const addToChat = byId('add-to-chat');
  let selectedQuote;
  function hideSelectedQuote() {
    selectedQuote = undefined;
    addToChat.hidden = true;
  }
  function showSelectedQuote() {
    const selection = window.getSelection?.();
    const text = selection?.toString();
    if (
      currentState.view !== 'chat' ||
      !text?.trim() ||
      selection.isCollapsed ||
      !selection.rangeCount
    ) {
      hideSelectedQuote();
      return;
    }
    const range = selection.getRangeAt(0);
    if (!historyEl.contains(range.commonAncestorContainer)) {
      hideSelectedQuote();
      return;
    }
    selectedQuote = { text, chat: chatKey(currentState) };
    addToChat.hidden = false;
    const rect = range.getBoundingClientRect();
    const button = addToChat.getBoundingClientRect();
    addToChat.style.left =
      Math.max(8, Math.min(rect.left, window.innerWidth - button.width - 8)) + 'px';
    addToChat.style.top =
      Math.max(
        8,
        Math.min(
          rect.top >= button.height + 14 ? rect.top - button.height - 6 : rect.bottom + 6,
          window.innerHeight - button.height - 8,
        ),
      ) + 'px';
  }
  addToChat.addEventListener('pointerdown', (event) => event.preventDefault());
  addToChat.addEventListener('click', () => {
    const quote = selectedQuote;
    hideSelectedQuote();
    if (!quote || quote.chat !== chatKey(currentState) || currentState.view !== 'chat') return;
    quotedSelections.push(quote.text);
    renderQuotedSelections();
    window.getSelection()?.removeAllRanges();
    renderContext();
    resizePrompt();
    save();
    promptEl.focus?.();
  });
  historyEl.addEventListener('pointerup', showSelectedQuote);
  window.addEventListener('keyup', (event) => {
    if (event.key === 'Escape') hideSelectedQuote();
    else showSelectedQuote();
  });
  window.addEventListener('pointerdown', (event) => {
    if (event.target !== addToChat) hideSelectedQuote();
  });
  window.addEventListener(
    'selectionchange',
    () => {
      if (window.getSelection()?.isCollapsed) hideSelectedQuote();
    },
    true,
  );
  window.addEventListener('scroll', hideSelectedQuote, true);
  window.addEventListener('resize', hideSelectedQuote);
  let pendingPrompt;
  let submissionNumber = 0;
  let submitModeChosen = false;
  byId('submit-mode').addEventListener('change', () => {
    submitModeChosen = true;
    renderExecutionControls();
  });
  function executionFor(alias) {
    const agent = currentState.agents.find((a) => a.alias === alias);
    if (!agent) return undefined;
    if (currentState.agentExecution) return currentState.agentExecution[agent.id];
    if (currentState.activeAgentId && currentState.activeAgentId !== agent.id) return undefined;
    return currentState.activeTaskId
      ? {
          taskId: currentState.activeTaskId,
          turnId: currentState.activeTurnId,
          canSteer: currentState.canSteer,
        }
      : undefined;
  }
  function isWorking(alias) {
    const agent = currentState.agents.find((a) => a.alias === alias);
    return (
      !!executionFor(alias) ||
      (currentState.tasks || []).some(
        (t) => t.agentId === agent?.id && ['running', 'dispatching'].includes(t.status),
      ) ||
      (!currentState.agentExecution &&
        currentState.busy &&
        (!currentState.activeAgentId || currentState.activeAgentId === agent?.id))
    );
  }
  // Only the Codex adapter can target a specific running turn for steering.
  function supportsSteering(agent) {
    return agent?.provider === 'codex';
  }
  let executionControlsSignature;
  function renderExecutionControls() {
    const working = isWorking(agentSelect.value);
    const agent = currentState.agents.find((a) => a.alias === agentSelect.value);
    const execution = executionFor(agentSelect.value);
    const steeringSupported =
      !selectedSkills.length &&
      !discussion &&
      sharingMode() === 'independent' &&
      supportsSteering(agent);
    const preferred = steeringSupported ? byId('submit-mode').value || 'queue' : 'queue';
    const signature = JSON.stringify([
      agent?.id,
      agent?.provider,
      agentAvailable(agent),
      steeringSupported,
      working,
      execution,
      preferred,
      currentState.queuePaused?.[agent?.id],
    ]);
    if (signature === executionControlsSignature) return;
    executionControlsSignature = signature;
    byId('submit-mode').hidden = !working || !steeringSupported;
    byId('submit-mode').title =
      'Queue runs later; Steer adds instructions to the current turn. Cmd/Ctrl+Shift+Enter uses the other mode.';
    byId('stop').hidden = !working;
    byId('stop').disabled = !execution?.taskId;
    byId('agent-status').textContent = agent
      ? '@' +
        agent.alias +
        ' · ' +
        (!agentAvailable(agent)
          ? 'Unavailable'
          : working
            ? 'Working'
            : currentState.queuePaused?.[agent.id]
              ? 'Queue paused · Resume or Run now'
              : 'Available')
      : '';
    byId('stop').title = 'Stop @' + agentSelect.value;
    const setAction = (button, mode, primary) => {
      button.dataset.mode = mode;
      button.textContent = '↑';
      const description = !working
        ? 'Send message'
        : mode === 'steer'
          ? 'Steer: add instructions to this agent’s active turn'
          : 'Queue: run after this agent finishes';
      button.title =
        description +
        (primary
          ? steeringSupported
            ? ' (Enter; Cmd/Ctrl+Shift+Enter uses the other action)'
            : ' (Enter)'
          : '');
      button.setAttribute('aria-label', description);
      button.disabled =
        !agent || !agentAvailable(agent) || (working && mode === 'steer' && !execution?.canSteer);
    };
    setAction(byId('send'), working ? preferred : 'queue', true);
  }
  function agentLabel(agent) {
    const provider =
      { codex: 'Codex', claude: 'Claude', copilot: 'Copilot', antigravity: 'Gemini' }[
        agent.provider
      ] || agent.provider;
    const label = currentState.accounts.find((account) => account.id === agent.accountId)?.label;
    return ['@' + agent.alias, provider, label].filter(Boolean).join(' · ');
  }
  // Keep the native selector as the source of truth and fallback on older webviews.
  const agentPicker = byId('agent-picker');
  const agentMenu = byId('agent-menu');
  const filter = byId('agent-filter');
  const results = byId('agent-results');
  const hasPopover = typeof agentMenu.showPopover === 'function';
  if (hasPopover) {
    agentPicker.hidden = false;
    agentSelect.hidden = true;
  }
  function renderMatches() {
    const query = filter.value.trim().toLowerCase();
    results.replaceChildren();
    for (const agent of currentState.agents) {
      const label = agentLabel(agent);
      if (!label.toLowerCase().includes(query)) continue;
      const item = document.createElement('button');
      item.className = 'quiet';
      item.dataset.provider = agent.provider;
      item.setAttribute('aria-pressed', String(agent.alias === agentSelect.value));
      const name = document.createElement('strong');
      name.textContent = '@' + agent.alias;
      const info = document.createElement('span');
      info.textContent =
        label.slice(name.textContent.length + 3) +
        ' · ' +
        (!agentAvailable(agent)
          ? 'Unavailable'
          : isWorking(agent.alias)
            ? 'Working'
            : currentState.queuePaused?.[agent.id]
              ? 'Paused'
              : 'Available');
      item.append(name, info);
      item.addEventListener('click', () => {
        if (
          !currentState.agents.some(
            (a) => a.id === agent.id && a.alias === agent.alias && a.accountId === agent.accountId,
          )
        )
          return renderMatches();
        agentSelect.value = agent.alias;
        changeAgent();
        agentMenu.hidePopover?.();
        promptEl.focus?.();
      });
      results.appendChild(item);
    }
    if (!results.children.length) results.textContent = 'No matching agents';
  }
  agentMenu.addEventListener('toggle', (event) => {
    if (event.newState !== 'open') return;
    filter.value = '';
    renderMatches();
    filter.focus();
  });
  filter.addEventListener('input', renderMatches);
  agentMenu.addEventListener('keydown', (event) => {
    const items = [filter, ...results.children];
    const index = items.indexOf(event.target);
    if (event.key === 'Enter' && index === 0 && items.length > 1) {
      event.preventDefault();
      items[1].click();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
    }
  });
  byId('workspace-actions').addEventListener('click', () =>
    byId('workspace-actions').hidePopover?.(),
  );
  let dismissedNotice;
  byId('dismiss-notice').addEventListener('click', () => {
    dismissedNotice = byId('error').textContent;
    byId('error').hidden = true;
  });
  let agentRosterSignature;
  function renderAgents() {
    if (document.activeElement === agentSelect) return;
    const roster = JSON.stringify(currentState.agents.map((a) => [a.id, a.alias, a.provider]));
    if (roster !== agentRosterSignature) {
      const selected = agentSelect.value || saved.agent;
      const options = currentState.agents.map((agent) => {
        const existing = [...agentSelect.children].find(
          (option) => option.dataset.agentId === agent.id,
        );
        const option = existing || document.createElement('option');
        option.dataset.agentId = agent.id;
        option.value = agent.alias;
        return option;
      });
      reconcile(agentSelect, options);
      const desired = currentState.agents.some((a) => a.alias === selected)
        ? selected
        : currentState.agents[0]?.alias || '';
      if (agentSelect.value !== desired) agentSelect.value = desired;
      agentRosterSignature = roster;
    }
    currentState.agents.forEach((agent, index) => {
      const option = agentSelect.children[index];
      const label = `${agentLabel(agent)} · ${!agentAvailable(agent) ? 'Unavailable' : isWorking(agent.alias) ? 'Working' : currentState.queuePaused?.[agent.id] ? 'Queue paused' : 'Available'}`;
      if (option.textContent !== label) option.textContent = label;
      const title =
        agent.provider === 'antigravity'
          ? 'Gemini (Antigravity)'
          : agent.provider === 'codex'
            ? 'Codex'
            : agent.provider;

      if (option.title !== title) option.title = title;
    });
  }
  let lastSentComposerAlias;
  function notifyComposerSelection() {
    if (agentSelect.value && agentSelect.value !== lastSentComposerAlias) {
      lastSentComposerAlias = agentSelect.value;
      vscode.postMessage({ type: 'composerAgentSelected', agentAlias: agentSelect.value });
    }
  }
  function permissionLabel(agent) {
    if (agent && !agentAvailable(agent)) return 'Provider unavailable';
    if (agent?.repositoryAccess)
      return (
        agent.repositoryAccess +
        ' · No approval escalation · ' +
        (agent.networkAccess ? 'Network enabled' : 'Network restricted')
      );
    if (agent?.provider === 'antigravity')
      return (
        agent.executionBlockedReason || 'Conversation only · native tools and delegation disabled'
      );
    if (agent?.provider === 'claude')
      return 'Configure file approvals. Native Claude has no Orpheus filesystem or network sandbox';
    if (agent?.provider === 'copilot')
      return `${{ readOnly: 'Ask for approval', workspaceWrite: 'Assisted approvals', dangerFullAccess: 'Allow all tools' }[agent.permissionMode] || 'Ask for approval'} · Copilot tool policy; no OS sandbox guarantee`;
    if (currentState.workspaceFree) return 'Conversation only · Repository access disabled';
    const mode =
      { readOnly: 'Read-only', workspaceWrite: 'Workspace write', dangerFullAccess: 'Full access' }[
        agent?.permissionMode
      ] || 'Read-only';
    const policy =
      {
        never: 'Never ask',
        untrusted: 'Ask for untrusted commands',
        'on-request': 'Ask on request',
      }[agent?.approvalPolicy] || 'Ask on request';
    const source = agent?.permissionsOverridden ? 'This conversation' : 'Agent defaults';
    return `${mode} · ${policy} · ${agent?.networkAccess ? 'Network enabled' : 'Network restricted'} · ${source}`;
  }
  let selectionSignature;
  let contextSignature;
  function renderSelection() {
    const agent = currentState.agents.find((a) => a.alias === agentSelect.value);
    const account = currentState.accounts.find((a) => a.id === agent?.accountId);
    byId('status').textContent = agent?.checkingAccount
      ? 'Checking…'
      : agent && !agentAvailable(agent)
        ? 'Unavailable'
        : account?.connected
          ? 'Connected'
          : currentState.accounts.length
            ? 'Ready to connect'
            : 'Not signed in';
    const messages = [
      currentState.error,
      currentState.warning,
      agent?.executionBlockedReason,
    ].filter(Boolean);
    const notice = messages.join(' ');
    if (notice !== dismissedNotice) dismissedNotice = undefined;
    byId('error').textContent = notice;
    byId('error').hidden = !notice || dismissedNotice === notice;
    byId('status').dataset.state =
      agent && !agentAvailable(agent) ? 'offline' : account?.connected ? 'connected' : 'idle';
    agentPicker.textContent = agent ? '@' + agent.alias : 'Choose agent';
    agentPicker.title = agent ? agentLabel(agent) : 'Choose agent';
    agentPicker.setAttribute('aria-label', 'Choose agent · ' + agentPicker.title);
    agentPicker.dataset.provider = agent?.provider || '';
    agentPicker.disabled = !agent;
    if (
      hasPopover &&
      agentMenu.matches(':popover-open') &&
      !agentMenu.contains(document.activeElement)
    )
      renderMatches();
    const signature = JSON.stringify([
      currentState.sessionId,
      agent,
      currentState.workspaceFree,
      agentAvailable(agent),
      isWorking(agentSelect.value),
    ]);
    if (signature !== selectionSignature) {
      selectionSignature = signature;
      byId('model').textContent = agent?.model || 'Default model';
      byId('reasoning').textContent = agent?.reasoningEffort || 'Default reasoning';
      const permission = byId('permissions');
      permission.title = `@${agent?.alias || 'Agent'} · ${permissionLabel(agent)}${agent?.provider === 'claude' || agent?.provider === 'antigravity' ? '.' : '. Change for this conversation only.'}`;
      permission.setAttribute('aria-label', permission.title);
      permission.dataset.mode =
        agent?.provider === 'copilot' ||
        agent?.provider === 'claude' ||
        agent?.provider === 'antigravity'
          ? 'provider'
          : currentState.workspaceFree
            ? 'conversation'
            : agent?.permissionMode || 'readOnly';
      byId('permission-label').textContent =
        agent && !agentAvailable(agent)
          ? 'Unavailable'
          : agent?.provider === 'antigravity'
            ? 'Conversation only'
            : agent?.provider === 'claude'
              ? 'File approvals'
              : agent?.provider === 'copilot'
                ? {
                    readOnly: 'Tool approvals',
                    workspaceWrite: 'Assisted',
                    dangerFullAccess: 'Allow all tools',
                  }[agent.permissionMode] || 'Tool approvals'
                : currentState.workspaceFree
                  ? 'Chat only'
                  : {
                      readOnly: 'Read-only',
                      workspaceWrite: 'Workspace',
                      dangerFullAccess: 'Full access',
                    }[agent?.permissionMode] || 'Read-only';
      const working = isWorking(agentSelect.value);
      byId('compact-context').disabled =
        working ||
        !agent ||
        !agentAvailable(agent) ||
        ['claude', 'antigravity'].includes(agent.provider);
      for (const id of ['permissions', 'model', 'reasoning'])
        byId(id).disabled =
          working ||
          !agent ||
          !agentAvailable(agent) ||
          // Antigravity has no listModels capability at all; Claude's model/reasoning are
          // real CLI flags (--model/--effort), just not account-verified — see
          // ClaudeAdapter.listModels(). Claude exposes only file approval settings.
          (id !== 'permissions' && agent.provider === 'antigravity') ||
          (id === 'permissions' && !['codex', 'copilot', 'claude'].includes(agent.provider));
      for (const id of ['model', 'reasoning'])
        byId(id).title = working
          ? 'Available after this turn finishes; changes apply to the next turn'
          : 'Select ' + id + ' for the next turn';
    }
    const usage =
      agent && currentState.contextUsage ? currentState.contextUsage[agent.id] : undefined;
    const usageSignature = JSON.stringify([agent?.id, usage]);
    if (usageSignature === contextSignature) return;
    contextSignature = usageSignature;
    byId('context-bar').hidden = !usage;
    if (usage) {
      const pct =
        usage.modelContextWindow != null
          ? Math.round((usage.totalTokens / usage.modelContextWindow) * 100)
          : undefined;
      const contextBtn = byId('context-usage');
      contextBtn.textContent =
        pct != null ? `${pct}% context` : `${usage.totalTokens.toLocaleString()} tokens`;
      contextBtn.style?.setProperty(
        '--context-angle',
        `${pct == null ? 0 : Math.max(0, Math.min(100, pct)) * 3.6}deg`,
      );
      contextBtn.dataset.known = String(pct != null);
      contextBtn.title = `${usage.totalTokens.toLocaleString()} tokens${usage.modelContextWindow != null ? ` of ${usage.modelContextWindow.toLocaleString()}` : ''}${pct != null ? ` (${pct}%)` : ''} — as of ${formatRelativeTime(usage.observedAt)}`;
    }
    if (usage) byId('context-usage').setAttribute('aria-label', byId('context-usage').title);
  }
  let nextClipboardRequest = 0;
  const clipboardScope = Date.now();
  let clipboardStatusRequest;
  const clipboardRequests = new Map();
  const copyTimers = new WeakMap();
  function copyText(type, text, button) {
    if (button && [...clipboardRequests.values()].includes(button)) return;
    const requestId = `copy-${clipboardScope}-${++nextClipboardRequest}`;
    if (button) {
      button.dataset.copyTitle ||= button.title;
      if (copyTimers.has(button)) clearTimeout(copyTimers.get(button));
      button.setAttribute('aria-busy', 'true');
      button.dataset.copyState = 'pending';
    }
    clipboardRequests.set(requestId, button);
    vscode.postMessage({ type, text, requestId });
  }
  function clipboardResult(message) {
    if (!clipboardRequests.has(message.requestId)) return;
    const button = clipboardRequests.get(message.requestId);
    clipboardRequests.delete(message.requestId);
    const status = byId('clipboard-status');
    clipboardStatusRequest = message.requestId;
    status.textContent = message.ok ? 'Copied to clipboard' : 'Could not copy to clipboard';
    if (!button) return;
    button.setAttribute('aria-busy', 'false');
    button.dataset.copyState = message.ok ? 'copied' : 'failed';
    OrpheusMarkdown.setButtonIcon(button, message.ok ? 'done' : 'copy');
    button.title = message.ok ? 'Copied to clipboard' : 'Copy failed; try again';
    button.setAttribute('aria-label', button.title);
    copyTimers.set(
      button,
      setTimeout(() => {
        OrpheusMarkdown.setButtonIcon(button, 'copy');
        button.title = button.dataset.copyTitle;
        button.setAttribute('aria-label', button.title);
        delete button.dataset.copyState;
        if (clipboardStatusRequest === message.requestId) status.textContent = '';
      }, 2000),
    );
  }
  const markdownActions = {
    openFile: (reference) =>
      vscode.postMessage({ type: 'openFile', sessionId: currentState.sessionId, reference }),
    openExternal: (url) => vscode.postMessage({ type: 'openExternal', url }),
    copyCode: (text, button) => copyText('copyCode', text, button),
  };
  const rowCache = new Map();
  const partCache = new Map();
  const approvalCache = new Map();
  const planRows = new Map();
  const planEditors = new Map();
  const planLastStatus = new Map();
  let planDismissedRow;
  let planSignature;
  let planPreviewRequestToken = 0;
  const expanded = new Map();
  const activityGroups = new Map();
  let renderedSession;

  function reconcile(parent, children) {
    children.forEach((child, index) => {
      if (parent.children[index] !== child)
        parent.insertBefore(child, parent.children[index] || null);
    });
    while (parent.children.length > children.length) parent.lastElementChild.remove();
  }
  function shortPath(path) {
    if (!path) return '';
    if (
      currentState.workspacePath &&
      (path === currentState.workspacePath ||
        path.startsWith(`${currentState.workspacePath}/`) ||
        path.startsWith(`${currentState.workspacePath}\\`))
    )
      return path === currentState.workspacePath
        ? currentState.workspaceLabel
        : path.slice(currentState.workspacePath.length + 1);
    return path.split(/[\\/]/).filter(Boolean).slice(-2).join('/');
  }
  function elapsed(milliseconds) {
    const seconds = Math.max(0, Math.floor(milliseconds / 1000));
    return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  }
  function elapsedNode(start, end, duration) {
    const node = document.createElement('span');
    node.className = 'elapsed';
    if (typeof duration === 'number') node.textContent = elapsed(duration);
    else if (typeof start === 'number') {
      node.textContent = elapsed((end ?? Date.now()) - start);
      if (end === undefined) node.dataset.elapsedStart = String(start);
    }
    return node;
  }
  function details(key, title, open = false) {
    const node = document.createElement('details');
    node.open = expanded.get(key) ?? open;
    node.addEventListener('toggle', () => expanded.set(key, node.open));
    const summary = document.createElement('summary');
    summary.textContent = title;
    node.appendChild(summary);
    return node;
  }
  function contextLine(label, value, full) {
    const line = document.createElement('div');
    line.className = 'execution-context';
    line.textContent = `${label}: ${value}`;
    if (full) line.title = full;
    return line;
  }
  // Only inspect top-level rendered Markdown. Quotes, code and tool output are inert.
  function replyQuestions(body) {
    const questions = [];
    for (const segment of body.children) {
      if (segment.className !== 'markdown message-segment') continue;
      let title;
      for (const block of segment.children) {
        const tag = block.tagName.toLowerCase();
        if (title && (tag === 'ul' || tag === 'ol') && block.children.length >= 2) {
          const items = Array.from(block.children);
          const options = items.map((item) => item.textContent.trim());
          if (
            options.every(Boolean) &&
            !items.some((item) => item.firstElementChild?.tagName.toLowerCase() === 'input')
          )
            questions.push({ title, options });
        }
        title = /^(p|h[1-6])$/.test(tag) ? block.textContent.trim() : '';
        if (!/[?？]$/.test(title)) title = '';
      }
    }
    return questions;
  }

  const replyPanel = document.createElement('section');
  replyPanel.id = 'reply-choices';
  replyPanel.className = 'approval question-card';
  replyPanel.setAttribute('aria-label', 'Reply to questions');
  replyPanel.hidden = true;
  const composer = byId('composer');
  composer.parentElement.insertBefore(replyPanel, composer);
  let choiceState;
  let liveChoiceRow;
  function renderReplyChoices(row) {
    const panel = replyPanel;
    if (!row) {
      choiceState = undefined;
      panel.hidden = true;
      panel.replaceChildren();
      return;
    }
    const key = JSON.stringify([chatKey(currentState), row.node.dataset.key, row.sourceId]);
    const previous = choiceState?.key === key ? choiceState : undefined;
    if (previous?.dismissed) return;
    const questions = replyQuestions(row.body);
    const signature = JSON.stringify(questions);
    if (previous?.signature === signature) return;
    const answers = questions.map((question, i) =>
      JSON.stringify(previous?.questions[i]) === JSON.stringify(question)
        ? previous.answers[i]
        : '',
    );
    const unanswered = answers.findIndex((a) => !a);
    let page = Math.min(
      Math.max(0, previous?.page || 0),
      unanswered < 0 ? questions.length - 1 : unanswered,
    );
    choiceState = { key, signature, questions, answers, page };
    panel.hidden = true;
    panel.replaceChildren();
    if (!questions.length) return;
    function show() {
      choiceState.page = page;
      const question = questions[page];
      panel.replaceChildren();
      const body = document.createElement('div');
      body.className = 'choice-body';
      const header = document.createElement('div');
      header.className = 'choice-header';
      const progress = document.createElement('strong');
      progress.textContent =
        '@' + row.sourceAlias + ' · Question ' + (page + 1) + ' of ' + questions.length;
      progress.setAttribute('aria-live', 'polite');
      header.appendChild(progress);
      function button(parent, label, action) {
        const control = document.createElement('button');
        control.type = 'button';
        control.className = 'quiet';
        control.textContent = label;
        control.addEventListener('click', action);
        parent.appendChild(control);
        return control;
      }
      button(header, 'Dismiss', () => {
        choiceState.dismissed = true;
        panel.hidden = true;
      });
      const title = document.createElement('strong');
      title.textContent = question.title;
      body.appendChild(title);
      panel.append(header, body);
      const input = document.createElement('input');
      input.placeholder = 'Write your own answer';
      input.setAttribute('aria-label', input.placeholder);
      const controls = document.createElement('div');
      controls.className = 'choice-controls';
      button(controls, 'Back', () => {
        page--;
        show();
      }).disabled = page === 0;
      const last = page === questions.length - 1;
      const next = button(controls, last ? 'Review answers' : 'Next', () => {
        if (!last) {
          page++;
          show();
          return;
        }
        if (pendingPrompt || discussion || selectedAgentId() !== row.sourceId) {
          hint.textContent =
            'Return to @' + row.sourceAlias + ' in the composer to review your answers.';
          return;
        }
        const reply = answers.map((answer, i) => questions[i].title + '\n' + answer).join('\n\n');
        promptEl.value = promptEl.value ? promptEl.value + '\n\n' + reply : reply;
        resizePrompt();
        renderContext();
        save();
        choiceState.dismissed = true;
        panel.hidden = true;
        promptEl.focus?.();
      });
      next.className = '';
      const hint = document.createElement('div');
      hint.className = 'execution-context';
      hint.setAttribute('role', 'status');
      const buttons = question.options.map((option, i) => {
        const control = button(body, option, () => {
          input.value = '';
          select(option);
        });
        control.className = 'quiet approval-option';
        control.dataset.number = String(i + 1);
        return control;
      });
      function select(value) {
        answers[page] = value;
        next.disabled = !value;
        buttons.forEach((control, i) =>
          control.setAttribute('aria-pressed', String(question.options[i] === value)),
        );
      }
      if (!question.options.includes(answers[page])) input.value = answers[page];
      input.addEventListener('input', () => select(input.value.trim()));
      select(answers[page]);
      const actions = document.createElement('div');
      actions.className = 'choice-actions';
      actions.append(input, hint, controls);
      panel.appendChild(actions);
    }
    show();
    panel.hidden = false;
  }

  const jumpRequest = byId('jump-request');
  let requests = [];
  let lastRequest;
  jumpRequest.addEventListener('click', () => {
    if (!requests.length) return;
    lastRequest = requests[(requests.indexOf(lastRequest) + 1) % requests.length];
    lastRequest.tabIndex = -1;
    lastRequest.scrollIntoView?.({ block: 'start' });
    lastRequest.focus?.({ preventScroll: true });
  });
  const questions = new Map();
  function renderQuestion(entry) {
    const signature = JSON.stringify(entry);
    const cached = questions.get(entry.id);
    if (cached?.signature === signature) return cached.card;
    const card = document.createElement('section');
    card.className = 'approval question-card';
    card.setAttribute('role', 'group');
    card.setAttribute('aria-label', 'Question from @' + entry.alias);
    const line = (text, cls = '') => {
      const node = document.createElement('div');
      node.className = cls;
      node.textContent = text;
      card.appendChild(node);
    };
    const controls = [];
    const button = (label, action, index) => {
      const control = document.createElement('button');
      control.className = 'approval-option quiet';
      control.textContent = label;
      control.disabled = !!entry.working;
      controls.push(control);
      control.addEventListener('click', () => {
        questions.delete(entry.id);
        for (const other of controls) other.disabled = true;
        vscode.postMessage({ type: 'questionAction', id: entry.id, action, index });
      });
      card.appendChild(control);
    };
    const q = entry.question;
    line(
      '@' +
        entry.alias +
        ' · ' +
        (q.header || 'Question') +
        ' · ' +
        (entry.index + 1) +
        ' of ' +
        entry.count,
      'approval-title',
    );
    if (!entry.blocking) line('The agent may continue while you decide.', 'execution-context');
    line(q.question);
    for (const [index, option] of (q.options || []).entries())
      button(
        index + 1 + '. ' + option.label + (option.description ? '\n' + option.description : ''),
        'option',
        index,
      );
    for (const review of entry.reviews) {
      line('@' + review.alias + ' · Advice', 'approval-title');
      line(review.text, 'question-review');
      if (review.recommendation !== undefined)
        button(
          'Accept recommendation · ' + q.options[review.recommendation].label,
          'option',
          review.recommendation,
        );
    }
    if (entry.error) line(entry.error, 'question-error');
    if (entry.working) line('Waiting for input or advice…', 'execution-context');
    button('Write my own answer', 'custom');
    if (!q.isSecret) {
      button(entry.reviews.length ? 'Discuss further' : 'Ask another agent', 'consult');
      button('Discuss with multiple agents', 'discuss');
    }
    button('Skip question', 'skip');
    questions.set(entry.id, { signature, card });
    return card;
  }
  function renderApproval(approval) {
    const cached = approvalCache.get(approval.requestId);
    if (cached) return cached;
    const card = document.createElement('section');
    card.className = 'approval';
    card.setAttribute('role', 'group');
    card.setAttribute('aria-label', `Approval requested by @${approval.agentAlias || 'Agent'}`);
    const title = document.createElement('div');
    title.className = 'approval-title';
    title.textContent = `@${approval.agentAlias || 'Agent'} · Approval`;
    card.appendChild(title);
    if (approval.cwd) card.appendChild(contextLine('In', shortPath(approval.cwd), approval.cwd));
    if (approval.reason) {
      const reason = document.createElement('div');
      reason.className = 'approval-reason';
      reason.textContent = approval.reason;
      card.appendChild(reason);
    }
    if (approval.command) {
      const command = details(`approval-command:${approval.requestId}`, 'Command');
      command.appendChild(OrpheusMarkdown.codeBlock(approval.command, 'shell', markdownActions));
      card.appendChild(command);
    } else card.appendChild(contextLine('Action', approval.summary));
    for (const [index, option] of (approval.options || []).entries())
      if (option.detail) {
        const proposal = details(
          `approval-rule:${approval.requestId}:${option.id}`,
          `${index + 1}. ${option.detailLabel || 'Option details'}`,
        );
        proposal.appendChild(OrpheusMarkdown.codeBlock(option.detail, 'json', markdownActions));
        card.appendChild(proposal);
      }
    const context = {
      ...(approval.context || {}),
      workingDirectory: approval.cwd,
      turnId: approval.turnId,
      itemId: approval.itemId,
    };
    if (Object.values(context).some((value) => value !== undefined)) {
      const claude = approval.method === 'claude/can_use_tool';
      const more = details(
        `approval-context:${approval.requestId}`,
        claude ? 'Tool input' : 'Context',
      );
      if (claude) more.open = true;
      const pre = document.createElement('pre');
      pre.textContent = JSON.stringify(context, null, 2);
      more.appendChild(pre);
      card.appendChild(more);
    }
    const actions = document.createElement('div');
    actions.className = 'approval-actions';
    const options = approval.options || [
      { id: 'approve', label: 'Allow once' },
      { id: 'deny', label: 'Deny' },
    ];
    options.forEach((option, index) => {
      const button = document.createElement('button');
      button.className = index === 0 ? 'approval-option' : 'approval-option quiet';
      button.textContent = `${index + 1}. ${option.label}`;
      button.addEventListener('click', () => {
        for (const control of actions.children) control.disabled = true;
        vscode.postMessage({
          type: 'resolveApproval',
          requestId: approval.requestId,
          decision: option.id,
        });
      });
      actions.appendChild(button);
    });
    card.appendChild(actions);
    approvalCache.set(approval.requestId, card);
    return card;
  }
  function assigneeLabel(assignee) {
    switch (assignee?.status) {
      case 'eligible':
        return 'ready to delegate';
      case 'requiresAuthorization':
        return 'will ask for approval';
      case 'unavailable':
        return 'unavailable';
      case 'unknownAgent':
        return 'no longer configured';
      case 'self':
        return 'proposer';
      default:
        return '';
    }
  }
  function buildPlanEditor(plan, sessionId) {
    const form = document.createElement('div');
    form.className = 'plan-editor';
    const revision = plan.revision;
    const objectiveInput = document.createElement('textarea');
    objectiveInput.className = 'plan-objective-input';
    objectiveInput.setAttribute('aria-label', 'Plan objective');
    objectiveInput.value = plan.objective;
    form.appendChild(objectiveInput);
    const datalistId = 'plan-alias-options-' + plan.id;
    const datalist = document.createElement('datalist');
    datalist.id = datalistId;
    for (const a of currentState.agents || []) {
      const option = document.createElement('option');
      option.value = a.alias;
      datalist.appendChild(option);
    }
    form.appendChild(datalist);
    const taskRows = plan.tasks.map((task) => {
      const row = document.createElement('div');
      row.className = 'plan-task-editor';
      const description = document.createElement('textarea');
      description.value = task.description;
      description.placeholder = 'Description';
      description.setAttribute('aria-label', `Task ${task.id} description`);
      const criteria = document.createElement('textarea');
      criteria.value = task.acceptanceCriteria;
      criteria.placeholder = 'Acceptance criteria';
      criteria.setAttribute('aria-label', `Task ${task.id} acceptance criteria`);
      const assignee = document.createElement('input');
      assignee.value = task.suggestedAssigneeAlias || '';
      assignee.placeholder = 'Suggested assignee alias (optional)';
      assignee.setAttribute('list', datalistId);
      assignee.setAttribute('aria-label', `Task ${task.id} suggested assignee`);
      const dependsOn = document.createElement('input');
      dependsOn.value = (task.dependsOn || []).join(', ');
      dependsOn.placeholder = 'Depends on (comma-separated task ids)';
      dependsOn.setAttribute('aria-label', `Task ${task.id} dependencies`);
      row.append(description, criteria, assignee, dependsOn);
      return { id: task.id, description, criteria, assignee, dependsOn, row };
    });
    for (const t of taskRows) form.appendChild(t.row);
    const actions = document.createElement('div');
    actions.className = 'plan-actions';
    const cancel = document.createElement('button');
    cancel.className = 'quiet';
    cancel.textContent = 'Cancel';
    cancel.addEventListener('click', () => {
      planEditors.delete(plan.id);
      planSignature = undefined;
      render();
    });
    const save = document.createElement('button');
    save.className = 'approval-option';
    save.textContent = 'Save changes';
    save.addEventListener('click', () => {
      save.disabled = true;
      cancel.disabled = true;
      const tasks = taskRows.map((t) => ({
        id: t.id,
        description: t.description.value,
        acceptanceCriteria: t.criteria.value,
        suggestedAssigneeAlias: t.assignee.value.trim() || undefined,
        dependsOn: t.dependsOn.value
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      }));
      vscode.postMessage({
        type: 'editPlan',
        sessionId,
        planId: plan.id,
        revision,
        objective: objectiveInput.value,
        tasks,
      });
      planEditors.delete(plan.id);
      planSignature = undefined;
    });
    actions.append(cancel, save);
    form.appendChild(actions);
    return form;
  }
  function planAssigneeSummary(plan) {
    const aliases = [...new Set(plan.tasks.map((t) => t.suggestedAssigneeAlias).filter(Boolean))];
    return aliases.length ? aliases.map((a) => '@' + a).join(', ') : 'Unassigned';
  }
  function renderPlanTaskList(plan, preview) {
    const list = document.createElement('ol');
    list.className = 'plan-tasks';
    for (const task of plan.tasks) {
      const item = document.createElement('li');
      item.className = 'plan-task';
      const description = document.createElement('div');
      description.className = 'plan-task-description';
      description.textContent = task.description;
      item.appendChild(description);
      const criteria = document.createElement('div');
      criteria.className = 'plan-task-criteria';
      criteria.textContent = 'Acceptance: ' + task.acceptanceCriteria;
      item.appendChild(criteria);
      const meta = document.createElement('div');
      meta.className = 'plan-task-meta';
      const assignee = preview?.assignees?.[task.id];
      const assigneeSpan = document.createElement('span');
      assigneeSpan.className = 'plan-task-assignee';
      assigneeSpan.textContent = task.suggestedAssigneeAlias
        ? `@${task.suggestedAssigneeAlias}` + (assignee ? ` · ${assigneeLabel(assignee)}` : '')
        : 'Unassigned';
      meta.appendChild(assigneeSpan);
      if (task.dependsOn?.length) {
        const depends = document.createElement('span');
        depends.className = 'plan-task-depends';
        depends.textContent = 'Depends on: ' + task.dependsOn.join(', ');
        meta.appendChild(depends);
      }
      const run = plan.execution?.taskRuns[task.id];
      if (run) {
        const progress = document.createElement('span');
        progress.className = 'plan-task-progress plan-task-progress-' + run.status;
        progress.textContent = PLAN_TASK_RUN_LABEL[run.status] || run.status;
        meta.appendChild(progress);
      }
      item.appendChild(meta);
      if (assignee?.reason) {
        const reason = document.createElement('div');
        reason.className = 'plan-task-reason';
        reason.textContent = assignee.reason;
        item.appendChild(reason);
      }
      list.appendChild(item);
    }
    return list;
  }
  const PLAN_STATUS_LABEL = {
    pending: 'Pending',
    approved: 'Approved',
    rejected: 'Rejected',
    cancelled: 'Cancelled',
  };
  const PLAN_TASK_RUN_LABEL = {
    pending: 'Queued',
    dispatching: 'Starting…',
    running: 'Running',
    completed: 'Completed',
    failed: 'Failed',
    interrupted: 'Interrupted',
    cancelled: 'Cancelled',
  };
  const EXECUTION_STATUS_LABEL = {
    running: 'Running',
    pausing: 'Pausing…',
    paused: 'Paused',
    cancelling: 'Stopping…',
    cancelled: 'Stopped',
    completed: 'Execution completed',
    failed: 'Execution failed',
  };
  function renderPlan(plan, sessionId) {
    const isNew = !planRows.has(plan.id);
    const previousStatus = planLastStatus.get(plan.id);
    planLastStatus.set(plan.id, plan.status);
    const row = planRows.get(plan.id) || document.createElement('details');
    planRows.set(plan.id, row);
    if (isNew) row.open = plan.status === 'pending';
    // Collapse once on any status transition; never re-force it after that.
    else if (previousStatus !== undefined && previousStatus !== plan.status) row.open = false;
    row.className = 'plan-card plan-' + plan.status;
    row.replaceChildren();

    const summary = document.createElement('summary');
    summary.className = 'plan-summary';
    summary.setAttribute('aria-label', 'Collaboration plan: ' + plan.objective);
    const line = document.createElement('div');
    line.className = 'plan-summary-line';
    const badge = document.createElement('span');
    badge.className = 'plan-badge plan-badge-' + plan.status;
    badge.textContent = PLAN_STATUS_LABEL[plan.status] || plan.status;
    const objective = document.createElement('span');
    objective.className = 'plan-objective';
    objective.textContent = plan.objective;
    line.append(badge, objective);
    const meta = document.createElement('div');
    meta.className = 'plan-summary-meta';
    const executionLabel = plan.execution
      ? EXECUTION_STATUS_LABEL[plan.execution.status]
      : undefined;
    meta.textContent =
      `${plan.tasks.length} task${plan.tasks.length === 1 ? '' : 's'} · ` +
      planAssigneeSummary(plan) +
      (executionLabel ? ` · ${executionLabel}` : '');
    summary.append(line, meta);
    row.appendChild(summary);

    const body = document.createElement('div');
    body.className = 'plan-body';

    const editor = planEditors.get(plan.id);
    if (editor && plan.status === 'pending') {
      body.appendChild(editor);
      row.appendChild(body);
      return row;
    }

    const preview =
      plan.status === 'pending' &&
      currentState.planPreview &&
      !currentState.planPreview.error &&
      currentState.planPreview.plan?.id === plan.id
        ? currentState.planPreview
        : undefined;
    body.appendChild(renderPlanTaskList(plan, preview));

    if (plan.status === 'pending') {
      if (!preview) {
        planPreviewRequestToken += 1;
        vscode.postMessage({
          type: 'previewPlan',
          sessionId,
          planId: plan.id,
          token: planPreviewRequestToken,
        });
      }
      const actions = document.createElement('div');
      actions.className = 'plan-actions';
      const edit = document.createElement('button');
      edit.className = 'quiet';
      edit.textContent = 'Edit';
      edit.addEventListener('click', () => {
        planEditors.set(plan.id, buildPlanEditor(plan, sessionId));
        planSignature = undefined;
        render();
      });
      const reject = document.createElement('button');
      reject.className = 'approval-option quiet';
      reject.textContent = 'Reject';
      const approve = document.createElement('button');
      approve.className = 'approval-option';
      approve.textContent = 'Approve';
      const decide = (decision) => {
        edit.disabled = reject.disabled = approve.disabled = true;
        vscode.postMessage({
          type: 'decidePlan',
          sessionId,
          planId: plan.id,
          revision: plan.revision,
          decision,
        });
      };
      reject.addEventListener('click', () => decide('rejected'));
      approve.addEventListener('click', () => decide('approved'));
      actions.append(edit, reject, approve);
      body.appendChild(actions);
    } else {
      const note = document.createElement('div');
      note.className = 'plan-status-note';
      note.textContent =
        plan.status === 'approved'
          ? 'Approved — approval alone does not start execution or grant delegation authorization.'
          : plan.status === 'cancelled'
            ? 'Cancelled' +
              (plan.cancellationReason ? `: ${plan.cancellationReason}` : '') +
              '. It can no longer be approved or executed.'
            : plan.decisionReason
              ? `Rejected: ${plan.decisionReason}`
              : 'Rejected.';
      body.appendChild(note);
      const actions = document.createElement('div');
      actions.className = 'plan-actions';
      if (plan.status === 'approved') {
        const execStatus = plan.execution?.status;
        if (execStatus === 'running' || execStatus === 'pausing') {
          const pause = document.createElement('button');
          pause.className = 'quiet';
          pause.textContent = 'Pause';
          pause.disabled = execStatus === 'pausing';
          pause.addEventListener('click', () => {
            pause.disabled = true;
            vscode.postMessage({ type: 'pausePlanExecution', sessionId, planId: plan.id });
          });
          actions.appendChild(pause);
        }
        if (execStatus === 'running' || execStatus === 'pausing' || execStatus === 'cancelling') {
          const stop = document.createElement('button');
          stop.className = 'quiet';
          stop.textContent = 'Stop';
          stop.disabled = execStatus === 'cancelling';
          stop.addEventListener('click', () => {
            stop.disabled = true;
            vscode.postMessage({ type: 'cancelPlanExecution', sessionId, planId: plan.id });
          });
          actions.appendChild(stop);
        }
        if (!execStatus || execStatus === 'paused' || execStatus === 'failed') {
          const retryStep = Object.entries(plan.execution?.taskRuns ?? {}).find(
            ([, run]) => run.status === 'interrupted' || run.status === 'cancelled',
          );
          const start = document.createElement('button');
          start.className = 'approval-option';
          start.textContent = retryStep
            ? `Retry task "${retryStep[0]}" and resume`
            : execStatus
              ? 'Resume execution'
              : 'Start execution';
          start.addEventListener('click', () => {
            start.disabled = true;
            vscode.postMessage(
              retryStep
                ? {
                    type: 'startPlanExecution',
                    sessionId,
                    planId: plan.id,
                    retryInterruptedTaskId: retryStep[0],
                  }
                : { type: 'startPlanExecution', sessionId, planId: plan.id },
            );
          });
          actions.appendChild(start);
        }
        const cancel = document.createElement('button');
        cancel.className = 'quiet';
        cancel.textContent = 'Cancel plan';
        cancel.disabled = execStatus === 'running' || execStatus === 'pausing';
        cancel.addEventListener('click', () => {
          cancel.disabled = true;
          vscode.postMessage({
            type: 'cancelPlan',
            sessionId,
            planId: plan.id,
            revision: plan.revision,
          });
        });
        actions.appendChild(cancel);
      }
      const dismiss = document.createElement('button');
      dismiss.className = 'quiet';
      dismiss.textContent = 'Dismiss';
      dismiss.addEventListener('click', () => {
        dismiss.disabled = true;
        vscode.postMessage({ type: 'dismissPlan', sessionId, planId: plan.id, dismissed: true });
      });
      actions.appendChild(dismiss);
      body.appendChild(actions);
    }
    row.appendChild(body);
    return row;
  }
  function renderDismissedPlans(dismissed, sessionId) {
    const row = planDismissedRow || document.createElement('details');
    planDismissedRow = row;
    row.className = 'plan-dismissed';
    row.replaceChildren();
    const summary = document.createElement('summary');
    summary.textContent = `${dismissed.length} dismissed plan${dismissed.length === 1 ? '' : 's'}`;
    row.appendChild(summary);
    const list = document.createElement('div');
    list.className = 'plan-dismissed-list';
    for (const plan of dismissed) {
      const item = document.createElement('div');
      item.className = 'plan-dismissed-item';
      const label = document.createElement('span');
      label.textContent = `${PLAN_STATUS_LABEL[plan.status] || plan.status} · ${plan.objective}`;
      const reopen = document.createElement('button');
      reopen.className = 'quiet';
      reopen.textContent = 'Reopen';
      reopen.addEventListener('click', () => {
        reopen.disabled = true;
        vscode.postMessage({ type: 'dismissPlan', sessionId, planId: plan.id, dismissed: false });
      });
      item.append(label, reopen);
      list.appendChild(item);
    }
    row.appendChild(list);
    return row;
  }
  function renderPlans() {
    const container = byId('plan-panel');
    const sessionId = currentState.sessionId;
    const allPlans = (currentState.plans || []).filter(Boolean);
    const visible = allPlans.filter((p) => !p.dismissed);
    const dismissed = allPlans.filter((p) => p.dismissed);
    for (const id of [...planEditors.keys()])
      if (!visible.some((p) => p.id === id && p.status === 'pending')) planEditors.delete(id);
    const signature = JSON.stringify([
      sessionId,
      [...planEditors.keys()],
      currentState.planPreviewToken,
      visible.map((p) => [p.id, p.status, p.revision, p.objective, p.tasks, p.execution]),
      dismissed.map((p) => [p.id, p.status, p.objective]),
    ]);
    if (signature === planSignature) return;
    planSignature = signature;
    container.hidden = allPlans.length === 0;
    const children = visible.map((plan) => renderPlan(plan, sessionId));
    if (dismissed.length) children.push(renderDismissedPlans(dismissed, sessionId));
    reconcile(container, children);
    for (const id of [...planRows.keys()])
      if (!visible.some((p) => p.id === id)) planRows.delete(id);
  }
  function renderFileChanges(part, taskId) {
    const group = document.createElement('div');
    group.className = 'file-changes';
    const state =
      part.status === 'completed'
        ? 'Applied · provider event'
        : part.status === 'inProgress'
          ? 'Pending · not confirmed applied'
          : `${part.status === 'declined' ? 'Declined' : 'Failed'} · not confirmed applied`;
    const source = document.createElement('div');
    source.className = 'change-provenance';
    source.textContent = state;
    group.appendChild(source);
    for (const [index, change] of part.changes.entries()) {
      const name = change.path.split(/[\\/]/).at(-1);
      const target = part.status === 'completed' ? change.movePath || change.path : change.path;
      const file = details(
        `file:${taskId}:${part.id}:${index}`,
        change.movePath ? `${name} → ${change.movePath.split(/[\\/]/).at(-1)}` : name,
      );
      file.className = 'file-change';
      file.firstElementChild.title = change.path;
      if (typeof change.additions === 'number' && typeof change.deletions === 'number') {
        const added = document.createElement('span');
        added.className = 'change-additions';
        added.textContent = ` +${change.additions}`;
        const removed = document.createElement('span');
        removed.className = 'change-deletions';
        removed.textContent = ` −${change.deletions}`;
        file.firstElementChild.append(added, removed);
      }
      const actions = document.createElement('div');
      actions.className = 'file-change-actions';
      if (change.kind !== 'delete' || part.status !== 'completed') {
        const open = document.createElement('button');
        open.className = 'quiet';
        open.textContent = 'Open file';
        open.title = target;
        open.addEventListener('click', () => markdownActions.openFile(`${target}:1`));
        actions.appendChild(open);
      }
      if (taskId) {
        const diff = document.createElement('button');
        diff.className = 'quiet';
        diff.textContent = 'Current Git diff';
        diff.title =
          'Open VS Code’s current Git comparison. It may include other existing changes.';
        diff.addEventListener('click', () =>
          vscode.postMessage({
            type: 'openChangeDiff',
            sessionId: currentState.sessionId,
            taskId,
            activityId: part.id,
            fileIndex: index,
          }),
        );
        actions.appendChild(diff);
      }
      file.appendChild(actions);
      file.appendChild(
        OrpheusMarkdown.codeBlock(
          change.diff,
          change.kind === 'update' ? 'diff' : 'text',
          markdownActions,
          change.kind === 'add' ? 'added' : change.kind === 'delete' ? 'deleted' : 'reported',
        ),
      );
      group.appendChild(file);
    }
    return group;
  }
  function renderPart(part, key, taskId) {
    const signature = JSON.stringify([part, taskId]);
    const cached = partCache.get(key);
    if (cached?.signature === signature) return cached.node;
    let node;
    if (part.type === 'text') {
      node = cached?.node || document.createElement('div');
      node.className = 'markdown message-segment';
      OrpheusMarkdown.updateMarkdown(node, part.text, markdownActions);
    } else {
      node = details(key, part.title);
      node.className = 'execution-activity';
      const summary = node.firstElementChild;
      if (part.kind === 'fileChange' && part.changes?.length)
        node.appendChild(renderFileChanges(part, taskId));
      if (part.status !== 'completed') {
        const status = document.createElement('span');
        status.className = 'activity-status';
        status.textContent =
          {
            inProgress: 'Running',
            failed: 'Failed',
            declined: 'Denied',
            interrupted: 'Interrupted',
          }[part.status] || part.status;
        summary.appendChild(status);
      }
      if (typeof part.durationMs === 'number')
        node.appendChild(
          contextLine(
            'Duration',
            part.durationMs < 1000 ? `${part.durationMs}ms` : elapsed(part.durationMs),
          ),
        );
      if (part.command)
        node.appendChild(OrpheusMarkdown.codeBlock(part.command, 'shell', markdownActions));
      if (part.cwd) node.appendChild(contextLine('Directory', shortPath(part.cwd), part.cwd));
      if (part.output) {
        const pre = document.createElement('pre');
        pre.className = 'execution-output';
        pre.textContent = part.output;
        node.appendChild(pre);
      }
      if (part.detail) {
        const more = details(`${key}:context`, 'Tool details');
        const pre = document.createElement('pre');
        pre.textContent = part.detail;
        more.appendChild(pre);
        node.appendChild(more);
      }
    }
    partCache.set(key, { signature, node });
    return node;
  }
  function messageRow(key, role, author) {
    let row = rowCache.get(key);
    if (!row) {
      const node = document.createElement('article');
      node.className = `message ${role}`;
      const label = document.createElement('div');
      label.className = 'author';
      const body = document.createElement('div');
      body.className = 'message-body';
      node.append(label, body);
      row = { node, label, body };
      rowCache.set(key, row);
    }
    if (row.label.textContent !== author) row.label.textContent = author;
    return row;
  }
  let discussion;
  const contextMode = byId('context-mode');
  const contextPreview = byId('context-preview');
  let contextScope;
  let previewSignature;
  const picked = new Set();
  function sharingMode() {
    return discussion ? 'independent' : currentState.contextMode || 'independent';
  }
  function contextRecipient() {
    const alias = promptEl.value.trim().match(/^@([^\s]+)\s/)?.[1] || agentSelect.value;
    return currentState.agents.find((a) => a.alias === alias);
  }
  function contextItems() {
    const items = currentState.contextMessages || [];
    return sharingMode() === 'shared' ? items.slice(-currentState.recentCount) : items;
  }
  function includedMessages() {
    return contextItems().filter((m) => sharingMode() === 'shared' || picked.has(m.id));
  }
  function updateContextLabel() {
    const items = includedMessages();
    const agent = contextRecipient();
    const count = items.reduce((sum, m) => sum + m.text.length, 0);
    const target = agent ? agentLabel(agent) : 'Choose agent';
    byId('context-summary').textContent =
      (items.length
        ? items.length + ' message' + (items.length === 1 ? '' : 's')
        : sharingMode() === 'selected' && contextItems().length
          ? 'Select messages'
          : 'No messages') +
      ' → ' +
      target;
    byId('context-info').textContent =
      count > currentState.contextLimit
        ? 'Over 24,000 characters. Select fewer messages.'
        : (sharingMode() === 'shared'
            ? 'Last ' + currentState.recentCount + ' eligible messages. '
            : 'Choose messages for this send. ') +
          (sharingMode() === 'shared'
            ? 'These messages go to this account.'
            : 'Only checked messages go to this account.');
  }
  function renderContext() {
    const mode = sharingMode();
    contextMode.value = currentState.contextMode || 'independent';
    contextMode.disabled = !!discussion || !!pendingPrompt;
    contextPreview.hidden = mode === 'independent';
    byId('context-explicit').hidden = !discussion;
    const agent = contextRecipient();
    const scope = JSON.stringify([chatKey(currentState), mode, agent?.id, agent?.accountId]);
    if (contextScope !== scope) {
      picked.clear();
      contextScope = scope;
      contextPreview.open = mode === 'selected' && contextItems().length > 0;
      previewSignature = undefined;
    }
    if (mode === 'independent') return;
    const items = contextItems();
    const signature = JSON.stringify(items.map((m) => m.id));
    if (signature !== previewSignature) {
      previewSignature = signature;
      const list = byId('context-list');
      list.replaceChildren();
      for (const m of items) {
        const line = document.createElement(mode === 'selected' ? 'label' : 'div');
        if (mode === 'selected') {
          const box = document.createElement('input');
          box.type = 'checkbox';
          box.checked = picked.has(m.id);
          box.addEventListener('change', () => {
            if (box.checked) picked.add(m.id);
            else picked.delete(m.id);
            updateContextLabel();
          });
          line.appendChild(box);
        }
        const author = document.createElement('strong');
        author.textContent = m.author;
        const text = document.createElement('span');
        text.textContent = m.text;
        line.append(author, text);
        list.appendChild(line);
      }
    }
    updateContextLabel();
  }
  contextMode.addEventListener('change', () => {
    const mode = contextMode.value;
    contextMode.value = currentState.contextMode || 'independent';
    vscode.postMessage({ type: 'setContextMode', sessionId: currentState.sessionId, mode });
  });

  function clearDiscussion() {
    discussion = undefined;
    renderContext();
    byId('discussion').hidden = true;
    byId('discussion-preview').open = false;
    byId('discussion-quote').value = '';
    promptEl.placeholder = 'Ask anything, @ for agents, $ for skills';
    renderExecutionControls();
  }
  function showDiscussion() {
    renderContext();
    if (!discussion) return;
    if (discussion.sessionId !== currentState.sessionId) {
      clearDiscussion();
      return;
    }
    const target = currentState.agents.find(
      (a) => a.id === discussion.targetId && a.accountId === discussion.accountId,
    );
    byId('discussion').hidden = false;
    byId('discussion-route').textContent =
      '@' + discussion.sourceAlias + ' → ' + (target ? agentLabel(target) : 'Select a recipient');
    if (discussion.returning) {
      byId('discussion-note').textContent =
        'Review the text before sending. The original agent will be asked for a revised recommendation using its existing permissions.';
      promptEl.placeholder = 'Optional guidance for the final recommendation';
      return;
    }
    byId('discussion-note').textContent =
      'Send shares this quote and your message. The recipient keeps its existing permissions.';
    promptEl.placeholder = 'What should they verify or challenge?';
  }
  byId('remove-quote').addEventListener('click', clearDiscussion);
  function discussReply(row, returning = false) {
    if (pendingPrompt || !row.markdown) return;
    const candidates = currentState.agents.filter(
      (a) => a.id !== row.sourceId && agentAvailable(a),
    );
    const recipient = returning
      ? candidates.find(
          (a) => a.id === row.reviewFor?.agentId && a.accountId === row.reviewFor.accountId,
        )
      : candidates.find((a) => a.alias === agentSelect.value) || candidates[0];
    if (!recipient) return;
    discussion = {
      sessionId: currentState.sessionId,
      returning,
      sourceId: row.sourceId,
      sourceAlias: row.sourceAlias,
      sourceTaskId: row.sourceTaskId,
      sourceTimestamp: row.sourceTimestamp,
      targetId: recipient.id,
      accountId: recipient.accountId,
    };
    byId('discussion-quote').value = row.quote;
    byId('discussion-preview').open = returning;
    agentSelect.value = recipient.alias;
    save();
    notifyComposerSelection();
    renderSelection();
    renderExecutionControls();
    renderQueue();
    renderAttachments();
    showDiscussion();
    promptEl.focus?.();
  }
  function renderResponseActions(row, markdown, source) {
    if (!row.actions) {
      const actions = document.createElement('div');
      actions.className = 'response-actions';
      const copy = OrpheusMarkdown.iconButton('Copy response as Markdown');
      copy.classList.add('copy-response');
      copy.addEventListener('click', () => copyText('copyResponse', row.markdown, copy));
      const ask = document.createElement('button');
      ask.className = 'quiet ask-agent';
      ask.textContent = 'Ask another agent';
      ask.addEventListener('click', () => discussReply(row));
      row.ask = ask;
      const revise = document.createElement('button');
      revise.className = 'quiet return-review';
      revise.hidden = true;
      revise.addEventListener('click', () => discussReply(row, true));
      row.revise = revise;
      actions.append(copy, ask, revise);
      row.node.appendChild(actions);
      row.actions = actions;
    }
    if (source) {
      const final = source.responseParts?.filter(
        (part) => part.type === 'text' && part.finalAnswer,
      );
      row.quote = final?.length === 1 ? final[0].text : markdown;
      row.reviewFor = source.reviewFor;
      const recipient = currentState.agents.find(
        (a) => a.id === source.reviewFor?.agentId && a.accountId === source.reviewFor.accountId,
      );
      const reviewer = currentState.agents.find((a) => a.id === source.agentId);
      if (recipient && source.reviewFor?.threadRef)
        row.label.textContent =
          '@' +
          (source.agentAlias || reviewer?.alias || 'Agent') +
          ' · Reviewing @' +
          recipient.alias;
      row.revise.hidden =
        source.status !== 'completed' ||
        !row.quote?.trim() ||
        !source.reviewFor?.threadRef ||
        !agentAvailable(recipient) ||
        source.recipientAccountId !== reviewer?.accountId;
      if (!row.revise.hidden)
        row.revise.textContent = 'Return to @' + recipient.alias + ' for a decision';
      row.sourceId = source.agentId;
      row.sourceTaskId = source.id || source.taskId;
      row.sourceTimestamp = source.finishedAt || source.timestamp;
      row.sourceAlias =
        source.agentAlias ||
        currentState.agents.find((a) => a.id === source.agentId)?.alias ||
        'agent';
      row.ask.hidden =
        !row.quote?.trim() ||
        (source.status && source.status !== 'completed') ||
        !currentState.agents.some((a) => a.id !== source.agentId && agentAvailable(a));
    }
    row.markdown = markdown;
  }
  function renderResponse(row, parts, task, approvals, used, delegations = []) {
    const children = [...delegations];
    const taskId = task?.id || row.taskId;
    for (let index = 0; index < parts.length; index++) {
      const part = parts[index];
      const key = `${task?.id || row.node.dataset.key}:${part.type}:${part.id}`;
      if (part.type === 'activity' && !approvals.some((approval) => approval.itemId === part.id)) {
        const group = [part];
        while (
          parts[index + 1]?.type === 'activity' &&
          !approvals.some((approval) => approval.itemId === parts[index + 1].id)
        )
          group.push(parts[++index]);
        if (group.length > 1) {
          let container = activityGroups.get(key);
          if (!container) {
            container = details(`group:${key}`, `${group.length} activities`);
            container.className = 'activity-group';
            activityGroups.set(key, container);
          }
          const running = group.find((activity) => activity.status === 'inProgress');
          container.firstElementChild.textContent =
            task?.status === 'running' && running
              ? `${running.title} · ${group.length} activities`
              : `${group.length} activities`;
          reconcile(container, [
            container.firstElementChild,
            ...group.map((activity) =>
              renderPart(
                activity,
                `${taskId || row.node.dataset.key}:activity:${activity.id}`,
                taskId,
              ),
            ),
          ]);
          children.push(container);
        } else children.push(renderPart(part, key, taskId));
      } else children.push(renderPart(part, key, taskId));
      for (const approval of approvals.filter((entry) => entry.itemId === part.id)) {
        children.push(renderApproval(approval));
        used.add(approval.requestId);
      }
    }
    for (const approval of approvals)
      if (!used.has(approval.requestId)) {
        children.push(renderApproval(approval));
        used.add(approval.requestId);
      }
    if (task?.status === 'running') {
      liveRows.set(task.id, () => {
        renderResponse(row, task.responseParts || [], task, approvals, new Set(), delegations);
        if (row === liveChoiceRow) renderReplyChoices(row);
        if (task.delegatedBy) renderResponseActions(row, task.partialResult);
      });
      const progressKey = JSON.stringify([
        task.id,
        task.startedAt,
        !!approvals.length,
        task.agentAlias,
      ]);
      if (row.progressKey !== progressKey) {
        const progress = document.createElement('div');
        progress.className = 'execution-progress';
        const started = Date.parse(task.startedAt);
        progress.append(
          document.createTextNode(approvals.length ? 'Waiting for approval ' : 'Working '),
        );
        if (Number.isFinite(started)) progress.appendChild(elapsedNode(started));
        const stop = OrpheusMarkdown.iconButton(
          'Stop @' +
            (task.agentAlias ||
              currentState.agents.find((a) => a.id === task.agentId)?.alias ||
              'agent'),
          'pause',
        );
        stop.addEventListener('click', () =>
          vscode.postMessage({
            type: 'cancel',
            sessionId: currentState.sessionId,
            agentId: task.agentId,
            agentAlias:
              task.agentAlias || currentState.agents.find((a) => a.id === task.agentId)?.alias,
            taskId: task.id,
          }),
        );
        progress.appendChild(stop);
        row.progress = progress;
        row.progressKey = progressKey;
      }
      children.push(row.progress);
    } else if (
      task &&
      (task.status === 'failed' || task.status === 'interrupted' || task.status === 'timedOut')
    ) {
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'retry-task';
      retry.textContent = 'Retry';
      retry.addEventListener('click', () => {
        vscode.postMessage({
          type: 'retryTask',
          sessionId: currentState.sessionId,
          taskId: task.id,
        });
      });
      if (task.failureReason)
        children.push(
          contextLine(
            'Stopped',
            task.failureReason === 'quota' ? 'Provider limit reached' : 'Provider unavailable',
          ),
        );
      const link = currentState.tasks?.find((t) => t.takeover?.sourceId === task.id);
      if (link) {
        const label = document.createElement('span');
        label.textContent = 'Continued by @' + link.agentAlias;
        children.push(label);
      } else {
        children.push(retry);
        if (currentState.takeoverTasks?.includes(task.id)) {
          const take = document.createElement('button');
          take.className = 'quiet';
          take.textContent = 'Continue with another agent';
          take.addEventListener('click', () =>
            vscode.postMessage({
              type: 'takeoverTask',
              sessionId: currentState.sessionId,
              taskId: task.id,
            }),
          );
          children.push(take);
        }
      }
    }
    reconcile(row.body, children);
  }
  function renderDelegation(task, index, pending, used) {
    const key = `delegation:${task.id}`;
    let node = activityGroups.get(key);
    if (!node) {
      node = details(key, '');
      node.className = 'execution-activity delegation-activity';
      node.dataset.taskId = task.id;
      activityGroups.set(key, node);
    }
    const agent = currentState.agents.find((entry) => entry.id === task.agentId);
    const waiting = pending.some(
      (approval) =>
        approval.taskId === task.id || (!approval.taskId && approval.agentId === task.agentId),
    );
    const status =
      task.status === 'running' && waiting
        ? 'Waiting for approval'
        : {
            running: 'Running',
            completed: 'Completed',
            failed: 'Failed',
            cancelled: 'Cancelled',
            interrupted: 'Interrupted',
            timedOut: 'Timed out',
          }[task.status] || task.status;
    const summary = node.firstElementChild;
    summary.textContent = `@${agent?.alias || task.agentAlias || 'Agent'} · ${status} · ${task.description}`;
    summary.title = summary.textContent;
    const entry = index.replies.get(task.id);
    const markdown = task.partialResult ?? entry?.content ?? '';
    const row = messageRow(
      `${key}:response`,
      'assistant',
      `@${agent?.alias || task.agentAlias || 'Agent'}`,
    );
    row.node.dataset.key = `${key}:response`;
    renderResponse(
      row,
      task.responseParts ??
        (task.status === 'running' ? undefined : entry?.responseParts) ?? [
          { type: 'text', id: 'legacy', text: markdown },
        ],
      task,
      [],
      used,
      (index.children.get(task.id) || []).map((child) =>
        renderDelegation(child, index, pending, used),
      ),
    );
    renderResponseActions(row, markdown, task);
    const children = [summary, contextLine('Task', task.description), row.node];
    if (task.error) children.push(contextLine('Error', task.error));
    // Approvals stay in the conversation, outside every collapsed delegation.
    reconcile(node, children);
    return node;
  }
  // The host sends complete parts for one attempt. Repaint only its live row.
  const liveRows = new Map();
  let framePending = false;
  const changedTasks = new Set();
  const latest = byId('jump-latest');
  const atLatest = () => historyEl.scrollHeight - historyEl.scrollTop - historyEl.clientHeight <= 4;
  function showLatest() {
    latest.hidden = historyEl.hidden || atLatest();
  }
  function followLatest(follow) {
    if (follow) historyEl.scrollTop = historyEl.scrollHeight;
    showLatest();
  }
  latest.addEventListener('click', () => followLatest(true));
  historyEl.addEventListener('scroll', showLatest);
  if (typeof ResizeObserver !== 'undefined')
    new ResizeObserver(() => followLatest(latest.hidden)).observe(historyEl);
  function paintUpdates() {
    framePending = false;
    const nearBottom = atLatest();
    for (const id of changedTasks) liveRows.get(id)?.();
    changedTasks.clear();
    followLatest(nearBottom);
  }
  function renderConversation() {
    liveRows.clear();
    changedTasks.clear();
    const changing = renderedSession !== chatKey(currentState);
    const nearBottom = changing || atLatest();
    if (changing) {
      rowCache.clear();
      partCache.clear();
      approvalCache.clear();
      questions.clear();
      lastRequest = undefined;
      expanded.clear();
      activityGroups.clear();
      renderedSession = chatKey(currentState);
    }
    const rows = [];
    const pending = (currentState.pendingApprovals || []).filter(
      (entry) => !entry.sessionId || entry.sessionId === currentState.sessionId,
    );
    const used = new Set();
    const tasks = currentState.tasks || [];
    const standaloneDelegations = new Set();
    const index = {
      byId: new Map(),
      children: new Map(),
      replies: new Map(),
      agents: new Map(currentState.agents.map((agent) => [agent.id, agent])),
    };
    for (const task of tasks) {
      index.byId.set(task.id, task);
      if (task.delegatedBy && task.parentTaskId) {
        if (!index.children.has(task.parentTaskId)) index.children.set(task.parentTaskId, []);
        index.children.get(task.parentTaskId).push(task);
      }
    }
    for (const entry of currentState.history)
      if (entry.role === 'assistant' && entry.taskId) index.replies.set(entry.taskId, entry);
    const childDelegations = (taskId) =>
      (index.children.get(taskId) || []).map((task) =>
        renderDelegation(task, index, pending, used),
      );
    liveChoiceRow = undefined;
    let choiceRow;
    for (const [position, entry] of currentState.history.entries()) {
      const task = index.byId.get(entry.taskId);
      if (task?.delegatedBy && !task.takeover) {
        if (!index.byId.has(task.parentTaskId) && !standaloneDelegations.has(task.id)) {
          rows.push(renderDelegation(task, index, pending, used));
          standaloneDelegations.add(task.id);
        }
        continue;
      }
      const agent = index.agents.get(entry.agentId);
      const key =
        entry.role === 'assistant' && entry.taskId
          ? `reply:${entry.taskId}`
          : `history:${position}:${entry.agentId}:${entry.role}`;
      const row = messageRow(
        key,
        entry.role,
        entry.role === 'user'
          ? task?.takeover
            ? 'Takeover · @' + task.takeover.from + ' → @' + task.agentAlias
            : entry.steered || entry.queuedTaskId
              ? `You · Steered @${agent?.alias || entry.agentAlias || 'Agent'}`
              : task?.skills?.length
                ? `You · Attached to @${entry.agentAlias || task.agentAlias || agent?.alias || 'Agent'} · ` +
                  task.skills.map((skill) => '$' + skill.name).join(', ')
                : 'You'
          : `@${agent?.alias || entry.agentAlias || 'Agent'}`,
      );
      row.node.dataset.provider = agent?.provider || '';
      row.node.dataset.key = key;
      row.taskId = entry.taskId;
      if (entry.role === 'user' && task?.conversation && !entry.steered)
        row.label.textContent +=
          task.conversation.mode === 'shared' ? ' · Shared conversation' : ' · Selected context';
      if (entry.role === 'user') {
        if (row.content !== entry.content) {
          row.body.textContent = entry.content;
          row.content = entry.content;
        }
      } else {
        renderResponse(
          row,
          entry.responseParts || [{ type: 'text', id: 'legacy', text: entry.content }],
          task,
          pending.filter((approval) => approval.taskId && approval.taskId === entry.taskId),
          used,
          childDelegations(entry.taskId),
        );
        renderResponseActions(row, entry.content, task || entry);
        if (
          position === currentState.history.length - 1 &&
          entry.role === 'assistant' &&
          (!task || task.status === 'completed') &&
          !currentState.busy &&
          !currentState.questions?.length &&
          !pending.length
        )
          choiceRow = row;
      }
      rows.push(row.node);
    }
    for (const task of tasks.filter(
      (entry) =>
        (!entry.delegatedBy || entry.takeover) &&
        (entry.status === 'running' ||
          index.children.has(entry.id) ||
          currentState.takeoverTasks?.includes(entry.id)) &&
        !index.replies.has(entry.id),
    )) {
      const agent = index.agents.get(task.agentId);
      const row = messageRow(
        `reply:${task.id}`,
        'assistant',
        `@${agent?.alias || task.agentAlias || 'Agent'}`,
      );
      row.node.dataset.provider = agent?.provider || '';
      row.node.dataset.key = `reply:${task.id}`;
      if (
        task.status === 'running' &&
        !pending.length &&
        !currentState.questions?.length &&
        currentState.history.at(-1)?.taskId === task.id
      ) {
        row.sourceId = task.agentId;
        row.sourceAlias = agent?.alias || task.agentAlias;
        liveChoiceRow = row;
      }
      renderResponse(
        row,
        task.responseParts || [],
        task,
        pending.filter(
          (approval) =>
            approval.taskId === task.id || (!approval.taskId && approval.agentId === task.agentId),
        ),
        used,
        childDelegations(task.id),
      );
      rows.push(row.node);
    }
    for (const task of tasks)
      if (
        task.delegatedBy &&
        !task.takeover &&
        !index.byId.has(task.parentTaskId) &&
        !standaloneDelegations.has(task.id)
      )
        rows.push(renderDelegation(task, index, pending, used));
    if (currentState.busy && !tasks.some((task) => task.status === 'running')) {
      const row = messageRow('working', 'assistant', `@${currentState.activeAlias || 'Agent'}`);
      renderResponse(
        row,
        currentState.streaming?.parts || [
          { type: 'text', id: 'stream', text: currentState.streaming?.partialText || 'Working…' },
        ],
        undefined,
        [],
        used,
      );
      rows.push(row.node);
    }
    const questionCards = (currentState.questions || []).map(renderQuestion);
    rows.push(...questionCards);
    for (const [id, entry] of questions)
      if (!questionCards.includes(entry.card)) questions.delete(id);
    for (const approval of pending)
      if (!used.has(approval.requestId)) rows.push(renderApproval(approval));
    renderReplyChoices(liveChoiceRow || choiceRow);
    reconcile(historyEl, rows);
    requests = [
      ...questionCards,
      ...pending.map((a) => approvalCache.get(a.requestId)).filter(Boolean),
    ];
    if (!requests.includes(lastRequest)) lastRequest = undefined;
    jumpRequest.hidden = !requests.length;
    jumpRequest.textContent =
      requests.length > 1
        ? 'Next request · ' + requests.length + ' pending'
        : questionCards.length
          ? 'Go to question'
          : 'Go to approval';
    for (const id of approvalCache.keys())
      if (!pending.some((entry) => entry.requestId === id)) approvalCache.delete(id);
    followLatest(nearBottom);
  }
  setInterval(() => {
    for (const node of document.querySelectorAll('[data-elapsed-start]'))
      node.textContent = elapsed(Date.now() - Number(node.dataset.elapsedStart));
  }, 1000);
  function renderHistoryList() {
    const query = historySearchEl.value.trim().toLowerCase();
    const sessions = (currentState.sessions || []).filter(
      (s) =>
        !query ||
        [s.title, s.workspace, ...s.participantAliases].some((value) =>
          value?.toLowerCase().includes(query),
        ),
    );
    historyItemsEl.replaceChildren();
    if (sessions.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'history-empty';
      empty.textContent = query ? 'No matching conversations.' : 'No conversations yet.';
      historyItemsEl.appendChild(empty);
      return;
    }
    for (const session of sessions) {
      const row = document.createElement('div');
      row.className = 'history-item';

      const open = document.createElement('button');
      open.className = 'history-item-open';
      open.addEventListener('click', () => {
        if (!session.previewId) {
          vscode.postMessage({ type: 'openSession', sessionId: session.id });
          return;
        }
        vscode.postMessage({ type: 'openWorkspaceChat', previewId: session.previewId });
      });
      const title = document.createElement('span');
      title.className = 'history-item-title';
      title.textContent = session.title;
      title.title = session.title;
      open.title = [session.title, session.workspace].filter(Boolean).join('\n');
      const meta = document.createElement('span');
      meta.className = 'history-item-meta';
      const agentBadges = session.participantAliases.map((a) => `@${a}`).join(' ');
      const folder = session.workspace?.split(/[\\/]/).filter(Boolean).pop() || session.workspace;
      meta.textContent = [folder, formatRelativeTime(session.lastActivity), agentBadges]
        .filter(Boolean)
        .join(' · ');
      open.append(title, meta);
      row.appendChild(open);

      const actions = document.createElement('div');
      actions.className = 'history-item-actions';
      const renameBtn = OrpheusMarkdown.iconButton('Rename conversation', 'rename');
      // Use host dialogs because VS Code webviews disable prompt() and confirm().
      renameBtn.addEventListener('click', () => {
        vscode.postMessage(
          session.previewId
            ? { type: 'renamePreview', previewId: session.previewId }
            : { type: 'renameSession', sessionId: session.id },
        );
      });
      const deleteBtn = OrpheusMarkdown.iconButton('Delete conversation', 'delete');
      deleteBtn.addEventListener('click', () => {
        vscode.postMessage(
          session.previewId
            ? { type: 'deletePreview', previewId: session.previewId }
            : { type: 'deleteSession', sessionId: session.id },
        );
      });
      actions.append(renameBtn, deleteBtn);
      row.appendChild(actions);

      historyItemsEl.appendChild(row);
    }
  }

  byId('history-back').addEventListener('click', () => vscode.postMessage({ type: 'backToChat' }));
  historySearchEl.addEventListener('input', () => {
    renderHistoryList();
  });

  let draftId;
  function render() {
    const draft = currentState.handover;
    byId('handover').hidden = !draft || currentState.view === 'history';
    if (draft?.id !== draftId) {
      draftId = draft?.id;
      byId('handover-text').value = draft?.text || '';
      byId('handover-title').textContent = draft ? 'Continue with ' + draft.recipient : '';
    }
    const inHistoryView = currentState.view === 'history';
    historyListEl.hidden = !inHistoryView;
    if (inHistoryView) renderHistoryList();

    renderAgents();
    notifyComposerSelection();
    renderSelection();
    showDiscussion();
    renderPlans();
    renderQueue();
    if (
      !submitModeChosen &&
      byId('submit-mode').value !== (currentState.defaultSubmitMode || 'queue')
    )
      byId('submit-mode').value = currentState.defaultSubmitMode || 'queue';
    const hasConversation =
      (currentState.questions || []).length > 0 ||
      currentState.history.length > 0 ||
      currentState.busy ||
      (currentState.pendingApprovals || []).length > 0;
    if (!inHistoryView) {
      historyEl.hidden = !hasConversation;
      renderConversation();
    }
    byId('welcome').hidden = inHistoryView || hasConversation;
    historyEl.hidden = inHistoryView || !byId('welcome').hidden;
    byId('composer').parentElement.hidden = inHistoryView;
    byId('sign-in').hidden = currentState.accounts.length > 0;
    byId('configure-agent').hidden = currentState.accounts.length === 0;
    renderExecutionControls();
    renderAttachments();
    agentSelect.disabled = !currentState.agents.length;
    const label = currentState.workspaceLabel || 'Choose workspace';
    byId('workspace-label').textContent = currentState.workspaceId
      ? label.split(/[\\/]/).filter(Boolean).pop() || label
      : label;
    byId('change-workspace').title = currentState.workspacePath
      ? 'Change workspace for this conversation: ' + currentState.workspacePath
      : 'Change workspace for this conversation';
    byId('repositories').textContent = currentState.repositoryCount
      ? 'Repos (' + currentState.repositoryCount + ')'
      : 'Repos';
    byId('repositories').disabled = Boolean(currentState.busy);
    byId('change-workspace').disabled = Boolean(currentState.busy || currentState.repositoryCount);
  }
  function selectedAgentId() {
    return currentState.agents.find((a) => a.alias === agentSelect.value)?.id;
  }
  function currentDraftAttachments() {
    const id = selectedAgentId();
    return (id && currentState.draftAttachments?.[id]) || [];
  }
  const attachmentRejections = [];
  function showAttachmentRejection(name, reason) {
    attachmentRejections.push(`${name}: ${reason}`);
    renderAttachments();
  }
  function renderAttachments() {
    const items = currentDraftAttachments();
    attachmentsEl.hidden = items.length === 0 && attachmentRejections.length === 0;
    reconcile(
      attachmentsEl,
      items
        .map((a) => {
          const chip = document.createElement('span');
          chip.className = 'attachment-chip' + (a.status !== 'ready' ? ' unsupported' : '');
          if (a.kind === 'image' && a.status === 'ready') {
            const img = document.createElement('img');
            img.src = a.storagePath;
            img.alt = '';
            chip.appendChild(img);
          }
          const name = document.createElement('span');
          name.className = 'attachment-name';
          name.textContent =
            a.status === 'ready'
              ? a.originalName
              : `${a.originalName} — ${a.statusDetail || a.status}`;
          name.title = name.textContent;
          chip.appendChild(name);
          const remove = document.createElement('button');
          remove.textContent = '×';
          remove.setAttribute('aria-label', `Remove ${a.originalName}`);
          remove.addEventListener('click', () => {
            vscode.postMessage({
              type: 'removeDraftAttachment',
              sessionId: currentState.sessionId,
              agentId: selectedAgentId(),
              id: a.id,
            });
          });
          chip.appendChild(remove);
          return chip;
        })
        .concat(
          attachmentRejections.splice(0).map((message) => {
            const chip = document.createElement('span');
            chip.className = 'attachment-chip unsupported';
            chip.textContent = message;
            return chip;
          }),
        ),
    );
  }
  function sendAttachmentFile(file) {
    const agentId = selectedAgentId();
    if (!agentId) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataBase64 = String(reader.result).split(',')[1] || '';
      vscode.postMessage({
        type: 'addAttachment',
        requestId: 'attach-' + Date.now() + '-' + Math.random().toString(36).slice(2),
        sessionId: currentState.sessionId,
        agentId,
        name: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        dataBase64,
      });
    };
    reader.readAsDataURL(file);
  }
  attachBtn.addEventListener('click', () => {
    const agentId = selectedAgentId();
    if (!agentId) return;
    vscode.postMessage({ type: 'attachFiles', sessionId: currentState.sessionId, agentId });
  });
  byId('composer').addEventListener('dragover', (event) => {
    event.preventDefault();
    byId('composer').classList.add('attach-dragover');
  });
  byId('composer').addEventListener('dragleave', () => {
    byId('composer').classList.remove('attach-dragover');
  });
  byId('composer').addEventListener('drop', (event) => {
    event.preventDefault();
    byId('composer').classList.remove('attach-dragover');
    for (const file of event.dataTransfer?.files || []) sendAttachmentFile(file);
  });
  promptEl.addEventListener('paste', (event) => {
    const files = [...(event.clipboardData?.items || [])]
      .filter((item) => item.kind === 'file')
      .map((item) => item.getAsFile())
      .filter(Boolean);
    if (!files.length) return;
    event.preventDefault();
    for (const file of files) sendAttachmentFile(file);
  });

  function submitComposer(mode) {
    const comment =
      promptEl.value.trim() ||
      (discussion?.returning ? 'Please give me your revised recommendation.' : '');
    const text = [
      comment,
      ...quotedSelections
        .filter((quote) => quote.trim())
        .map((quote) =>
          quote
            .split(/\r?\n/)
            .map((line) => '> ' + line)
            .join('\n'),
        ),
    ]
      .filter(Boolean)
      .join('\n\n');
    if (!text || !agentSelect.value || pendingPrompt) return;
    const intendedAlias = discussion
      ? agentSelect.value
      : text.match(/^@([^\s]+)\s/)?.[1] || agentSelect.value;
    const intendedAgent = currentState.agents.find((a) => a.alias === intendedAlias);
    if (!intendedAgent || !agentAvailable(intendedAgent)) return;
    if (discussion) {
      if (
        discussion.sessionId !== currentState.sessionId ||
        intendedAgent.id !== discussion.targetId ||
        intendedAgent.accountId !== discussion.accountId ||
        intendedAgent.id === discussion.sourceId ||
        !byId('discussion-quote').value.trim() ||
        currentDraftAttachments().length ||
        text === '/compact'
      ) {
        byId('error').textContent =
          'Select another recipient, keep a nonempty quote and remove draft attachments before discussing.';
        byId('error').hidden = false;
        return;
      }
      mode = 'queue';
    }
    const share = sharingMode() !== 'independent' && text !== '/compact';
    if (share) {
      renderContext();
      const items = includedMessages();
      if (
        (sharingMode() === 'selected' && contextItems().length && !items.length) ||
        items.reduce((n, m) => n + m.text.length, 0) > currentState.contextLimit
      ) {
        contextPreview.open = true;
        byId('error').textContent = items.length
          ? 'Select fewer messages to stay within 24,000 characters.'
          : 'Select a message or switch to Independent.';
        byId('error').hidden = false;
        return;
      }
    }
    if (selectedSkills.length || share) mode = 'queue';
    if (mode === 'steer' && !supportsSteering(intendedAgent)) {
      byId('error').textContent =
        agentLabel(intendedAgent) + ' steering is not verified. Queue a follow-up instead.';
      byId('error').hidden = false;
      return;
    }
    const execution = executionFor(intendedAlias);
    const submitMode =
      mode === 'steer'
        ? 'steer'
        : isWorking(intendedAlias)
          ? mode || byId('submit-mode').value
          : 'queue';
    const attachmentIds = currentDraftAttachments()
      .filter((a) => a.status === 'ready')
      .map((a) => a.id);
    if (submitMode === 'steer' && attachmentIds.length) {
      byId('error').textContent = 'Attachments cannot be sent while steering an active turn.';
      byId('error').hidden = false;
      return;
    }
    if (text === '/compact') {
      vscode.postMessage({ type: 'submitPrompt', agentAlias: agentSelect.value, text });
      return;
    }
    const requestId = 'prompt-' + Date.now() + '-' + ++submissionNumber;
    pendingPrompt = {
      requestId,
      text: promptEl.value,
      skills: JSON.stringify(selectedSkills),
      quotedSelections: JSON.stringify(quotedSelections),
      sessionId: currentState.sessionId,
      agent: agentSelect.value,
      discussion,
      contextScope,
      contextIds: JSON.stringify([...picked]),
      quote: discussion ? byId('discussion-quote').value : undefined,
    };
    vscode.postMessage({
      type: 'submitPrompt',
      requestId,
      sessionId: currentState.sessionId,
      agentId: intendedAgent.id,
      ...(share
        ? {
            contextSelection: {
              mode: sharingMode(),
              accountId: intendedAgent.accountId,
              ids: includedMessages().map((m) => m.id),
            },
          }
        : {}),
      ...(selectedSkills.length
        ? { skills: selectedSkills, skillAccountId: intendedAgent.accountId }
        : {}),
      ...(discussion
        ? {
            discussion: {
              returning: discussion.returning,
              sourceId: discussion.sourceId,
              sourceAlias: discussion.sourceAlias,
              sourceTaskId: discussion.sourceTaskId,
              sourceTimestamp: discussion.sourceTimestamp,
              accountId: discussion.accountId,
              quote: pendingPrompt.quote,
            },
          }
        : {}),
      agentAlias: agentSelect.value,
      text,
      mode: submitMode,
      taskId: submitMode === 'steer' ? execution?.taskId : undefined,
      turnId: submitMode === 'steer' ? execution?.turnId : undefined,
      attachmentIds: attachmentIds.length ? attachmentIds : undefined,
    });
  }
  byId('send').addEventListener('click', () => submitComposer(byId('send').dataset.mode));

  agentSelect.addEventListener('blur', () => {
    renderAgents();
    notifyComposerSelection();
  });
  window.addEventListener('resize', resizePrompt);

  promptEl.addEventListener('input', () => {
    renderContext();
    resizePrompt();
    const remaining = selectedSkills.filter((skill) =>
      promptEl.value.split(/\s+/).includes('$' + skill.name),
    );
    if (remaining.length !== selectedSkills.length) {
      selectedSkills = remaining;
      renderSkills();
      renderExecutionControls();
    }
    save();
    updateMentions();
  });
  agentSelect.addEventListener('change', changeAgent);
  function changeAgent() {
    renderContext();
    if (discussion) {
      const target = currentState.agents.find((a) => a.alias === agentSelect.value);
      discussion = {
        ...discussion,
        returning: false,
        targetId: target?.id,
        accountId: target?.accountId,
      };
      showDiscussion();
    }
    renderAttachments();
    save();
    notifyComposerSelection();
    renderSelection();
    renderExecutionControls();
    renderQueue();
  }

  let queueExpanded = false;
  byId('queue-toggle').addEventListener('click', () => {
    queueExpanded = !queueExpanded;
    byId('queue-items').hidden = !queueExpanded;
    byId('queue-toggle').setAttribute('aria-expanded', String(queueExpanded));
    byId('queue-toggle').title = queueExpanded ? 'Hide queued prompts' : 'Show queued prompts';
  });
  let queueSignature;
  let queueContext;
  const queueRows = new Map();
  const queueEditors = new Map();
  let queueMove;
  let queueDrag;
  function renderQueue() {
    const container = byId('prompt-queue');
    const agent = currentState.agents.find((a) => a.alias === agentSelect.value);
    const sessionId = currentState.sessionId;
    const context = chatKey(currentState) + ':' + agent?.id;
    if (queueContext !== context) {
      queueMove = undefined;
      queueRows.clear();
      queueEditors.clear();
      queueExpanded = false;
      byId('queue-items').hidden = true;
      byId('queue-toggle').setAttribute('aria-expanded', 'false');
      queueContext = context;
    }
    const paused = currentState.queuePaused?.[agent?.id];
    const tasks = (currentState.tasks || [])
      .filter(
        (t) =>
          t.agentId === agent?.id &&
          t.queueOrder !== undefined &&
          !t.dismissed &&
          !['completed', 'running', 'dispatching'].includes(t.status),
      )
      .sort((a, b) => a.queueOrder - b.queueOrder);
    for (const task of tasks) {
      const editor = queueEditors.get(task.id);
      if (editor && task.status === 'queued' && editor.children[0].value === task.description) {
        // Leave unchanged edits open until Save is acknowledged by state.
        if (editor.dataset.saving === 'true') queueEditors.delete(task.id);
      }
    }
    const signature = JSON.stringify([
      sessionId,
      agent?.id,
      paused,
      agent?.provider,
      agentAvailable(agent),
      isWorking(agent?.alias),
      executionFor(agent?.alias),
      currentState.takeoverTasks,
      [...queueEditors.keys()],
      tasks.map((t) => [
        t.id,
        t.description,
        t.status,
        t.queueOrder,
        t.steering,
        t.error,
        !!t.attachments?.length,
        !!t.skills?.length,
        !!(t.reviewFor || t.returnThreadRef || t.conversation),
      ]),
    ]);
    if (signature === queueSignature) return;
    queueSignature = signature;
    const children = [];
    const pending = tasks.filter((t) => t.status === 'queued');
    const recovery = tasks.filter((t) => t.status !== 'queued');
    container.hidden = !tasks.length && !paused;
    const action = (name, ids) =>
      vscode.postMessage({ type: 'queueAction', sessionId, agentId: agent.id, action: name, ids });
    const count = tasks.filter((t) => t.status === 'queued').length;
    const attention = tasks.length - count;
    byId('queue-count').textContent =
      `Queue${paused ? ' paused' : ''} · ${count} pending${attention ? ` · ${attention} need attention` : ''}`;
    const pause = OrpheusMarkdown.iconButton(
      paused ? 'Resume queue' : 'Pause queue',
      paused ? 'resume' : 'pause',
    );
    pause.addEventListener('click', () => action(paused ? 'resume' : 'pause'));
    reconcile(byId('queue-pause'), [pause]);
    for (const task of [...pending, ...recovery]) {
      if (task === recovery[0]) {
        const label = document.createElement('div');
        label.className = 'queue-recovery-label';
        label.textContent = 'Needs attention';
        children.push(label);
      }
      const row = queueRows.get(task.id) || document.createElement('div');
      queueRows.set(task.id, row);
      row.replaceChildren();
      row.className = task.status === 'queued' ? 'queued-prompt' : 'queued-prompt queue-recovery';
      if (task.status !== 'queued') queueEditors.delete(task.id);
      const editor = queueEditors.get(task.id);
      if (task.steering?.state === 'pending') {
        const notice = document.createElement('span');
        notice.textContent = 'Steering… · ' + task.description;
        notice.title = task.description;
        row.appendChild(notice);
        children.push(row);
        continue;
      }
      if (editor) {
        row.className += ' queue-editing';
        row.appendChild(editor);
        children.push(row);
        continue;
      }
      const preview = document.createElement('span');
      preview.textContent =
        '@' +
        (task.agentAlias || agent.alias) +
        ' · ' +
        (task.steering?.state === 'uncertain'
          ? 'Steering unconfirmed · '
          : task.status === 'queued'
            ? ''
            : task.status + ' · ') +
        (task.conversation
          ? task.conversation.mode === 'shared'
            ? 'Shared conversation · '
            : 'Selected context · '
          : '') +
        task.description;
      preview.title = task.error ? task.description + '\n' + task.error : task.description;
      row.appendChild(preview);
      let menuBody;
      const button = (label, run) => {
        const icons = {
          Edit: 'rename',
          Remove: 'delete',
          Retry: 'retry',
          'Continue with another agent': 'resume',
          'Steer now': 'steer',
          'Run now': 'resume',
          'Move to front': 'up',
          '↑': 'up',
          '↓': 'down',
        };
        const names = { '↑': 'Move prompt up', '↓': 'Move prompt down' };
        const b = OrpheusMarkdown.iconButton(
          names[label] ||
            (['Steer now', 'Run now', 'Move to front'].includes(label)
              ? label
              : label + ' queued prompt'),
          icons[label],
        );
        b.addEventListener('click', () => {
          run();
          if (menuBody) menuBody.parentElement.open = false;
        });
        if (menuBody && ['Edit', '↑', '↓', 'Move to front'].includes(label))
          menuBody.appendChild(b);
        else row.appendChild(b);
        return b;
      };
      if (task.status === 'queued') {
        const grip = OrpheusMarkdown.iconButton(
          `Reorder queued message ${pending.indexOf(task) + 1}: Space to pick up, arrows to move, Space to drop, Escape to cancel`,
          'grip',
        );
        grip.className += ' queue-grip';
        const pendingIds = () =>
          currentState.sessionId === sessionId
            ? (currentState.tasks || [])
                .filter((t) => t.agentId === agent.id && t.status === 'queued' && !t.dismissed)
                .sort((a, b) => a.queueOrder - b.queueOrder)
                .map((t) => t.id)
            : [];
        const showOrder = (ids) =>
          ids.forEach((id, index) => {
            const node = queueRows.get(id);
            const parent = byId('queue-items');
            if (node && parent.children[index] !== node)
              parent.insertBefore(node, parent.children[index] || null);
          });
        grip.disabled = pending.length < 2 || pending.some((t) => t.steering);
        grip.draggable = !grip.disabled;
        grip.addEventListener('dragstart', (event) => {
          if (grip.disabled) return;
          queueDrag = { context, id: task.id };
          event.dataTransfer?.setData('text/plain', task.id);
        });
        grip.addEventListener('dragend', () => {
          queueDrag = undefined;
        });
        row.ondragover = (event) => {
          if (queueDrag?.context === context && !grip.disabled) event.preventDefault();
        };
        row.ondrop = (event) => {
          if (queueDrag?.context !== context || grip.disabled) return;
          event.preventDefault();
          const ids = pendingIds(),
            i = ids.indexOf(queueDrag.id),
            j = ids.indexOf(task.id);
          queueDrag = undefined;
          if (i < 0 || j < 0 || i === j) return;
          ids.splice(j, 0, ids.splice(i, 1)[0]);
          action('reorder', ids);
        };
        grip.addEventListener('keydown', (event) => {
          if (grip.disabled || ![' ', 'Escape', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
          event.preventDefault();
          const ids = pendingIds();
          if (!ids.includes(task.id)) return;
          if (
            queueMove &&
            (queueMove.id !== task.id || JSON.stringify(ids) !== JSON.stringify(queueMove.original))
          ) {
            queueMove = undefined;
            showOrder(ids);
            return;
          }
          if (event.key === 'Escape') {
            showOrder(ids);
            queueMove = undefined;
            grip.setAttribute('aria-pressed', 'false');
            byId('queue-status').textContent = 'Reordering cancelled';
            return;
          }
          if (event.key === ' ') {
            if (!queueMove) queueMove = { id: task.id, original: ids, ids: [...ids] };
            else {
              action('reorder', queueMove.ids);
              queueMove = undefined;
            }
          } else if (queueMove) {
            const order = queueMove.ids,
              i = order.indexOf(task.id),
              j = i + (event.key === 'ArrowUp' ? -1 : 1);
            if (j >= 0 && j < order.length) {
              order.splice(j, 0, order.splice(i, 1)[0]);
              showOrder(order);
              grip.focus?.();
            }
          }
          grip.setAttribute('aria-pressed', String(!!queueMove));
          byId('queue-status').textContent = queueMove
            ? `Position ${queueMove.ids.indexOf(task.id) + 1} of ${queueMove.ids.length}. Space to drop, Escape to cancel.`
            : 'Queued message moved';
        });
        row.insertBefore(grip, preview);
        const menu = document.createElement('details');
        menu.className = 'queue-more';
        const toggle = document.createElement('summary');
        toggle.className = 'quiet icon-button';
        toggle.title = 'Queued message actions';
        toggle.setAttribute('aria-label', toggle.title);
        OrpheusMarkdown.setButtonIcon(toggle, 'more');
        menuBody = document.createElement('div');
        menuBody.className = 'queue-menu';
        menu.append(toggle, menuBody);
        row.appendChild(menu);
        const execution = executionFor(agent.alias);
        const taskId = execution?.taskId,
          turnId = execution?.turnId;
        const steer = button('Steer now', () =>
          vscode.postMessage({
            type: 'queueAction',
            sessionId,
            agentId: agent.id,
            action: 'steer',
            ids: [task.id],
            taskId,
            turnId,
          }),
        );
        if (task.attachments?.length) steer.title = 'Attachments require a queued turn';
        if (task.skills?.length) steer.title = 'Skills require a separate turn';
        const separateTurn = !!(task.reviewFor || task.returnThreadRef || task.conversation);
        if (separateTurn)
          steer.title = task.conversation
            ? 'Shared context requires a separate turn'
            : 'Discussion requires a separate turn';
        steer.disabled =
          separateTurn ||
          !!task.skills?.length ||
          !!task.attachments?.length ||
          !agentAvailable(agent) ||
          !execution?.canSteer ||
          !taskId ||
          !turnId;
        steer.hidden = !isWorking(agent.alias) || !supportsSteering(agent);
        steer.classList.add('queue-steer');
        const steerLabel = document.createElement('span');
        steerLabel.textContent = 'Steer now';
        steer.appendChild(steerLabel);
        const run = button('Run now', () => action('run', [task.id]));
        run.hidden = isWorking(agent.alias);
        run.disabled = isWorking(agent.alias) || !agentAvailable(agent);
        const front = button('Move to front', () => {
          const ids = (currentState.tasks || [])
            .filter((t) => t.agentId === agent.id && t.status === 'queued' && !t.dismissed)
            .sort((a, b) => a.queueOrder - b.queueOrder)
            .map((t) => t.id);
          action('reorder', [task.id, ...ids.filter((id) => id !== task.id)]);
        });
        front.disabled = pending[0]?.id === task.id || pending.some((t) => t.steering);
        button('Edit', () => {
          const box = document.createElement('div');
          box.className = 'queue-editor';
          const input = document.createElement('textarea');
          input.rows = 3;
          input.value = task.description;
          input.setAttribute('aria-label', 'Edit queued prompt');
          const controls = document.createElement('div');
          controls.className = 'queue-editor-actions';
          const cancel = document.createElement('button');
          cancel.className = 'quiet';
          cancel.textContent = 'Cancel';
          cancel.addEventListener('click', () => {
            queueEditors.delete(task.id);
            queueSignature = undefined;
            renderQueue();
          });
          const saveEdit = document.createElement('button');
          saveEdit.className = 'quiet';
          saveEdit.textContent = 'Save';
          const update = () => {
            saveEdit.disabled = !input.value.trim();
          };
          input.addEventListener('input', update);
          saveEdit.addEventListener('click', () => {
            if (!input.value.trim()) return;
            const latest = currentState.tasks?.find(
              (t) => t.id === task.id && t.agentId === agent.id,
            );
            if (currentState.sessionId !== sessionId || latest?.status !== 'queued') return;
            box.dataset.saving = 'true';
            vscode.postMessage({
              type: 'queueAction',
              sessionId,
              agentId: agent.id,
              action: 'edit',
              ids: [task.id],
              text: input.value,
            });
          });
          controls.append(saveEdit, cancel);
          box.append(input, controls);
          queueEditors.set(task.id, box);
          queueSignature = undefined;
          renderQueue();
          input.focus?.();
        });
        for (const [label, step] of [
          ['↑', -1],
          ['↓', 1],
        ]) {
          const index = pending.findIndex((t) => t.id === task.id);
          const move = button(label, () => {
            if (currentState.sessionId !== sessionId) return;
            const ids = (currentState.tasks || [])
              .filter((t) => t.agentId === agent.id && t.status === 'queued' && !t.dismissed)
              .sort((a, b) => a.queueOrder - b.queueOrder)
              .map((t) => t.id);
            const i = ids.indexOf(task.id),
              j = i + step;
            if (i < 0 || j < 0 || j >= ids.length) return;
            const moved = ids.splice(i, 1)[0];
            ids.splice(j, 0, moved);
            action('reorder', ids);
          });
          move.disabled = index + step < 0 || index + step >= pending.length;
        }
      } else if (
        ['failed', 'interrupted', 'cancelled', 'timedOut'].includes(task.status) &&
        !currentState.tasks.some((t) => t.takeover?.sourceId === task.id)
      ) {
        button('Retry', () =>
          vscode.postMessage({ type: 'retryTask', sessionId, taskId: task.id }),
        );
        if (currentState.takeoverTasks?.includes(task.id))
          button('Continue with another agent', () =>
            vscode.postMessage({ type: 'takeoverTask', sessionId, taskId: task.id }),
          );
      }
      if (!['dispatching', 'running'].includes(task.status))
        button('Remove', () => action('remove', [task.id]));
      if (menuBody) row.appendChild(menuBody.parentElement);
      children.push(row);
    }
    reconcile(byId('queue-items'), children);
  }

  function renderSkills() {
    const list = byId('selected-skills');
    list.hidden = !selectedSkills.length;
    list.replaceChildren();
    for (const skill of selectedSkills) {
      const row = document.createElement('div');
      const details = document.createElement('details');
      const label = document.createElement('summary');
      label.textContent = '$' + skill.name + ' · Review instructions';
      const preview = document.createElement('pre');
      preview.dataset.digest = skill.digest;
      preview.textContent = 'Loading…';
      details.addEventListener('toggle', () => {
        if (details.open) vscode.postMessage({ type: 'previewSkill', choice: skill });
      });
      details.append(label, preview);
      const remove = document.createElement('button');
      remove.className = 'quiet';
      remove.textContent = '×';
      remove.title = 'Remove $' + skill.name;
      remove.setAttribute('aria-label', remove.title);
      remove.addEventListener('click', () => {
        selectedSkills = selectedSkills.filter((s) => s.name !== skill.name);
        promptEl.value = promptEl.value
          .replace(new RegExp('(^|\\s)\\$' + skill.name + '(?=\\s|$)', 'g'), '$1')
          .trimStart();
        hideMentions();
        renderContext();
        renderSkills();
        renderExecutionControls();
        resizePrompt();
        save();
        promptEl.focus?.();
      });
      row.append(details, remove);
      list.appendChild(row);
    }
    if (selectedSkills.length) {
      const note = document.createElement('small');
      note.textContent = 'Send shares these instructions with the recipient in a separate turn.';
      list.appendChild(note);
    }
  }

  let mentionStart = -1;
  let mentionIndex = 0;
  let mentionMatches = [];

  function currentMentionQuery() {
    const caret = promptEl.selectionStart;
    const before = promptEl.value.slice(0, caret);
    const match = before.match(/(?:^|\s)([@$])([^\s@$]*)$/);
    if (!match || (match[1] === '$' && !/^[a-zA-Z0-9_-]*$/.test(match[2]))) return null;
    return { skill: match[1] === '$', query: match[2], start: caret - match[2].length - 1 };
  }

  function updateMentions() {
    const found = currentMentionQuery();
    wantsSkills = !!found?.skill;
    if (!wantsSkills) skillCatalog = undefined;
    if (!found) {
      hideMentions();
      return;
    }
    const query = found.query.toLowerCase();
    if (found.skill && !skillCatalog) {
      hideMentions();
      if (!loadingSkills) {
        loadingSkills = true;
        vscode.postMessage({ type: 'listSkills' });
      }
      return;
    }
    mentionMatches = found.skill
      ? skillCatalog.filter((s) => s.name.toLowerCase().includes(query))
      : currentState.agents.filter((a) => a.alias.toLowerCase().startsWith(query));
    if (mentionMatches.length === 0) {
      hideMentions();
      return;
    }
    mentionStart = found.start;
    mentionIndex = 0;
    renderMentions();
  }

  function renderMentions() {
    mentionsEl.replaceChildren();
    mentionMatches.forEach((agent, index) => {
      const item = document.createElement('li');
      if (agent.digest) {
        const name = document.createElement('strong');
        name.textContent = '$' + agent.name;
        const description = document.createElement('span');
        description.textContent = agent.description;
        item.title = agent.description;
        item.append(name, description);
      } else item.textContent = `@${agent.alias}`;
      if (index === mentionIndex) item.classList.add('active');
      item.addEventListener('mousedown', (event) => {
        event.preventDefault();
        acceptMention(index);
      });
      mentionsEl.appendChild(item);
    });
    mentionsEl.hidden = false;
    mentionsEl.children[mentionIndex]?.scrollIntoView?.({ block: 'nearest' });
  }

  function hideMentions() {
    if (mentionMatches[0]?.digest) {
      skillCatalog = undefined;
      wantsSkills = false;
    }
    mentionStart = -1;
    mentionMatches = [];
    mentionsEl.hidden = true;
    mentionsEl.replaceChildren();
  }

  function acceptMention(index) {
    const agent = mentionMatches[index];
    if (!agent || mentionStart < 0) return;
    if (currentMentionQuery()?.start !== mentionStart) {
      hideMentions();
      return;
    }
    const caret = promptEl.selectionStart;
    const before = promptEl.value.slice(0, mentionStart);
    const after = promptEl.value.slice(caret);
    const token = agent.digest ? '$' + agent.name : '@' + agent.alias;
    if (agent.digest) {
      selectedSkills = [
        ...selectedSkills.filter((s) => s.name !== agent.name),
        { name: agent.name, digest: agent.digest },
      ];
      renderSkills();
      renderExecutionControls();
    }
    promptEl.value = before + token + ' ' + after;
    renderContext();
    const newCaret = before.length + token.length + 1;
    resizePrompt();
    promptEl.setSelectionRange(newCaret, newCaret);
    hideMentions();
    save();
  }

  promptEl.addEventListener('blur', () => {
    wantsSkills = false;
    hideMentions();
  });
  promptEl.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Escape' && (wantsSkills || !mentionsEl.hidden)) {
      event.preventDefault();
      wantsSkills = false;
      hideMentions();
      return;
    }
    if (
      loadingSkills &&
      wantsSkills &&
      currentMentionQuery()?.skill &&
      (event.key === 'Enter' || event.key === 'Tab')
    ) {
      event.preventDefault();
      return;
    }
    if (
      event.key === 'Enter' &&
      (event.metaKey || event.ctrlKey) &&
      event.shiftKey &&
      !event.isComposing
    ) {
      event.preventDefault();
      const selectedAgent = currentState.agents.find((agent) => agent.alias === agentSelect.value);
      const mode = !supportsSteering(selectedAgent) ? 'queue' : byId('submit-mode').value;
      submitComposer(
        isWorking(agentSelect.value) ? (mode === 'queue' ? 'steer' : 'queue') : 'queue',
      );
      return;
    }
    if (!mentionsEl.hidden) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        mentionIndex = (mentionIndex + 1) % mentionMatches.length;
        renderMentions();
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        mentionIndex = (mentionIndex - 1 + mentionMatches.length) % mentionMatches.length;
        renderMentions();
        return;
      }
      if (event.key === 'Tab' || event.key === 'Enter') {
        event.preventDefault();
        acceptMention(mentionIndex);
        return;
      }
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      byId('send').click();
    }
  });

  byId('permissions').addEventListener('click', () =>
    vscode.postMessage({
      type: 'configurePermissions',
      sessionId: currentState.sessionId,
      agentAlias: agentSelect.value,
    }),
  );

  byId('context-usage').addEventListener('click', () =>
    vscode.postMessage({ type: 'showContextUsageDetail', agentAlias: agentSelect.value }),
  );
  byId('compact-context').addEventListener('click', () =>
    vscode.postMessage({ type: 'submitPrompt', agentAlias: agentSelect.value, text: '/compact' }),
  );

  byId('stop').addEventListener('click', () =>
    vscode.postMessage({
      type: 'cancel',
      sessionId: currentState.sessionId,
      agentId: currentState.agents.find((a) => a.alias === agentSelect.value)?.id,
      taskId: executionFor(agentSelect.value)?.taskId,
      agentAlias: agentSelect.value,
    }),
  );

  byId('fallback').addEventListener('click', () =>
    vscode.postMessage({ type: 'configureFallback', sessionId: currentState.sessionId }),
  );
  for (const action of ['send', 'cancel'])
    byId('handover-' + action).addEventListener('click', () => {
      if (draftId)
        vscode.postMessage({
          type: 'sendHandover',
          sessionId: currentState.sessionId,
          id: draftId,
          text: action === 'send' ? byId('handover-text').value : undefined,
        });
    });
  byId('repositories').addEventListener('click', () =>
    vscode.postMessage({ type: 'manageRepositories', sessionId: currentState.sessionId }),
  );
  byId('change-workspace').addEventListener('click', () =>
    vscode.postMessage({ type: 'selectWorkspace' }),
  );
  byId('sign-in').addEventListener('click', () => vscode.postMessage({ type: 'requestSignIn' }));
  byId('configure-agent').addEventListener('click', () =>
    vscode.postMessage({ type: 'configureAgent' }),
  );
  for (const control of ['model', 'reasoning'])
    byId(control).addEventListener('click', () =>
      vscode.postMessage({ type: 'configureModel', agentAlias: agentSelect.value, control }),
    );
  let sequence = 0;
  let recovering = false;
  window.addEventListener('message', (event) => {
    const message = event.data;
    if (message?.type === 'skillList') {
      loadingSkills = false;
      if (wantsSkills && currentMentionQuery()?.skill) {
        skillCatalog = message.skills;
        updateMentions();
      }
      return;
    }
    if (message?.type === 'skillPreview') {
      for (const row of byId('selected-skills').children) {
        const preview = row.children[0]?.children[1];
        if (preview?.dataset.digest === message.digest) preview.textContent = message.instructions;
      }
      return;
    }
    if (message?.type === 'responseUpdate') {
      if (message.sequence <= sequence || recovering) return;
      const task = currentState.tasks?.find((t) => t.id === message.taskId);
      if (
        message.sequence !== sequence + 1 ||
        message.sessionId !== currentState.sessionId ||
        !task ||
        task.startedAt !== message.startedAt ||
        task.status !== 'running'
      ) {
        recovering = true;
        vscode.postMessage({ type: 'ready' });
        return;
      }
      sequence = message.sequence;
      task.responseParts = message.parts;
      task.partialResult = message.parts
        .filter((part) => part.type === 'text')
        .map((part) => part.text)
        .join('\n\n');
      changedTasks.add(task.id);
      if (!framePending) {
        framePending = true;
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(paintUpdates);
        else paintUpdates();
      }
      return;
    }
    if (event.data?.type === 'promptAccepted') {
      if (pendingPrompt?.requestId === event.data.requestId) {
        if (
          currentState.sessionId === pendingPrompt.sessionId &&
          agentSelect.value === pendingPrompt.agent &&
          promptEl.value === pendingPrompt.text &&
          pendingPrompt.skills === JSON.stringify(selectedSkills) &&
          pendingPrompt.quotedSelections === JSON.stringify(quotedSelections) &&
          pendingPrompt.discussion === discussion &&
          pendingPrompt.contextScope === contextScope &&
          pendingPrompt.contextIds === JSON.stringify([...picked]) &&
          (!discussion || byId('discussion-quote').value === pendingPrompt.quote)
        ) {
          promptEl.value = '';
          picked.clear();
          previewSignature = undefined;
          contextPreview.open = false;
          selectedSkills = [];
          quotedSelections = [];
          renderQuotedSelections();
          renderSkills();
          renderExecutionControls();
          hideMentions();
          if (discussion) clearDiscussion();
        }
        pendingPrompt = undefined;
        renderContext();
        save();
        resizePrompt();
      }
      return;
    }
    if (event.data?.type === 'clipboardResult') {
      clipboardResult(event.data);
      return;
    }
    if (event.data?.type === 'attachmentRejected') {
      showAttachmentRejection(event.data.name, event.data.reason);
      return;
    }
    if (event.data?.type === 'state') {
      if (message.sequence !== undefined) {
        if (message.sequence <= sequence) return;
        sequence = message.sequence;
        recovering = false;
      }
      const incoming = event.data.state;
      // Ignore responses to superseded plan-preview requests.
      if (
        incoming.planPreviewToken !== undefined &&
        incoming.planPreviewToken !== planPreviewRequestToken
      ) {
        incoming.planPreview = currentState.planPreview;
        incoming.planPreviewToken = currentState.planPreviewToken;
      }
      // Switching attachment roots can recreate the webview. In that case the
      // first snapshot is already a chat, with focus on the document body.
      const opened =
        incoming.view === 'chat' &&
        (currentState.view === 'history' ||
          (!currentState.sessionId && incoming.sessionId && document.hasFocus?.()));
      const next = chatKey(incoming);
      if (chatKey(currentState) !== next || incoming.view !== 'chat') hideSelectedQuote();
      if (chatKey(currentState) !== next) {
        const previous = chatKey(currentState) ?? saved.sessionId;
        lastSentComposerAlias = undefined;
        pendingPrompt = undefined;
        if (discussion) clearDiscussion();
        if (previous && previous !== next) {
          if (promptEl.value || quotedSelections.length)
            drafts.set(previous, {
              text: promptEl.value,
              skills: selectedSkills,
              quotes: quotedSelections,
            });
          else drafts.delete(previous);
          const draft = drafts.get(next);
          drafts.delete(next);
          promptEl.value = draft?.text || '';
          selectedSkills = draft?.skills || [];
          quotedSelections = draft?.quotes || [];
          resizePrompt();
        }
        wantsSkills = false;
        hideMentions();
        renderSkills();
        renderQuotedSelections();
      }
      if (incoming.view === 'history' && currentState.view !== 'history')
        historySearchEl.value = '';
      currentState = incoming;
      if (currentState.error) {
        pendingPrompt = undefined;
        loadingSkills = false;
      }
      render();
      if (opened) {
        save();
        // VS Code can restore focus to the webview when the selected History
        // row disappears. Focus after layout, unless the user moved elsewhere.
        const focusComposer = () => {
          if (currentState.view !== 'chat' || chatKey(currentState) !== next) return;
          const active = document.activeElement;
          if (!active || active === document.body || historyListEl.contains(active))
            promptEl.focus({ preventScroll: true });
        };
        window.requestAnimationFrame(focusComposer);
      }
    }
  });
  vscode.postMessage({ type: 'ready' });
})();
