export interface ManagementHtmlOptions {
  cssUri: string;
  jsUri: string;
  cspSource: string;
  initialSection?: 'agents' | 'accounts';
}

/** Pure HTML-string builder — no vscode import, same shape as chatWebviewHtml.ts. */
export function renderManagementHtml({
  cssUri,
  jsUri,
  cspSource,
  initialSection,
}: ManagementHtmlOptions): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource}; script-src ${cspSource};" />
  <link rel="stylesheet" href="${cssUri}" />
  <title>Orpheus — Manage Agents &amp; Accounts</title>
</head>
<body data-initial-section="${initialSection ?? 'agents'}">
  <nav id="tabs">
    <button class="tab" data-section="agents">Agents</button>
    <button class="tab" data-section="accounts">Accounts</button>
  </nav>
  <div id="error" role="alert" hidden></div>

  <section id="section-agents" data-section="agents">
    <div id="agents-empty" class="empty-state" hidden>
      <p>No agents configured yet.</p>
    </div>
    <div id="agents-list"></div>
    <button id="agent-new">New agent</button>

    <form id="agent-form" hidden>
      <h3 id="agent-form-title">New agent</h3>
      <label>Alias (unique) <input id="agent-alias" required /></label>
      <label>Display name <input id="agent-displayName" /></label>
      <label>Role / responsibility <input id="agent-role" /></label>
      <label>Account
        <select id="agent-accountId" required></select>
      </label>
      <label>Model
        <select id="agent-model"><option value="">Provider default</option></select>
      </label>
      <label>Reasoning effort
        <select id="agent-reasoningEffort"><option value="">Provider default</option></select>
      </label>
      <label>Custom instructions <textarea id="agent-instructions"></textarea></label>
      <label>Permission mode
        <select id="agent-permissionMode">
          <option value="">Read-only (default)</option>
          <option value="workspaceWrite">Workspace write</option>
        </select>
      </label>
      <label>Approval policy
        <select id="agent-approvalPolicy">
          <option value="">Ask before escalation (default)</option>
          <option value="untrusted">Ask for untrusted commands</option>
          <option value="never">Never ask</option>
        </select>
      </label>
      <label><input type="checkbox" id="agent-networkAccess" /> Allow network access</label>
      <label>Delegation authorization (Orpheus's own — separate from Codex's approval policy above)
        <select id="agent-delegationAuthorization">
          <option value="">Ask before accepting a delegated task (default)</option>
          <option value="allow">Allow delegated tasks automatically</option>
          <option value="deny">Never accept delegated tasks</option>
        </select>
      </label>
      <label>Execution timeout (seconds; blank inherits global, 0 disables)
        <input id="agent-executionTimeoutSeconds" type="number" min="0" max="2147483" step="any" />
      </label>
      <div id="agent-form-error" class="form-error" hidden></div>
      <div class="form-actions">
        <button type="submit" id="agent-save">Save</button>
        <button type="button" id="agent-cancel">Cancel</button>
        <button type="button" id="agent-duplicate" hidden>Duplicate</button>
        <button type="button" id="agent-delete" hidden>Delete</button>
      </div>
    </form>
  </section>

  <section id="section-accounts" data-section="accounts" hidden>
    <div id="accounts-empty" class="empty-state" hidden>
      <p>No accounts connected yet.</p>
    </div>
    <div id="accounts-list"></div>
    <button id="account-new">Sign in with ChatGPT</button>
  </section>

  <script src="${jsUri}"></script>
</body>
</html>`;
}
