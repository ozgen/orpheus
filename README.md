<img src="media/orpheus-icon.png" alt="Orpheus logo" width="128">

# Orpheus

[![CI](https://github.com/ozgen/orpheus/actions/workflows/ci.yml/badge.svg)](https://github.com/ozgen/orpheus/actions/workflows/ci.yml)
[![Release](https://github.com/ozgen/orpheus/actions/workflows/release.yml/badge.svg)](https://github.com/ozgen/orpheus/actions/workflows/release.yml)
[![codecov](https://codecov.io/gh/ozgen/orpheus/branch/main/graph/badge.svg)](https://codecov.io/gh/ozgen/orpheus)
[![VS Code Marketplace](https://img.shields.io/visual-studio-marketplace/v/orpheus-project.orpheus)](https://marketplace.visualstudio.com/items?itemName=orpheus-project.orpheus)

> **Your agents. Your accounts. Your rules.**

Orpheus is a free, open-source, local-first VS Code extension that turns your **own, already-authorized** AI coding agent accounts into one elastic, agent-led engineering team inside a single editor. It holds no model and no inference endpoint; every response comes from a provider you're already signed in to, and Orpheus only coordinates which agent does what, when, and under what permissions. See [docs/product-vision.md](docs/product-vision.md) for the full vision.

## Why Orpheus

- **One chat surface for every provider you already pay for**, instead of separate extensions and panels.
- **Elastic collaboration, not a fixed pipeline.** Any eligible agent can propose a plan for a complex objective; you review, edit, approve, or reject it before anything runs.
- **Delegation never escalates permissions.** A handoff is always re-evaluated against the receiving agent's own policy, and every delegated or plan-driven task shows up in the conversation like any other turn.

## Demo

Watch Orpheus in the VS Code Extension Development Host. The walkthrough covers account and agent setup, MCP, delegation, repository permissions, skill completion and a review handoff.

![Orpheus demo showing how to configure agents, assign repository access and preview a review request](media/demo.gif)

## Example

`@architect` (Codex) is asked to add a feature. It discovers `@coder` (Codex) and `@reviewer` (Codex) are available and proposes a two-task plan: implement, then review. You edit and approve it; nothing runs yet. Clicking **Start execution** dispatches the implementation to `@coder`, then feeds its result into the review task for `@reviewer`, one task at a time, with pause/cancel available throughout.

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

## Remember Claude file approvals

Select a workspace and your Claude agent, then click **File approvals** beside the composer. Choose **Read**, **Edit** or **Write** separately. Select **Ask when Claude requests permission**, **Allow for this conversation** or **Always allow in this workspace**. You can also remember a choice on an eligible approval card or choose **Allow once** or **Deny**.

Conversation choices expire when the host reloads or the conversation changes workspace. Workspace choices persist across restarts for the same agent, account and runtime configuration. Revoke a choice under **Management → Accounts**. Revoking a choice affects future requests.

Orpheus checks absolute file paths inside the selected project. Hidden paths, paths outside the project, ambiguous targets, delegated tasks, shell commands and external tools still need individual decisions when Claude asks. Native Claude can independently allow or deny an action. A saved choice cannot override a native denial.

## Use a personal skill with any agent

Type `$` in the composer, filter by name, and choose a skill with the arrow keys and **Tab** or **Enter**. You can also click a match. For example, choose `@rev`, select `$review-it`, and type “Check this change for regressions.” Expand **Review instructions** to inspect the text or use **×** to remove it. The message header shows the selected skill names and recipient after submission. This records what was attached to the task. The model may still interpret the instructions differently or encounter a permission denial. Only a picker selection attaches instructions. Pasting a dollar-prefixed word alone leaves it as ordinary text in Orpheus.

Orpheus discovers personal `SKILL.md` files one directory below `$CODEX_HOME/skills` (default `~/.codex/skills`) and `~/.agents/skills`. Linked skill folders work. The Codex folder wins for duplicate names. Each file needs a Markdown body and a front matter `name`. Hidden folders and files over 128 KiB are skipped.

Send shares the selected Markdown bodies with the chosen provider as prompt instructions, up to 128 KiB combined. Orpheus saves a copy in the local task for queued execution and retry. Removing the skill token from a queued prompt drops its instructions. Skills use a separate turn and keep the agent’s normal permissions. Orpheus does not automatically attach referenced files, run bundled scripts or install provider-specific tools. The provider may retain the instructions in its conversation context.

## Supported providers

| Provider             | Status                                                                 |
| -------------------- | ---------------------------------------------------------------------- |
| OpenAI Codex         | Implemented (Native Codex; SIWC temporarily disabled for new accounts) |
| GitHub Copilot       | Implemented (device-code sign-in, bundled CLI runtime)                 |
| Anthropic Claude     | Implemented (native CLI, dev host only)                                |
| Gemini (Antigravity) | Implemented (native ACP, restricted conversation-only chat)            |

Each account uses its provider's supported authentication flow. For Codex, select **Add account → ChatGPT (Codex)** — Native Codex (Codex-managed browser login) is the only method offered; the picker is skipped since it's currently the only option. Native login remains subject to your organization's Codex access controls; it does not override them. Sign in with ChatGPT (SIWC) is temporarily disabled for new accounts (a product decision, reactivatable); an existing SIWC account is shown as requiring migration and is never silently converted or dropped — reauthenticating it performs a fresh Native Codex sign-in and moves that same account to native in place, preserving its id, label, agent assignments and conversation history, though its existing provider-side threads cannot be resumed afterward (a fresh thread starts on the next message). Orpheus-managed credentials use VS Code's `SecretStorage`. Claude and Gemini (Antigravity) use your separately installed native CLI and its credential storage; Orpheus does not extract native credentials. No separate Gemini API integration or API key is required. See [Claude native authentication](specs/001-orpheus-foundation/research.md#claude-native-f5) and the [Antigravity integration scope](specs/001-orpheus-foundation/research.md#antigravity-integration-plan).

Gemini initially supports one native Google account with multiple independent agents and ACP sessions. Configure `orpheus.antigravityExecutablePath` if automatic detection cannot find `agy`/`agy.exe`. The verified profile uses CLI **1.5.32** or **1.6.2** and native **Starter Quota** on macOS. Windows/Ubuntu live verification remains outstanding. File, terminal, web, MCP and delegation tools, model tuning, steering and compaction remain disabled for this profile. Native capacity retries appear as progress activity. Existing Google authentication is retained when an Orpheus account is removed.

## Capabilities

- Chat with a configured agent: streaming, cancellation, and persistence across restarts.
- Multiple agent aliases on one account, each with independent instructions and threads.
- Delegation-compatible teammate discovery and manual delegation, where the receiver can enforce the inherited permissions.
- Configurable delegation authorization: directed grants per conversation or workspace, batch selection, revocation; no more re-approving every repeat handoff.
- Agent-led collaboration planning: any eligible agent can propose a multi-task plan for you to edit, approve, or reject. Approval never starts execution by itself.
- Automatic, dependency-aware sequential execution of an approved plan, with start/pause/resume/cancel and safe restart recovery.
- Account quota display, per-agent context usage, persistent prompt queues, and provider-supported compaction and steering.
- Per-agent Speed selection for Codex (Standard/Fast), mapped to the app-server's `serviceTier`; Fast is offered only when the selected model's live catalog reports support for it, and defaults to Standard.
- Claude (user-installed native CLI) supports model and reasoning selection from a static CLI catalog. Native execution consent is separate from individual tool approvals. Claude runs under its own policy and billing with no Orpheus filesystem or network sandbox.
- Attach files, images and PDFs to a prompt via the composer's attach button, drag-and-drop, or clipboard paste. Images use each provider's own native mechanism; text content is inlined directly for Codex and Claude, and delivered via Copilot's own native path-backed attachment. PDFs use Copilot's native document delivery where confirmed, and fall back to local, text-layer-only extraction (no OCR) for providers without a native PDF mechanism. Attachments survive prompt queuing, editing, reordering, retry and session recovery; unsupported types/sizes, scanned/encrypted/corrupt PDFs are always reported, never silently dropped. Gemini (Antigravity) support is pending verification against its pinned CLI.

## MCP, discovery and delegation

The **Use experimental MCP instead of dynamic tools for Codex accounts** setting (`orpheus.mcpDelegationEnabled`) selects Codex's collaboration transport. It is off by default; Codex reconnects to apply changes. Copilot already uses MCP, and Claude uses its native MCP bridge. Gemini's production MCP/delegation support remains disabled.

Enabling MCP does not make every configured agent discoverable or authorize every handoff. **Allow agents to delegate tasks** permits delegation evaluation; caller identity, directed authorization and permission compatibility still apply.

Currently, `list_teammates` returns delegation-compatible candidates, excluding the caller. In the five-agent F5 example, `@rev` discovers only `@coder` and `@test`: Codex supports its read-only/no-network delegation ceiling, while Claude does not; Gemini delegation is disabled. Authentication or direct-chat readiness alone does not establish delegation compatibility. A returned candidate can still require approval, and a disconnected account is not automatically unavailable.

**You do not need to recreate agents or repeat tool calls.** Existing agent records are reused. The current tool omits blocked candidates and does not return availability or exclusion fields. Generated teammate context now uses the same eligibility check as MCP.

**Planned, not implemented:** separate authorized discovery of configured peers, with cached availability and delegation-blocking reasons. Visibility must not grant execution, and unauthorized agent information must remain undisclosed. The [F5 diagnostic report](specs/001-orpheus-foundation/research.md#antigravity-f5-diagnostics) records the current filters, directional examples and proposed discovery boundary.

## Current limitations

**Restricted:** Codex-to-Copilot delegation requires a receiver-verified full-access/network/never-ask permission profile; Claude has no quota discovery or live account-verified model catalog. File approvals control supported tools — its CLI has no sandbox Orpheus can verify, so only one, fully-unrestricted ceiling is ever used.

**Planned:** parallel task dispatch, replanning, and intelligent agent selection within a plan (today's executor is sequential-only).

## Install and run the private preview

Only one extension host can use the same Orpheus storage directory at a time. If another window owns it, close that window and choose **Retry**. See [DEVELOPMENT.md](DEVELOPMENT.md) for verification limits. Provider-specific restrictions below remain in force.

Use VS Code **1.106+**. Select the VSIX for your operating system and CPU. Close any running Orpheus development host first. In a regular VS Code window, open **Extensions → … → Install from VSIX…**, choose the package and reload when prompted. Verify the installed version under **Extensions → Orpheus**. Use a trusted scratch repository for the first test.

For Claude, install the original Claude Code CLI separately. Choose **Orpheus: Sign In → Claude (native CLI)** and complete authentication in the native tool if needed. Check readiness in **Orpheus: Management → Accounts**. Native tools may have access beyond the workspace. Review each permission request and its scope.

### Run from source

Use **Node 24** for development.

1. `npm ci`, then press **F5** ("Run Orpheus Extension").
2. Run **Orpheus: Open Chat** from the Command Palette (Secondary Side Bar by default).
3. Run **Orpheus: Sign In**, choose a provider, then **Orpheus: Configure Agent**.
4. Mention an agent by alias in the composer, or open **Orpheus: Management** for agents, accounts, and delegation grants.

Before contributing, run `npm run typecheck`, `npm run lint`, `npm run format:check`, and `npm test` (no live provider account needed).

## Security and limitations

- VS Code Workspace Trust is required; Orpheus does not run in untrusted or virtual workspaces.
- Delegation grants and Orpheus-managed credentials use `SecretStorage`; native runtimes manage their own credential storage. This does not isolate them from another process running as the same OS user.
- Codex's and Copilot's native runtimes are bundled (the official `@github/copilot` CLI, spawned out-of-process over its own supported stdio JSON-RPC transport). The Copilot SDK's platform-specific packages, which embed a proprietary Microsoft OneAuth component with no redistribution rights, are deliberately excluded and never bundled (see [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)). Claude and Antigravity launch your own installed executables.

## License

GNU GPLv3; see [LICENSE](LICENSE). The Apache-2.0 Codex runtime is bundled via npm; no global CLI install is required. The GitHub Copilot CLI is bundled under its own license's redistribution grant; the Copilot SDK itself is MIT, but its platform-specific packages (embedding a proprietary, non-redistributable Microsoft OneAuth component) are never bundled. See the limitation above. The official ACP SDK is Apache-2.0; Antigravity is not bundled. Full dependency licenses: [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

## Learn more

- [docs/product-vision.md](docs/product-vision.md), [docs/architecture.md](docs/architecture.md), [docs/security.md](docs/security.md), [docs/provider-capabilities.md](docs/provider-capabilities.md)
- [foundation specification](specs/001-orpheus-foundation/spec.md): feature spec, plan, and tasks (GitHub Spec Kit shape)
- [DEVELOPMENT.md](DEVELOPMENT.md): current status and open verification items (current implementation and verification status)

Preview changes: [CHANGELOG.md](CHANGELOG.md). Report bugs through [GitHub Issues](https://github.com/ozgen/orpheus/issues).
