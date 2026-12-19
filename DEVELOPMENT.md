# Development status

Current working tree restores the committed F5 activation and provider lifecycle paths. Credential filtering and the Add account label remain. No global ownership gate is active; old ownership records are ignored without deletion.

## Implementation

Codex uses SIWC and the pinned app-server. Copilot works from source; runtime distribution remains restricted. Claude uses the installed native CLI in the development host. Gemini (Antigravity) uses the official ACP SDK, one native Google account and multiple independent conversation-only agents. Native executable tools, production Gemini MCP/delegation, tuning, steering and compaction remain disabled.

## Known limitations

Multi-window persistence is not safe: startup recovery, session writes, queue claims, global configuration and authorization updates can race. Revocation and repository-writer protection are local. Shared provider runtime state is not coordinated across hosts. Conversation-level correction and socket-mutex work remain proposals/spikes, not approved implementation.

## Verification

Restoration: 537 offline tests passed, three existing tests skipped. Compile, typecheck, lint and changed-file formatting passed. Installed macOS VS Code 1.150.0 passed three sequential development-host cycles and three actual reloads using a disposable profile. Chat, Management and prior fixture conversations survived. No provider authentication or inference was used. This is not Windows/Ubuntu or authenticated-provider acceptance.

Preview metadata and an Unreleased changelog are prepared. Public documentation is included in VSIX inputs; provider distribution and platform acceptance restrictions remain. The declared Node minimum still needs reconciliation with locked dependency requirements.

## Next steps

Continue single-development-host F5 acceptance and the open verification tasks. Do not start coordination implementation, additional research or P1 without approval. Preserve existing authentication and billing safeguards.

Requirements: [spec](specs/001-orpheus-foundation/spec.md). Accepted approach: [plan](specs/001-orpheus-foundation/plan.md). Work and acceptance: [tasks](specs/001-orpheus-foundation/tasks.md). Evidence and decision history: [research](specs/001-orpheus-foundation/research.md).
