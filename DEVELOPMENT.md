# Development status

Current working tree restores the committed F5 activation and provider lifecycle paths. Credential filtering and the Add account label remain. No global ownership gate is active; old ownership records are ignored without deletion.

## Implementation

Codex uses SIWC and the pinned app-server. Copilot works from source; runtime distribution remains restricted. Claude uses the installed native CLI in the development host. Gemini (Antigravity) uses the official ACP SDK, one native Google account and multiple independent conversation-only agents. Native executable tools, production Gemini MCP/delegation, tuning, steering and compaction remain disabled.

## Known limitations

Multi-window persistence is not safe: startup recovery, session writes, queue claims, global configuration and authorization updates can race. Revocation and repository-writer protection are local. Shared provider runtime state is not coordinated across hosts. Conversation-level correction and socket-mutex work remain proposals/spikes, not approved implementation.

## Verification

Restoration: 537 offline tests passed, three existing tests skipped. Compile, typecheck, lint and changed-file formatting passed. Installed macOS VS Code 1.150.0 passed three sequential development-host cycles and three actual reloads using a disposable profile. Chat, Management and prior fixture conversations survived. No provider authentication or inference was used. This is not Windows/Ubuntu or authenticated-provider acceptance.

Correctness fixes (2026-12-20): generated agent instructions (`context.ts`'s `buildAgentIntroduction`/`buildTeammatesRoster`) now name the actual active delegation mechanism per provider/connection — Codex's `delegate_to_agent` dynamic tool, `delegate_task` via MCP (Claude, Copilot, or Codex with MCP actually ready), or no delegation tool when neither is active — instead of unconditionally naming `delegate_to_agent`. Codex's own choice is driven by `CodexAdapterRegistry.mcpReadyFor(accountId)` (the same live per-account signal the Management panel's mechanism display already used), not the raw `orpheus.mcpDelegationEnabled` setting, so a reconnect-required or MCP-startup-failure case correctly falls back to naming `delegate_to_agent`, matching what the adapter actually exposes. Removed Copilot's separate hardcoded delegation-tool line (`copilotAdapter.ts`), now redundant with the corrected instructions and the MCP tools' own self-describing registration. The collaboration-plan `propose_plan` tool description and `PlanTask`'s doc comment (`orpheusMcpTools.ts`, `sessions.types.ts`) still claimed every task "is still delegated individually afterward with delegate_task" and that "no execution path reads dependsOn or the assignee" — both predate `Orchestration.startPlanExecution` (automatic, dependency-ordered, user-started sequential execution) and are corrected; the runtime `note` strings already matched reality and were left unchanged. The Accounts panel's Claude/Antigravity status subtitle (`management.js`) no longer shows a static "Account configured" regardless of real state; it now reports Connected/Disconnected/Unauthenticated/Unsupported/Temporarily unavailable from each account's actual runtime/authentication/`claudeAvailable` state. 549 offline tests passed (10 new), 3 existing skipped; compile, typecheck, lint and format passed for all changed files (one pre-existing, unrelated formatting issue in `chatViewProvider.test.ts` predates this change and was left alone).

Preview metadata and an Unreleased changelog are prepared. Public documentation is included in VSIX inputs; provider distribution and platform acceptance restrictions remain. The declared Node minimum is now `>=22.12.0` (the true floor set by `@microsoft/copilot-sdk`'s own `engines.node`); CI targets Node 24.

`.github/workflows/ci.yml` (Node 24, matrix across ubuntu-latest/macos-latest/windows-latest, with Codecov coverage upload) and `.github/workflows/release.yml` (manual bump-and-release/publish-existing-tag release, native-runner builds for all 6 Codex target platforms, VS Code Marketplace OIDC Trusted Publishing, per-target publish retry) now exist but have not executed on GitHub. Running them for real needs a push, plus one-time setup this cannot do locally: Marketplace OIDC Trusted Publishing configured for `ozgen/orpheus` under publisher `orpheus-project`, a GitHub `production` environment, and a `CODECOV_TOKEN` repository secret.

## Next steps

Continue single-development-host F5 acceptance and the open verification tasks. Do not start coordination implementation, additional research or P1 without approval. Preserve existing authentication and billing safeguards.

Requirements: [spec](specs/001-orpheus-foundation/spec.md). Accepted approach: [plan](specs/001-orpheus-foundation/plan.md). Work and acceptance: [tasks](specs/001-orpheus-foundation/tasks.md). Evidence and decision history: [research](specs/001-orpheus-foundation/research.md).
