import type { ManagementSection } from './managementProtocol.ts';

export interface ManagementHtmlOptions {
  cssUri: string;
  jsUri: string;
  cspSource: string;
  initialSection?: ManagementSection;
}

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
  <title>Orpheus Management</title>
</head>
<body data-initial-section="${initialSection ?? 'agents'}">
  <nav id="tabs">
    <button class="tab" data-section="agents">Agents</button>
    <button class="tab" data-section="accounts">Accounts</button>
    <button class="tab" data-section="delegation">Delegation</button>
    <button class="tab" data-section="settings">Settings</button>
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
      <div id="agent-speed-field">
        <label>Speed
          <select id="agent-speed"></select>
        </label>
        <div class="info-line">Fast responds more quickly but consumes credits faster than Standard.</div>
        <div class="info-line" id="agent-speed-unsupported" hidden>Fast is not available for the selected model. Choose Standard to continue, or select a model that supports Fast.</div>
      </div>
      <label>Custom instructions <textarea id="agent-instructions"></textarea></label>
      <label id="agent-permissionMode-field">Permission mode
        <select id="agent-permissionMode">
          <option value="">Read-only (default)</option>
          <option value="workspaceWrite">Workspace write</option>
        </select>
      </label>
      <label id="agent-approvalPolicy-field">Approval policy
        <select id="agent-approvalPolicy">
          <option value="">Ask before escalation (default)</option>
          <option value="untrusted">Ask for untrusted commands</option>
          <option value="never">Never ask</option>
        </select>
      </label>
      <label id="agent-networkAccess-field"><input type="checkbox" id="agent-networkAccess" /> Allow network access</label>
      <label>Delegation authorization (Orpheus's own — separate from Codex's approval policy above)
        <select id="agent-delegationAuthorization">
          <option value="">Ask before accepting a delegated task (default)</option>
          <option value="allow">Allow eligibility (directed grant or manual approval required)</option>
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
      <p>No accounts configured yet.</p>
    </div>
    <div id="accounts-list"></div>
    <button id="account-new">Add account</button>
  </section>

  <section id="section-delegation" data-section="delegation" hidden>
    <div id="delegation-unavailable" class="empty-state" hidden>
      <p>Configure at least two agents to delegate between them.</p>
    </div>
    <form id="delegation-form">
      <label>Originating agent
        <select id="delegation-fromAlias" required></select>
      </label>
      <label>Receiving agent
        <select id="delegation-toAlias" required></select>
      </label>
      <div id="delegation-context" class="info-line"></div>
      <div id="delegation-accounts" class="info-line"></div>
      <div id="delegation-preview" class="info-line"></div>
      <label>Task description <textarea id="delegation-task" required></textarea></label>
      <div id="delegation-form-error" class="form-error" hidden></div>
      <div class="form-actions">
        <button type="submit" id="delegation-submit">Delegate</button>
        <button type="button" id="delegation-cancel">Cancel</button>
      </div>
    </form>
    <h3>Directed collaboration authorization</h3>
    <p>Manual approval remains the default. Participation does not grant trust.</p>
    <div id="authorization-teammates"></div>
    <label>Scope <select id="authorization-scope"><option value="session">This conversation</option><option value="workspace">This workspace, including future conversations</option></select></label>
    <label><input id="authorization-both" type="checkbox" /> Both directions with the originating agent (no trust between selected teammates)</label>
    <button id="authorization-grant">Authorize selected teammates</button>
    <div id="authorization-list"></div>
  </section>

  <section id="section-settings" data-section="settings" hidden>
    <h3>Agent delegation</h3>
    <label><input type="checkbox" id="setting-delegationEnabled" /> Allow agents to delegate tasks to other agents</label>
    <div class="info-line">User-level only: a workspace or folder (including an untrusted repository) cannot override this setting.</div>
    <label><input type="checkbox" id="setting-mcpDelegationEnabled" /> Use experimental MCP instead of dynamic tools for Codex accounts</label>
    <div class="info-line">Codex reconnects to apply this choice. Copilot uses MCP only; its bridge starts with a native session.</div>
    <h3>Conversation</h3>
    <label>Default prompt behavior <select id="setting-defaultPromptSubmitMode"><option value="queue">Queue</option><option value="steer">Steer active turn</option></select></label>
    <h3>Collaboration mechanism by account</h3>
    <div id="settings-accounts-empty" class="empty-state" hidden>
      <p>No accounts configured yet.</p>
    </div>
    <div id="settings-accounts"></div>
  </section>

  <script src="${jsUri}"></script>
</body>
</html>`;
}
