# Changelog

Notable changes are recorded here using [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## Unreleased

### Added

- Local chat with streaming, cancellation, persisted conversations and multiple independent agent aliases per account.
- Codex integration through the pinned app-server and ChatGPT sign-in.
- GitHub Copilot device-code authentication, model discovery and quota display, with the official CLI runtime bundled in the packaged extension.
- Native Claude CLI integration with scoped execution consent, limited to the extension development host. No Orpheus-level sandbox or quota/model discovery is claimed.
- Gemini (Antigravity) through the official ACP SDK and installed native runtime: one Google account, independent sessions, native model/quota discovery and restricted conversation-only chat. The verified profile is CLI 1.5.32 with Starter Quota on macOS; Windows/Ubuntu live acceptance remains open. Executable tools, production MCP/delegation, tuning, steering and compaction remain disabled.
- Permission-aware delegation, directed authorization grants and user-reviewed collaboration plans with explicit sequential execution controls.
- Persistent prompt queues and provider-supported context usage, compaction and steering.
- Experimental Codex MCP collaboration transport; the dynamic-tools path remains the default. Provider permission compatibility still gates all delegation.
- Per-agent Speed selection (Standard/Fast) for Codex agents, mapped to the app-server's `serviceTier`, offered only for models whose live catalog entry reports a tier matching the real observed id (`priority`) and name (`Fast`); defaults to Standard and is never persisted for non-Codex agents.

### Fixed

- Native Antigravity account binding, refresh races and composer availability updates.
- Ambient credential filtering, including mixed-case Windows environment variables, and native Claude terminal environment isolation.
- Provider-neutral Add account wording in the gear menu.
- Development activation and reload after removing the rejected global ownership gate. Multi-window persistence, revocation and repository-write coordination remain unresolved.
- Release workflow: the ARM64 Linux release target now allows the unprivileged user namespaces Codex's native sandbox requires (a host-runner prerequisite, not a sandbox or security policy change). Removed an unused `@github/copilot-linuxmusl-<arch>` package that `npm ci` installed alongside the correct glibc variant on both Linux release targets, due to neither package declaring an npm `libc` field.

### Changed

- Consolidated documentation into the existing Spec Kit structure, preserving provider evidence and verification limits.
- Prepared preview Marketplace metadata and included user-facing documentation in package inputs. This does not resolve existing provider packaging restrictions or publish a release.
- Added a Node 24, three-platform (macOS/Windows/Ubuntu) CI workflow with coverage reporting, and a manual release workflow (bump-and-release / publish-existing-tag) that builds a native-runner VSIX per Codex target platform and publishes to the VS Code Marketplace via OIDC Trusted Publishing instead of a long-lived token.
- Raised the declared minimum Node version from `>=22.6.0` to `>=22.12.0`, the true floor set by `@microsoft/copilot-sdk`'s own `engines.node` range.
- Copilot's runtime connection now spawns the bundled `@github/copilot` CLI out-of-process (the SDK's officially supported `RuntimeConnection.forSpawnedStdio` transport) instead of requiring the Copilot SDK's OneAuth-encumbered in-process runtime, which stays permanently excluded from the packaged VSIX. No change to authentication, account isolation, session management, MCP, delegation or permission enforcement.
- Added a `validate-only` mode to the release workflow: builds and validates all six platform-specific VSIX packages and uploads them as workflow artifacts, without bumping the version, creating a commit or tag, creating a GitHub Release, or publishing to the Marketplace.
