(function () {
  const vscode = acquireVsCodeApi();
  const byId = (id) => document.getElementById(id);
  const agentSelect = byId('agent-select');
  const historyEl = byId('history');
  const promptEl = byId('prompt');
  const mentionsEl = byId('mentions');
  const historyListEl = byId('history-list');
  const historyItemsEl = byId('history-items');
  const historySearchEl = byId('history-search');
  let currentState = { accounts: [], agents: [], history: [], pendingApprovals: [], view: 'chat' };
  const saved = vscode.getState() || {};
  promptEl.value = saved.draft || '';

  // Mirrors src/ui/relativeTime.ts because the webview cannot import host modules.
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
    vscode.setState({ draft: promptEl.value, agent: agentSelect.value });
  }

  let lastSentComposerAlias;
  function notifyComposerSelection() {
    if (agentSelect.value && agentSelect.value !== lastSentComposerAlias) {
      lastSentComposerAlias = agentSelect.value;
      vscode.postMessage({ type: 'composerAgentSelected', agentAlias: agentSelect.value });
    }
  }
  function permissionLabel(agent) {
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
  function renderSelection() {
    const agent = currentState.agents.find((a) => a.alias === agentSelect.value);
    byId('model').textContent = agent?.model || 'Default model';
    byId('reasoning').textContent = agent?.reasoningEffort || 'Default reasoning';
    const permission = byId('permissions');
    permission.title = `@${agent?.alias || 'Agent'} · ${permissionLabel(agent)}. Change for this conversation only.`;
    permission.setAttribute('aria-label', permission.title);
    permission.dataset.mode = currentState.workspaceFree
      ? 'conversation'
      : agent?.permissionMode || 'readOnly';
    byId('permission-label').textContent = currentState.workspaceFree
      ? 'Chat only'
      : { readOnly: 'Read-only', workspaceWrite: 'Workspace', dangerFullAccess: 'Full access' }[
          agent?.permissionMode
        ] || 'Read-only';
    const usage =
      agent && currentState.contextUsage ? currentState.contextUsage[agent.id] : undefined;
    byId('context-bar').hidden = !usage;
    if (usage) {
      const pct =
        usage.modelContextWindow != null
          ? Math.round((usage.totalTokens / usage.modelContextWindow) * 100)
          : undefined;
      const contextBtn = byId('context-usage');
      contextBtn.textContent =
        pct != null ? `${pct}% context` : `${usage.totalTokens.toLocaleString()} tokens`;
      contextBtn.title = `${usage.totalTokens.toLocaleString()} tokens${usage.modelContextWindow != null ? ` of ${usage.modelContextWindow.toLocaleString()}` : ''}${pct != null ? ` (${pct}%)` : ''} — as of ${formatRelativeTime(usage.observedAt)}`;
    }
    byId('compact-context').disabled = Boolean(currentState.busy);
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
      const more = details(`approval-context:${approval.requestId}`, 'Context');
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
      node = document.createElement('div');
      node.className = 'markdown message-segment';
      node.appendChild(OrpheusMarkdown.renderMarkdown(part.text, markdownActions));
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
    row.label.textContent = author;
    return row;
  }
  function renderResponseActions(row, markdown) {
    if (!row.actions) {
      const actions = document.createElement('div');
      actions.className = 'response-actions';
      const copy = OrpheusMarkdown.iconButton('Copy response as Markdown');
      copy.classList.add('copy-response');
      copy.addEventListener('click', () => copyText('copyResponse', row.markdown, copy));
      actions.appendChild(copy);
      row.node.appendChild(actions);
      row.actions = actions;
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
      const progress = document.createElement('div');
      progress.className = 'execution-progress';
      const started = Date.parse(task.startedAt);
      progress.append(
        document.createTextNode(approvals.length ? 'Waiting for approval ' : 'Working '),
      );
      if (Number.isFinite(started)) progress.appendChild(elapsedNode(started));
      children.push(progress);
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
      children.push(retry);
    }
    reconcile(row.body, children);
  }
  function renderDelegation(task, tasks, pending, used) {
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
    const entry = currentState.history.find(
      (item) => item.taskId === task.id && item.role === 'assistant',
    );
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
      tasks
        .filter((child) => child.delegatedBy && child.parentTaskId === task.id)
        .map((child) => renderDelegation(child, tasks, pending, used)),
    );
    renderResponseActions(row, markdown);
    const children = [summary, contextLine('Task', task.description), row.node];
    if (task.error) children.push(contextLine('Error', task.error));
    // Approvals stay in the conversation, outside every collapsed delegation.
    reconcile(node, children);
    return node;
  }
  function renderConversation() {
    const changing = renderedSession !== currentState.sessionId;
    const nearBottom =
      changing || historyEl.scrollHeight - historyEl.scrollTop - historyEl.clientHeight < 60;
    const scrollTop = historyEl.scrollTop;
    if (changing) {
      rowCache.clear();
      partCache.clear();
      approvalCache.clear();
      expanded.clear();
      activityGroups.clear();
      renderedSession = currentState.sessionId;
    }
    const rows = [];
    const pending = (currentState.pendingApprovals || []).filter(
      (entry) => !entry.sessionId || entry.sessionId === currentState.sessionId,
    );
    const used = new Set();
    const tasks = currentState.tasks || [];
    const standaloneDelegations = new Set();
    const childDelegations = (taskId) =>
      taskId
        ? tasks
            .filter((task) => task.delegatedBy && task.parentTaskId === taskId)
            .map((task) => renderDelegation(task, tasks, pending, used))
        : [];
    for (const [index, entry] of currentState.history.entries()) {
      const task = tasks.find((candidate) => candidate.id === entry.taskId);
      if (task?.delegatedBy) {
        if (
          !tasks.some((parent) => parent.id === task.parentTaskId) &&
          !standaloneDelegations.has(task.id)
        ) {
          rows.push(renderDelegation(task, tasks, pending, used));
          standaloneDelegations.add(task.id);
        }
        continue;
      }
      const agent = currentState.agents.find((candidate) => candidate.id === entry.agentId);
      const key =
        entry.role === 'assistant' && entry.taskId
          ? `reply:${entry.taskId}`
          : `history:${index}:${entry.agentId}:${entry.role}`;
      const row = messageRow(
        key,
        entry.role,
        entry.role === 'user' ? 'You' : `@${agent?.alias || entry.agentAlias || 'Agent'}`,
      );
      row.node.dataset.key = key;
      row.taskId = entry.taskId;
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
        renderResponseActions(row, entry.content);
      }
      rows.push(row.node);
    }
    for (const task of tasks.filter(
      (entry) =>
        !entry.delegatedBy &&
        (entry.status === 'running' || tasks.some((child) => child.parentTaskId === entry.id)) &&
        !currentState.history.some(
          (history) => history.role === 'assistant' && history.taskId === entry.id,
        ),
    )) {
      const agent = currentState.agents.find((candidate) => candidate.id === task.agentId);
      const row = messageRow(
        `reply:${task.id}`,
        'assistant',
        `@${agent?.alias || task.agentAlias || 'Agent'}`,
      );
      row.node.dataset.key = `reply:${task.id}`;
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
        !tasks.some((parent) => parent.id === task.parentTaskId) &&
        !standaloneDelegations.has(task.id)
      )
        rows.push(renderDelegation(task, tasks, pending, used));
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
    for (const approval of pending)
      if (!used.has(approval.requestId)) rows.push(renderApproval(approval));
    reconcile(historyEl, rows);
    for (const id of approvalCache.keys())
      if (!pending.some((entry) => entry.requestId === id)) approvalCache.delete(id);
    historyEl.scrollTop = nearBottom ? historyEl.scrollHeight : scrollTop;
  }
  setInterval(() => {
    for (const node of document.querySelectorAll('[data-elapsed-start]'))
      node.textContent = elapsed(Date.now() - Number(node.dataset.elapsedStart));
  }, 1000);
  function renderHistoryList() {
    const query = historySearchEl.value.trim().toLowerCase();
    const sessions = (currentState.sessions || []).filter((s) =>
      query ? s.title.toLowerCase().includes(query) : true,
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
      open.addEventListener('click', () =>
        vscode.postMessage({ type: 'openSession', sessionId: session.id }),
      );
      const title = document.createElement('span');
      title.className = 'history-item-title';
      title.textContent = session.title;
      title.title = session.title;
      open.title = session.title;
      const meta = document.createElement('span');
      meta.className = 'history-item-meta';
      const agentBadges = session.participantAliases.map((a) => `@${a}`).join(' ');
      meta.textContent = [formatRelativeTime(session.lastActivity), agentBadges]
        .filter(Boolean)
        .join(' · ');
      open.append(title, meta);
      row.appendChild(open);

      const actions = document.createElement('div');
      actions.className = 'history-item-actions';
      const renameBtn = OrpheusMarkdown.iconButton('Rename conversation', 'rename');
      // Use host dialogs because VS Code webviews disable prompt() and confirm().
      renameBtn.addEventListener('click', () => {
        vscode.postMessage({ type: 'renameSession', sessionId: session.id });
      });
      const deleteBtn = OrpheusMarkdown.iconButton('Delete conversation', 'delete');
      deleteBtn.addEventListener('click', () => {
        vscode.postMessage({ type: 'deleteSession', sessionId: session.id });
      });
      actions.append(renameBtn, deleteBtn);
      row.appendChild(actions);

      historyItemsEl.appendChild(row);
    }
  }

  byId('history-back').addEventListener('click', () => vscode.postMessage({ type: 'backToChat' }));
  historySearchEl.addEventListener('input', renderHistoryList);

  function render() {
    const inHistoryView = currentState.view === 'history';
    historyListEl.hidden = !inHistoryView;
    if (inHistoryView) renderHistoryList();

    const selected = agentSelect.value || saved.agent;
    agentSelect.replaceChildren();
    for (const agent of currentState.agents) {
      const option = document.createElement('option');
      option.value = agent.alias;
      option.textContent = `@${agent.alias}`;
      option.title = agent.provider === 'codex' ? 'Codex' : agent.provider;
      agentSelect.appendChild(option);
    }
    if (currentState.agents.some((a) => a.alias === selected)) agentSelect.value = selected;
    notifyComposerSelection();
    renderSelection();
    const hasConversation =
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
    byId('error').textContent = [currentState.error, currentState.warning]
      .filter(Boolean)
      .join(' ');
    byId('error').hidden = !currentState.error && !currentState.warning;
    byId('status').textContent = currentState.accounts.some((a) => a.connected)
      ? 'Connected'
      : currentState.accounts.length
        ? 'Ready to connect'
        : 'Not signed in';
    byId('send').hidden = Boolean(currentState.busy);
    byId('stop').hidden = !currentState.busy;
    byId('send').disabled = !currentState.agents.length;
    for (const id of ['agent-select', 'permissions', 'model', 'reasoning'])
      byId(id).disabled = Boolean(currentState.busy) || !currentState.agents.length;
    byId('workspace-label').textContent = currentState.workspaceLabel || '';
    byId('change-workspace').disabled = Boolean(currentState.busy);
  }
  byId('send').addEventListener('click', () => {
    const text = promptEl.value.trim();
    if (!text || !agentSelect.value || currentState.busy) return;
    vscode.postMessage({ type: 'submitPrompt', agentAlias: agentSelect.value, text });
    promptEl.value = '';
    save();
  });
  promptEl.addEventListener('input', () => {
    save();
    updateMentions();
  });
  agentSelect.addEventListener('change', () => {
    save();
    notifyComposerSelection();
    renderSelection();
  });

  let mentionStart = -1;
  let mentionIndex = 0;
  let mentionMatches = [];

  function currentMentionQuery() {
    const caret = promptEl.selectionStart;
    const before = promptEl.value.slice(0, caret);
    const match = before.match(/(?:^|\s)@([^\s@]*)$/);
    if (!match) return null;
    return { query: match[1], start: caret - match[1].length - 1 };
  }

  function updateMentions() {
    const found = currentMentionQuery();
    if (!found) {
      hideMentions();
      return;
    }
    const query = found.query.toLowerCase();
    mentionMatches = currentState.agents.filter((a) => a.alias.toLowerCase().startsWith(query));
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
      item.textContent = `@${agent.alias}`;
      if (index === mentionIndex) item.classList.add('active');
      item.addEventListener('mousedown', (event) => {
        event.preventDefault();
        acceptMention(index);
      });
      mentionsEl.appendChild(item);
    });
    mentionsEl.hidden = false;
  }

  function hideMentions() {
    mentionStart = -1;
    mentionMatches = [];
    mentionsEl.hidden = true;
    mentionsEl.replaceChildren();
  }

  function acceptMention(index) {
    const agent = mentionMatches[index];
    if (!agent || mentionStart < 0) return;
    const caret = promptEl.selectionStart;
    const before = promptEl.value.slice(0, mentionStart);
    const after = promptEl.value.slice(caret);
    promptEl.value = `${before}@${agent.alias} ${after}`;
    const newCaret = before.length + agent.alias.length + 2;
    promptEl.setSelectionRange(newCaret, newCaret);
    hideMentions();
    save();
  }

  promptEl.addEventListener('keydown', (event) => {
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
      if (event.key === 'Escape') {
        hideMentions();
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
    vscode.postMessage({ type: 'cancel', agentAlias: currentState.activeAlias }),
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
  window.addEventListener('message', (event) => {
    if (event.data?.type === 'clipboardResult') {
      clipboardResult(event.data);
      return;
    }
    if (event.data?.type === 'state') {
      currentState = event.data.state;
      render();
    }
  });
  vscode.postMessage({ type: 'ready' });
})();
