# Changelog

Notable changes are recorded here using [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## Unreleased

- Show selected chat text as compact, expandable quote cards in the composer while sending the full selections.

- Select conversation text and choose **Add to chat** to quote it in your current draft.

- Remove bundled engineering skills from the extension. The `$` picker continues to discover personally installed skills.
- When a managed Codex, Claude or Copilot update is needed, Orpheus shows the exact version before downloading it. Your account settings and chats stay in place. Orpheus removes verified older copies only after the new version connects and other windows finish using them.

## 0.1.13 — 2026-12-29

- Continue an idle conversation from History in another VS Code window while the first window stays open. Replies stay in the original thread and workspace.
- Switching chats or hiding the sidebar releases the previous workspace lock once active work finishes. Both windows need the updated extension for automatic handoff.

## 0.1.12 — 2026-12-29

- Select a conversation in History and type directly in the sidebar. Replies use the conversation’s original workspace while your editor stays on the current project.
- Keep unsent drafts separate when switching between projects, even when both conversations have the same ID. The workspace label shows the folder name. Hover over it for the full path.

## 0.1.11 — 2026-12-29

- Correct the changelog to show which changes shipped in 0.1.10. Extension behavior is unchanged.

## 0.1.10 — 2026-12-29

- Continue a conversation from History in its original VS Code workspace. Unsent drafts stay with their own conversations.
- Run macOS checks separately from CI and Release.
- Use a mock timer in the overlapping approval test to prevent intermittent failures on Linux ARM64.

## 0.1.9 — 2026-12-29

- Rename and delete conversations from other workspaces in History. Orpheus blocks changes while another window owns the workspace.

## 0.1.8 — 2026-12-29

- Choose from 15 included engineering skills in the `$` picker without changing your personal installation.
- Search conversations across workspaces in History and read other workspaces’ messages without switching folders.
- Ask Codex, Claude and Copilot to request available tool permissions before reporting an access blocker. Approval continues the pending operation without repeating the task.
- Pause the task timeout while you review a tool request, including for parent tasks waiting on a delegated review.

## 0.1.7 — 2026-12-29

- Open local files outside the conversation workspace from chat links without adding a repository or changing agent permissions. Previews preserve the requested line and column.
- Confirm before opening common credential paths or relative links that resolve outside the selected repositories.

## 0.1.6 — 2026-12-29

- Updated the Marketplace name, description and search keywords to highlight multi-agent AI chat, delegation and code review. The extension ID remains `ozgen.orpheus`.
- Added a README example showing how Claude, Codex and Copilot can work together in one conversation.

## 0.1.5 — 2026-12-29

- Use Orpheus in multiple VS Code workspaces with shared accounts and agents. Each workspace has its own chats, attachments, task recovery and approvals.
- Import existing chats once by their previous primary folder. Chats without a folder appear in an empty window. Review permissions again in each workspace.
- Prevent overlapping repository writes across windows. Duplicate windows for the same workspace still offer Retry.

## 0.1.4 — 2026-12-29

- Switch the Marketplace ID to `ozgen.orpheus`. Private beta installs have a separate VS Code storage directory.

### Runtime delivery

- Install one universal VSIX on Windows, macOS and glibc Linux for x64 and arm64. The earlier `v0.1.3` tag was a release attempt. It did not establish a public release.
- Download Codex, GitHub Copilot or Claude Code on demand. Orpheus checks the pinned archive before extraction and reuses the installed version across accounts.
- Continue using an existing Claude installation or an explicit executable path. Native sign-in and agent permissions stay separate.
- Protect existing Copilot account directories during a failed setup and omit device codes from sign-in errors.

### Highlights for the first public release

- Use Codex, GitHub Copilot, Claude Code and Gemini (Antigravity) from one VS Code chat. Gemini is limited to conversation.
- Keep agent threads independent, share recent conversation text or select individual messages. Ask another agent to review a reply and return its feedback to the author.
- Delegate tasks to compatible agents and review plans before starting them. Dependent tasks receive the results of earlier steps.
- Give Codex agents separate access to local Git repositories without opening each repository in VS Code.
- Select personal skills with `$`, attach supported files and answer multiple-choice questions in the chat.
- Continue an interrupted task with another agent after reviewing the handover. Intentionally stopped tasks stay cancelled.

### Before installing

- Use VS Code 1.106 or later in a trusted local workspace. Only one window can own the same Orpheus storage directory at a time.
- Antigravity requires a separate installation. Claude runs under its native permissions without an Orpheus filesystem or network sandbox.
- Review shared text before sending it to another provider. Account quotas and billing apply to delegated work and reviews.
- Automatic fallback on a real quota limit remains unverified. Manual takeover is the default.

### Documentation

- Added a first-run guide and a two-agent review example. Corrected the installed Claude support status and documented provider limitations.

## 0.1.2 — Private preview — 2026-12-28

### Fixed

- Preserve partial answers and offer reviewed takeover after extension shutdown. An explicit Stop still cancels the turn.
- Clarify delegation instructions for requests that combine literal text with an explanation.

## 0.1.1 — Private preview — 2026-12-28

### Fixed

- Include PDF.js metadata, standard fonts and licenses so the installed extension can load without development dependencies.

## 0.1.0 — Private preview — 2026-12-28

### Added

- Type `$` to find personal engineering skills, review the instructions and include them in a chat turn with any available agent.
- Local chat with streaming, cancellation, persisted conversations and multiple independent agent aliases per account.
- Codex integration through the pinned app-server and ChatGPT sign-in.
- GitHub Copilot device-code authentication, model discovery and quota display, with the official CLI runtime bundled in the packaged extension.
- Native Claude CLI integration with scoped execution consent, available in trusted installed and development hosts. No Orpheus-level sandbox or quota discovery is claimed; model/reasoning-effort selection uses a small set of values documented by the installed CLI itself, not a live, account-verified catalog.
- Gemini (Antigravity) through the official ACP SDK and installed native runtime: one Google account, independent sessions, native model/quota discovery and restricted conversation-only chat. The verified profile is CLI 1.5.32 with Starter Quota on macOS; Windows/Ubuntu live acceptance remains open. Executable tools, production MCP/delegation, tuning, steering and compaction remain disabled.
- Permission-aware delegation, directed authorization grants and user-reviewed collaboration plans with explicit sequential execution controls.
- Persistent prompt queues and provider-supported context usage, compaction and steering.
- Experimental Codex MCP collaboration transport; the dynamic-tools path remains the default. Provider permission compatibility still gates all delegation.
- Per-agent Speed selection (Standard/Fast) for Codex agents, mapped to the app-server's `serviceTier`, offered only for models whose live catalog entry reports a tier matching the real observed id (`priority`) and name (`Fast`); defaults to Standard and is never persisted for non-Codex agents.
- File and image attachments in the chat composer (attach button, drag-and-drop, clipboard paste), with removable previews and full participation in prompt queuing, editing, reordering, retry and session recovery. Images use each provider's own native mechanism; text/source/log content is inlined directly for Codex and Claude (verified live; Codex's path-reference "mention" item was found not to be read by the model at all and was replaced) and delivered via Copilot's own native path-backed attachment. Confirmed by a live delivery probe against a real account for Codex, Copilot and Claude; Gemini (Antigravity) remains unsupported pending verification against its exact pinned CLI version. Unsupported types, oversized files and unsupported providers/models are always reported, never silently dropped.
- PDF document attachments: delivered natively where confirmed by a live probe (Copilot), and otherwise through local, text-layer-only extraction (no OCR, no external service) for providers that support text attachments but have no native PDF mechanism (Codex, Claude). Scanned (image-only), password-protected and corrupt PDFs, and extracted text over the size limit, are each reported with a distinct, specific reason rather than silently sent as empty content.
- Claude model and reasoning-effort selection in Management and the chat composer, using the installed CLI's own documented `--model`/`--effort` values (no live catalog exists to verify account access). Permission mode remains fixed for Claude — its CLI has no sandbox Orpheus can verify, so only one, fully-unrestricted execution ceiling is ever used, same as before.

