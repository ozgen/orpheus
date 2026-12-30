<img src="media/orpheus-icon.png" alt="Orpheus logo" width="128">

# Orpheus

[![CI](https://github.com/ozgen/orpheus/actions/workflows/ci.yml/badge.svg)](https://github.com/ozgen/orpheus/actions/workflows/ci.yml)
[![Release](https://github.com/ozgen/orpheus/actions/workflows/release.yml/badge.svg)](https://github.com/ozgen/orpheus/actions/workflows/release.yml)
[![codecov](https://codecov.io/gh/ozgen/orpheus/branch/main/graph/badge.svg)](https://codecov.io/gh/ozgen/orpheus)
[![VS Code Marketplace](https://img.shields.io/visual-studio-marketplace/v/ozgen.orpheus)](https://marketplace.visualstudio.com/items?itemName=ozgen.orpheus)

> **Let Claude design it. Let Codex implement it. Let Copilot review it. All in one conversation.**

Orpheus brings Codex, GitHub Copilot, Claude Code and Gemini (Antigravity) into one VS Code chat. Share a reply with another agent or delegate a task without copying prompts between extensions.

Each agent keeps its own thread. You choose which messages to share, which local repositories Codex can use and when a collaboration plan starts.

Orpheus is free and open source. It coordinates agents locally. Prompts and shared content go to the providers you select, whose account limits and charges still apply.

[Get started](#get-started) · [Compare providers](#supported-providers) · [Share context](#discuss-a-reply-with-another-agent) · [Work across repositories](#work-across-local-repositories) · [Changelog](CHANGELOG.md)

## Get started

Use **VS Code 1.106 or later** with a trusted local folder. You need one supported provider account to chat. You can configure multiple agents on the same account.

If you installed the private beta (`orpheus-project.orpheus`), disable it before enabling this extension. VS Code keeps the two profiles separate. Keep the old installation until you have verified your history. Reauthenticate accounts and review permissions as needed.

1. In **Extensions**, search for `@id:ozgen.orpheus` or choose **… → Install from VSIX…** and select `orpheus-universal.vsix`. The same file works on macOS, Windows and glibc Linux, on x64 and arm64. Reload if prompted.
2. Run **Orpheus: Sign In**. Choose a provider and approve its download if prompted. Follow the provider's sign-in steps. For Claude, open **Management → Accounts → Authenticate** after creating the account.
3. Run **Orpheus: Configure Agent**. Give the agent an alias such as `coder`. Add a second alias such as `reviewer` to try the example below.
4. Run **Orpheus: Open Chat**. Check the workspace, selected agent and permissions above and below the composer.

### What gets installed?

The extension itself is about **2.1 MiB**. It runs inside your existing VS Code. It asks before downloading a missing runtime from the npm registry. You can cancel and retry. Each provider uses its own sign-in flow. Agents on the same host reuse a verified runtime without sharing account directories.

| Component      | Approximate download on Apple Silicon | When needed                              |
| -------------- | ------------------------------------: | ---------------------------------------- |
| Orpheus VSIX   |                               2.1 MiB | Once                                     |
| Codex          |                               135 MiB | First use                                |
| GitHub Copilot |                               158 MiB | First use                                |
| Claude Code    |                               153 MiB | When no local Claude executable is found |

Downloads vary by platform and version. Extraction needs extra disk space. Orpheus verifies the pinned SHA-512 digest, extracts with system tar and removes the archive. A new runtime version needs a new download. Managed downloads need direct HTTPS access to `registry.npmjs.org`. An invalid explicit Claude path stops setup until corrected. Gemini still requires a separate Antigravity installation.

### Updating provider runtimes

Update Orpheus in VS Code. The extension includes the SDK code you need. When a managed CLI version changes, Orpheus shows the provider and version before downloading it on first use. Choose **Download** to install it alongside the previous version. If you cancel, you can retry later.

Orpheus reuses the same account directories and credential storage. If a provider rejects an expired login, authenticate the existing account again under **Management → Accounts**. You do not need to delete the account or its chats.

After the new runtime connects, Orpheus checks older managed versions for that provider and platform. An open window may still need the old version even between messages. Finish any work there and reload that window when convenient. Orpheus retries cleanup automatically. It leaves unrecognized installations, modified packages and separately installed CLIs alone. Keeping the old files does not switch you back to an older CLI automatically.

### Try a two-agent review

Send this to your first agent.

> @coder Design a URL shortener with expiration, custom aliases and click counts. Keep it simple. Do not use tools or change files.

On the completed answer, choose **Ask another agent**, select `@reviewer` and inspect the quoted text. Send this question.

> Which component could we remove from the first release? Explain the trade-off without using tools or editing files.

Choose **Return to @coder for a decision** to send back the review. The original agent can now respond to the specific objection. In the default **Independent** mode, switching agents alone does not share the proposal.

## Demo

Watch Orpheus in the VS Code Extension Development Host. The walkthrough covers account and agent setup, MCP, delegation, repository permissions, skill completion and a review handoff.

![Orpheus demo showing how to configure agents, assign repository access and preview a review request](media/demo.gif)

## Delegate a task or run a plan

For a single handoff, run **Orpheus: Delegate Task** or ask an eligible agent to delegate. For work with dependencies, try this prompt with two configured teammates.

> Propose a plan for @coder to implement the change and @reviewer to review the result. Wait for my approval.

Use **Management → Delegation** to grant or revoke access for a conversation or workspace. Select multiple recipients to edit grants together.

Review the tasks, recipients and dependencies. **Approve** saves the plan. **Start execution** runs tasks one at a time and passes prerequisite results to dependent tasks. Each handoff still goes through the delegation checks. You can pause, resume or cancel the plan.

## Work across local repositories

**Native Windows** requires the Codex elevated sandbox. Use drive paths such as `@coder Update "C:\Projects\web client" and run its tests.` Both approval dialogs warn that Codex can read files outside attached repositories. Unassigned attached roots are denied. Writes require an approved writable root and the agent's write permission. For stricter read isolation open a Linux checkout in VS Code via WSL.

### Request access in a prompt

In a trusted Git workspace on Windows, macOS or Linux, give a Codex agent the full local path of another Git root. Quote paths containing spaces. For example, try `@coder Read the backend API and delegate to @frontend to update "~/Projects/web client" and its tests.` Both aliases must be configured Codex agents.

Orpheus checks the paths you type before sending. Review each agent, path and access level. For edits, a read-only shield prompts you to review **Permission mode → Workspace write** separately. This changes the conversation shield until you reset it.

| Choice                      | Effect                                                                                                                                                   |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Allow once                  | Use the requested roots for this turn and its authorized handoffs.                                                                                       |
| Allow for this conversation | Attach the roots to this conversation. Manage them under **Repos**.                                                                                      |
| Always allow                | Remember access for these agents, accounts and directories on future explicit requests. Revoke under **Management → Accounts → Repository permissions**. |
| Deny or dismiss             | Keep the draft and send nothing.                                                                                                                         |

One-time and remembered requests use fresh agent threads. The transcript stays visible. Repeat the path in follow-ups or choose conversation access for continuing work. Repository approval does not authorize delegation itself. The sender must be allowed to perform the work it delegates.

### Configure access manually

On Windows, macOS or Linux, click the workspace name to choose a primary Git root. In a trusted conversation, select **••• → Repos → Add local repositories…** and choose one or more independent Git roots. They stay outside the VS Code workspace.

1. Select each repository and Codex alias row to set **No access**, **Read only** or **Read and write**. Added folders start with no access. The primary starts with the agent's current access.
2. Select **Save repository access → Apply**. Verify the paths and aliases. Saving starts fresh provider threads and keeps visible chat history. Set the agent shield to workspace write if you want edits.
3. Try `@coder Update the API field and its web client in both repositories. Run each project's tests and summarize the changes separately.`

Use **Repos → Return to single workspace** to disconnect the set and restore ordinary provider permissions. Finish queued work and active plans first. Each Git checkout keeps its branch. Changes are independent and can partially succeed. Review and commit separately. Git metadata stays read-only and VS Code's native diff requires Git to recognize the repository.

Only attach trusted code. The restrictions govern Codex sandbox filesystem operations. External MCP servers have independent permissions. Repository settings do not redact shared chat content, attachments or agent messages. See [provider capabilities](docs/provider-capabilities.md).

## Answer multiple-choice questions

When the latest agent reply contains a question ending in `?` followed by a Markdown list of two or more choices, Orpheus shows a picker above the composer. Choose an option or write your own answer. Use **Back** and **Next** to navigate, then **Review answers** to append your choices to the draft. Check the recipient and press **Send**. Dismiss the picker to reply normally.

These choices prepare a follow-up message. If the agent is still working, normal queue or steering behavior applies. Native provider questions and permission requests keep their own controls.

## Continue a stopped task with another agent

In a trusted single workspace, select **Continue with another agent** on a failed, timed-out or interrupted direct task. Pick a recipient, edit the handover and choose **Review and send**. Verify the account and permissions. If Codex stops after reaching its limit, for example, you can start a new task with `@cla` in a trusted workspace. Native Claude has broader access than a sandboxed Codex turn and requires explicit confirmation. The original task stays visible and its paused queue stays with the original agent.

The editable handover includes the prompt, steering messages, partial response, provider-reported changes, failed activity titles and selected skill instructions. It lists current Git filenames when available. They may include unrelated edits. The recipient uses its own thread and checks the working tree. Attachments, private reasoning and raw tool logs are excluded. Review text before sharing across accounts.

Use **••• → Fallback** to select a mode.

- **Manual takeover** is the default. Use **Retry** instead to wait for the original provider and try again later.
- **Automatic for this conversation** or **Always for this workspace** lets you select an ordered chain, such as `@coder → @cla → @rev`. Confirm the recipients and data sharing. Aliases on the same account may share a limit.
- **Disable for this conversation** overrides workspace automation. **Clear workspace and current conversation rules** restores the default here and removes the workspace rule.

Automatic fallback handles recognized quota or service availability failures on submitted turns in the active conversation. It shares task text, follow-ups, partial output, reported changes, failed activity names and skill names. It excludes the manual Git inventory and skill bodies. Each recipient is tried at most once. Normal delegation checks apply. Broader permissions open an editable draft for manual approval. Cancellation, permission denials, uncertain interruption, background conversations, multi-repository tasks, agent delegations and plan steps do not trigger automatic fallback.

## Consult another agent before answering

For a read-only planning turn that waits for your answers, try `@coder /plan Use request_user_input to ask me whether a zone should require a context or use the default. Give two options and wait for my decision. Do not edit files.`

When Codex sends a structured question, select an answer, write your own, skip it or choose **Ask another agent** or **Discuss with multiple agents**. Select eligible reviewers and optionally add context. Check the recipients, permissions and content before sharing. Choose **Review all listed questions** to get advice on the remaining non-secret questions in one round.

Reviewers use their existing threads and normal delegation checks. Reviews may use provider quota and appear in conversation history. Codex reviewers are restricted to read-only mode with sandbox networking disabled. Other providers retain their authorized delegation permissions. You can discuss further or accept an explicit recommendation. Only your selections go back as answers. Secret questions and permission approvals cannot be sent for review.

This works for questions raised inside Orpheus. An ordinary prompt restores default mode. A nonblocking request can expire while the agent continues. For ordinary replies use the discussion flow below.

## Discuss a reply with another agent

Select text in the conversation and choose **Add to chat** to add a compact quote card above your message. Expand the card to review or edit the full selection, or remove it with **×**. Your draft and selected agent stay in place. The preview is shortened visually; Send includes the full quoted text with your message.

Check the workspace above the chat before sending. With one folder open, Orpheus selects its Git root or the folder itself. To keep the conversation independent of that project, select **Change → General conversation** before the first prompt.

Configure an alias for each account in Management. The agent selector shows the alias, provider and account label. Each agent keeps its own provider thread and context usage in each conversation, even when aliases share an account. Switching back resumes that agent’s thread. The chat view shows messages from multiple agents, and their workspace permissions may allow access to the same files.

Choose **Context** in the composer. The mode is saved for this conversation.

| Mode                  | What the next direct prompt includes                                                                           |
| --------------------- | -------------------------------------------------------------------------------------------------------------- |
| Independent (default) | Your prompt and any explicit attachments or skills. Each agent resumes its own thread.                         |
| Shared conversation   | Also includes up to six recent messages from completed direct turns, including your prompts and agent replies. |
| Selected context      | Check individual messages to include for this send. Selections clear after sending or changing recipients.     |

Expand the message count to check the text, target agent and account before sending. Shared text goes to that provider and may remain in its thread. Switching back to Independent stops adding excerpts. Start a new conversation for a fresh thread. Only visible message text is included, excluding activity logs, attachment contents, skill instructions and delegated or takeover turns. With no eligible messages you can send the first prompt normally. Above 24,000 characters, choose fewer messages. These prompts run as separate turns with the context captured at submission.

For example, after `@cla` proposes a URL shortener, choose **Selected context**, select `@coder`, check Claude’s proposal and ask “Review the proposed architecture for unnecessary complexity.” In **Shared conversation**, recent replies are included automatically when you send.

**Ask another agent** uses only its explicit quote instead of adding these excerpts.

1. Ask one agent for a proposal. On its completed reply, choose **Ask another agent**.
2. Check the recipient and account above the composer. Change the agent selector to choose a different recipient.
3. Expand **Review quoted reply** and remove anything you do not want to share. Type your own question, for example “I agree with point one. Check whether point two works offline.”
4. Press **Send** to queue the discussion. When the review finishes, choose **Return to @alias for a decision**. Check the editable review, add optional guidance, and press **Send**. The first agent is asked to explain which objections changed its recommendation and what remains unresolved. Nothing is forwarded automatically. The × button removes the quote.

The return shortcut requires the original agent, account and conversation thread. If the thread changes, use **Ask another agent** and include the context you want to share. Reviews and returns run as separate turns. When Codex identifies one final answer, the preview uses that answer. Otherwise, check the full text in the preview for progress notes before sending.

The recipient receives the edited text and your guidance alongside its own existing thread. Orpheus does not attach the other agent’s transcript, files or tool events. The prompt asks for analysis only. The recipient retains its normal runtime permissions, so select read-only permissions where supported if edits must be prevented. Claude still requires a trusted workspace and its native execution authorization.

After a restart, check **Needs attention** in the agent’s queue. **Retry** puts an interrupted prompt back in the queue. If the queue is paused, select **Run now** to run just that prompt or **Resume queue** to continue all pending prompts for that agent. Check for partial work before retrying. Reviews and returns require a separate turn, so **Steer now** is disabled for them.

## Find a conversation across workspaces

Open **History** in a trusted window and select a conversation to start typing. The chat switches to its original workspace while your editor stays on the current project. Check the workspace label before sending. Drafts, attachments, permissions and provider threads stay with the conversation. **New Chat** starts in the editor’s project.

Orpheus keeps ownership of each workspace it opens until the extension host exits. If another window owns the workspace, close that window before selecting its chat here. If an older conversation has no identifiable workspace, open its original folder once.

## Approve a pending operation

In a trusted single workspace, Codex, Claude and Copilot agents are instructed to request narrow tool permissions when needed. Review the request and approve it to continue the pending operation automatically. Orpheus pauses the execution timeout of the task and its waiting parents during the decision. Denying a request does not trigger an automatic retry.

Provider rules can prevent a request. Codex Never ask, multi-repository restrictions and conversation-only mode still apply. An approval cannot grant GitHub membership or restart an already completed turn.

## Remember Claude file approvals

Select a workspace and your Claude agent, then click **File approvals** beside the composer. Choose **Read**, **Edit** or **Write** separately. Select **Ask when Claude requests permission**, **Allow for this conversation** or **Always allow in this workspace**. You can also remember a choice on an eligible approval card or choose **Allow once** or **Deny**.

Conversation choices expire when the host reloads or the conversation changes workspace. Workspace choices persist across restarts for the same agent, account and runtime configuration. Revoke a choice under **Management → Accounts**. Revoking a choice affects future requests.

Orpheus checks absolute file paths inside the selected project. Hidden paths, paths outside the project, ambiguous targets, delegated tasks, shell commands and external tools still need individual decisions when Claude asks. Native Claude can independently allow or deny an action. A saved choice cannot override a native denial.

## Use a skill with any agent

Orpheus discovers your personally installed skills. No engineering skills are bundled with the extension.

Type `$` in the composer, filter by name, and choose a skill with the arrow keys and **Tab** or **Enter**. You can also click a match. For example, choose `@rev`, select `$review-it`, and type “Check this change for regressions.” Expand **Review instructions** to inspect the text or use **×** to remove it. The message header shows the selected skill names and recipient after submission. This records what was attached to the task. The model may still interpret the instructions differently or encounter a permission denial. Only a picker selection attaches instructions. Pasting a dollar-prefixed word alone leaves it as ordinary text in Orpheus.

Orpheus discovers personal `SKILL.md` files one directory below `$CODEX_HOME/skills` (default `~/.codex/skills`) and `~/.agents/skills`. Linked skill folders work. The Codex folder wins for duplicate names. Each file needs a Markdown body and a front matter `name`. Hidden folders and files over 128 KiB are skipped.

Send shares the selected Markdown bodies with the chosen provider as prompt instructions, up to 128 KiB combined. Orpheus saves a copy in the local task for queued execution and retry. Removing the skill token from a queued prompt drops its instructions. Skills use a separate turn and keep the agent’s normal permissions. Orpheus does not automatically attach referenced files, run bundled scripts or install provider-specific tools. The provider may retain the instructions in its conversation context.

## Supported providers

| Provider             | Setup                                                                                                      | What to expect                                                                                                                                  |
| -------------------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| OpenAI Codex         | Choose **ChatGPT (Codex)** and sign in through Native Codex. Approve the first download.                   | Agent chat, planning questions, delegation and access to additional local repositories.                                                         |
| GitHub Copilot       | Use device-code sign-in. Login and chat use the same CLI. An explicit `COPILOT_CLI_PATH` takes precedence. | Agent chat and MCP collaboration with compatible teammates.                                                                                     |
| Anthropic Claude     | Choose **Claude (native CLI)** in a trusted workspace.                                                     | Works in the installed extension. Check **Management → Accounts** for readiness. File approvals do not provide a filesystem or network sandbox. |
| Gemini (Antigravity) | Install the supported Antigravity CLI and sign in with Google.                                             | Restricted conversation only. No file tools, attachments or delegation.                                                                         |

Orpheus stores managed credentials in VS Code SecretStorage. Claude Code and Antigravity use their own credential stores. Your organization’s provider access controls still apply.

**Migrating an older Codex account** — If an account is marked for migration, reauthenticate it to use Native Codex. Your agent assignments and local chat history remain available. The next message starts a fresh provider thread.

Gemini initially supports one native Google account with multiple independent agents and ACP sessions. Configure `orpheus.antigravityExecutablePath` if automatic detection cannot find `agy`/`agy.exe`. The verified profile uses CLI **1.5.32** or **1.6.2** and native **Starter Quota** on macOS. Windows/Ubuntu live verification remains outstanding. File, terminal, web, MCP and delegation tools, model tuning, steering and compaction remain disabled for this profile. Native capacity retries appear as progress activity. Existing Google authentication is retained when an Orpheus account is removed.

## Chat and attachments

Each alias has its own instructions and thread. Orpheus saves chat history and queued prompts across restarts. Context usage belongs to the active thread. Quota belongs to the account. Steering and compaction depend on the provider.

Codex defaults to Standard speed. Fast appears when the live model catalog supports it. Claude uses a static model list. Granting native execution consent leaves file approvals in place.

Attach files with the paperclip, drag and drop, or paste. Attachments survive queue edits, retries and recovery. Codex, Claude and Copilot handle images natively. Codex and Claude receive text inline. Copilot reads text and PDFs from files. For providers without PDF support, Orpheus extracts the text layer locally. It reports unsupported files, oversized inputs and scanned, encrypted or corrupt PDFs. Gemini attachments remain unverified.

## MCP, discovery and delegation

The **Use experimental MCP instead of dynamic tools for Codex accounts** setting (`orpheus.mcpDelegationEnabled`) selects Codex's collaboration transport. It is off by default; Codex reconnects to apply changes. Copilot already uses MCP, and Claude uses its native MCP bridge. Gemini's production MCP/delegation support remains disabled.

Enabling MCP does not make every configured agent discoverable or authorize every handoff. **Allow agents to delegate tasks** permits delegation evaluation; caller identity, directed authorization and permission compatibility still apply.

`list_teammates` lists compatible recipients and excludes the caller. A teammate can be available for direct chat yet unable to enforce the sender’s restrictions. For example, a read-only Codex task cannot be delegated to unrestricted Claude. Listed teammates may still require approval.

## Current limitations

- Open different folders or saved workspaces side by side. Windows in the same VS Code profile share accounts and agent settings. Each workspace keeps its own history, attachments and approvals, even when you change the repository targeted by a chat.
- The same workspace can have one active Orpheus window. All windows without a folder share one general workspace. Close the duplicate and choose **Retry**. Overlapping repository writes and unrestricted writes conflict across windows.
- On upgrade, open a chat’s previous primary folder to see its history. Open an empty window for chats without a folder. Orpheus keeps the original files as a backup and asks for workspace approvals again.
- Plans run sequentially. There is no parallel dispatch or automatic replanning.
- Codex-to-Copilot delegation requires a receiver-verified full-access profile with networking enabled and a never-ask policy. Keep your existing restrictions if that scope is too broad.
- Claude has no quota discovery or live account-verified model catalog. Native tools may have access beyond the workspace.
- Manual takeover has been tested after a window reload. Automatic fallback on a live provider quota limit still needs verification.

## Run from source

Use **Node 24** for development.

1. `npm ci`, then press **F5** ("Run Orpheus Extension").
2. Run **Orpheus: Open Chat** from the Command Palette (Secondary Side Bar by default).
3. Run **Orpheus: Sign In**, choose a provider, then **Orpheus: Configure Agent**.
4. Mention an agent by alias in the composer, or open **Orpheus: Management** for agents, accounts, and delegation grants.

Before contributing, run `npm run typecheck`, `npm run lint`, `npm run format:check`, and `npm test` (no live provider account needed).

## Security

- VS Code Workspace Trust is required; Orpheus does not run in untrusted or virtual workspaces.
- Delegation grants and Orpheus-managed credentials use `SecretStorage`; native runtimes manage their own credential storage. This does not isolate them from another process running as the same OS user.
- The universal VSIX excludes native provider binaries and the platform-specific Copilot SDK packages containing OneAuth. Copilot uses the official CLI over stdio.

## License

Orpheus uses [GNU GPLv3](LICENSE). Provider tools remain subject to their own licenses. See [Third-party licenses](THIRD_PARTY_LICENSES.md).

## Learn more

- [docs/product-vision.md](docs/product-vision.md), [docs/architecture.md](docs/architecture.md), [docs/security.md](docs/security.md), [docs/provider-capabilities.md](docs/provider-capabilities.md)
- [foundation specification](specs/001-orpheus-foundation/spec.md): feature spec, plan, and tasks (GitHub Spec Kit shape)
- [DEVELOPMENT.md](DEVELOPMENT.md): current status and open verification items (current implementation and verification status)

## Feedback

[Report a bug](https://github.com/ozgen/orpheus/issues) with your Orpheus version, VS Code version, operating system, provider and steps to reproduce it. Remove credentials, private prompts and repository details before sharing logs or screenshots.
