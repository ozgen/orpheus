export interface ChatHtmlOptions {
  cssUri: string;
  jsUri: string;
  cspSource: string;
  logoUri: string;
  markdownUri: string;
}

export function renderChatHtml({
  cssUri,
  jsUri,
  cspSource,
  logoUri,
  markdownUri,
}: ChatHtmlOptions): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${cspSource}; style-src ${cspSource}; script-src ${cspSource};" />
  <link rel="stylesheet" href="${cssUri}" />
  <title>Orpheus Chat</title>
</head>
<body>
  <header id="workspace-bar">
    <img src="${logoUri}" alt="" width="18" height="18" />
    <button id="change-workspace" class="quiet" title="Change workspace for this conversation"><span id="workspace-label"></span><span aria-hidden="true">⌄</span></button>
    <span id="status" role="status">Not connected</span>
    <button id="workspace-more" class="quiet" aria-label="Workspace actions" title="Repositories and fallback" popovertarget="workspace-actions">•••</button>
    <div id="workspace-actions" popover>
      <button id="repositories" class="quiet" title="Attach local Git repositories and assign agent permissions">Repos</button>
      <button id="fallback" class="quiet" title="Configure agent takeover after quota limits or outages">Fallback</button>
    </div>
  </header>
  <div class="notice">
    <div id="error" role="alert" hidden></div>
    <button class="quiet" id="dismiss-notice" aria-label="Dismiss notification" title="Dismiss">×</button>
  </div>

  <section id="history-list" hidden>
    <div id="history-toolbar">
      <button id="history-back" class="quiet" title="Back to conversation" aria-label="Back">←</button>
      <input id="history-search" type="search" placeholder="Search all workspaces…" aria-label="Search conversations" />
    </div>
    <div id="history-items" aria-label="Conversations"></div>
  </section>

  <main id="history" aria-label="Conversation"></main>
  <button id="add-to-chat" type="button" class="quiet" hidden title="Add selected text to your draft">Add to chat</button>
  <section id="welcome">
    <h2>What would you like to work on?</h2>
    <p>Choose an agent below to start a conversation.</p>
    <button id="sign-in">Sign in</button>
    <button id="configure-agent">Configure agent</button>
  </section>
  <footer>
      <button id="jump-request" class="quiet" hidden></button>
      <button id="jump-latest" hidden>Latest ↓</button>
      <section id="handover" hidden aria-label="Review task handover">
        <strong id="handover-title"></strong>
        <textarea id="handover-text" aria-label="Edit the handover before sending"></textarea>
        <button id="handover-send">Review and send</button>
        <button class="quiet" id="handover-cancel">Cancel</button>
      </section>
      <div id="plan-panel" hidden></div>
      <div id="prompt-queue" hidden><div class="queue-header"><button id="queue-toggle" class="quiet" aria-expanded="false" aria-controls="queue-items" title="Show queued prompts"><span id="queue-count"></span></button><span id="queue-pause"></span></div><div id="queue-items" hidden></div><span id="queue-status" class="sr-only" role="status" aria-live="polite"></span></div>
    <div id="composer">
      <ul id="mentions" hidden></ul>
      <div id="conversation-context">
        <label for="context-mode">Context</label>
        <select id="context-mode" aria-label="Conversation context" title="Choose which chat messages to include with your prompt">
          <option value="independent">Independent</option>
          <option value="shared">Shared conversation</option>
          <option value="selected">Selected context</option>
        </select>
        <span id="context-explicit" hidden>Quote only</span>
        <details id="context-preview" hidden>
          <summary id="context-summary"></summary>
          <div id="context-info"></div>
          <div id="context-list"></div>
        </details>
      </div>
      <div id="selected-skills" hidden></div>
      <div id="attachments" hidden></div>
      <div id="selected-quotes" hidden aria-label="Quoted selections"></div>
      <section id="discussion" hidden aria-label="Review a reply with another agent">
        <div class="discussion-heading">
          <strong id="discussion-route"></strong>
          <button type="button" class="quiet" id="remove-quote" aria-label="Remove quoted reply">×</button>
        </div>
        <details id="discussion-preview"><summary>Review quoted reply</summary>
          <textarea id="discussion-quote" rows="5" aria-label="Edit quoted reply"></textarea>
        </details>
        <div id="discussion-note"></div>
      </section>

      <textarea id="prompt" rows="3" aria-label="Message your agent" placeholder="Ask anything, @ for agents, $ for skills"></textarea>
      <div id="composer-controls">
        <select id="agent-select" aria-label="Agent"></select>
        <button id="agent-picker" hidden class="quiet" popovertarget="agent-menu" aria-label="Choose agent"></button>
        <div id="agent-menu" popover>
          <input type="search" id="agent-filter" placeholder="Find an agent or account" aria-label="Find an agent or account" />
          <div id="agent-results"></div>
        </div>
        <button id="attach" class="quiet" title="Attach files or images" aria-label="Attach files or images">
          <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><path d="M11 4.5 5.5 10a2 2 0 1 0 2.8 2.8L13.8 7.3a3.5 3.5 0 1 0-5-5L3.3 7.8" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" /></svg>
        </button>
        <button id="permissions" class="quiet permissions-button" title="Permissions for the selected agent" aria-label="Configure permissions for this conversation">
          <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5 13 3.5v4c0 3-2.5 5.5-5 7-2.5-1.5-5-4-5-7v-4z" fill="none" stroke="currentColor" stroke-width="1.2" /></svg>
          <span id="permission-label">Read-only</span>
        </button>
        <button id="model" class="quiet" title="Select model">Model</button>
        <button id="reasoning" class="quiet" title="Select reasoning effort">Reasoning</button>
      <select id="submit-mode" hidden aria-label="Submission behavior"><option value="queue">Queue</option><option value="steer">Steer active turn</option></select>
      <div id="context-bar" hidden>
        <button id="context-usage" class="quiet" aria-label="Context usage for the selected agent"></button>
        <button id="compact-context" class="quiet" title="Compact context" aria-label="Compact context">Compact</button>
      </div>
        <span id="agent-status" class="sr-only" role="status"></span>
        <span id="composer-actions">
        <button id="send" title="Send message (Enter)" aria-label="Send message">↑</button>
        <button id="stop" title="Stop response" aria-label="Stop response" hidden>■</button>
        </span>
      </div>
    </div>
    <span id="clipboard-status" class="sr-only" role="status" aria-live="polite"></span>
  </footer>
  <script src="${markdownUri}"></script>
  <script src="${jsUri}"></script>
</body>
</html>`;
}