### Fixed

- Native Antigravity account binding, refresh races and composer availability updates.
- Ambient credential filtering, including mixed-case Windows environment variables, and native Claude terminal environment isolation.
- Provider-neutral Add account wording in the gear menu.
- Development activation and reload after removing the rejected global ownership gate. Multi-window persistence, revocation and repository-write coordination remain unresolved.
- Release workflow: the ARM64 Linux release target now allows the unprivileged user namespaces Codex's native sandbox requires (a host-runner prerequisite, not a sandbox or security policy change). Removed an unused `@github/copilot-linuxmusl-<arch>` package that `npm ci` installed alongside the correct glibc variant on both Linux release targets, due to neither package declaring an npm `libc` field.
- PDF text extraction on Windows: pdf.js's own trailing-slash check for its standard-font-data path hardcodes a forward slash regardless of platform, which Windows's native backslash path separator failed, breaking every PDF attachment on Windows CI. The path is now built forward-slash-only on every platform. Also fixed an unrelated source-encoding defect found while investigating: a filename-sanitizing regex in attachment storage contained raw control bytes instead of escape-sequence text (same resulting behavior, just no longer binary-looking to git and tooling).

### Changed

- Consolidated documentation into the existing Spec Kit structure, preserving provider evidence and verification limits.
- Prepared preview Marketplace metadata and included user-facing documentation in package inputs. This does not resolve existing provider packaging restrictions or publish a release.
- Added a Node 24, three-platform (macOS/Windows/Ubuntu) CI workflow with coverage reporting, and a manual release workflow (bump-and-release / publish-existing-tag) that builds a native-runner VSIX per Codex target platform and publishes to the VS Code Marketplace via OIDC Trusted Publishing instead of a long-lived token.
- Raised the declared minimum Node version from `>=22.6.0` to `>=22.12.0`, the true floor set by `@microsoft/copilot-sdk`'s own `engines.node` range.
- Copilot's runtime connection now spawns the bundled `@github/copilot` CLI out-of-process (the SDK's officially supported `RuntimeConnection.forSpawnedStdio` transport) instead of requiring the Copilot SDK's OneAuth-encumbered in-process runtime, which stays permanently excluded from the packaged VSIX. No change to authentication, account isolation, session management, MCP, delegation or permission enforcement.
- Added a `validate-only` mode to the release workflow: builds and validates all six platform-specific VSIX packages and uploads them as workflow artifacts, without bumping the version, creating a commit or tag, creating a GitHub Release, or publishing to the Marketplace.
- Temporarily disabled Sign in with ChatGPT (SIWC) for new Codex accounts; Native Codex is now the only method offered, and the authentication-method picker is skipped. The SIWC implementation is unchanged and can be reactivated. Existing SIWC accounts are never silently migrated or dropped: every new connection, reconnection and token-refresh attempt fails closed with a specific reason, and the account is shown as requiring migration; reauthenticating it performs a fresh Native Codex sign-in and moves that same account to native in place (same id, label, agent assignments and conversation history). A migrated account's existing Codex provider threads cannot be resumed — Codex's own thread state lives under a different storage directory per authentication method — so affected agents start a fresh thread on their next message; Orpheus's own displayed history is unaffected. Multiple independent Native Codex accounts remain fully supported.
- Gemini (Antigravity) conversation-only chat now also accepts CLI 1.6.2, confirmed by a live probe against a real account (fresh session and a resume across a simulated restart) showing identical behavior to the previously verified 1.5.32: same restricted toolset, no extra capabilities, correct entitlement and history recall. Any other runtime version is still rejected with the existing verification error.
- Claude and Antigravity accounts are now checked once at extension activation instead of defaulting to an unchecked status until an agent is first used or Management's "Check authentication" is clicked. Previously a fresh extension host showed a "Native authentication has not been checked in this extension host" warning in the chat panel for any session containing an unused Claude or Antigravity agent, even while a different agent worked correctly. The check is the same non-interactive one already used by "Check authentication" (local version/auth-status calls, no live inference); a genuinely unavailable account still reports its real reason.
