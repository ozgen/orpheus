# Antigravity v1 integration scope

Status: authorized and implemented, 2026-12-17. Evidence:
[PoC report](antigravity-acp-poc.md) and [portability](antigravity-portability.md).

## Included

- Internal ID `antigravity`; user-facing label **Gemini (Antigravity)** in Add
  account, Management and chat. No Gemini API adapter.
- One native Google account with multiple independent agents/ACP sessions.
  Account metadata persists; native credentials remain runtime-owned. Account
  removal retains native Google authentication. Native login requires confirmation.
- Native executable discovery and application-scoped configurable path. Use
  native OS authentication and credential storage on macOS, Windows and Ubuntu.
- Official ACP TypeScript SDK 2.15.0 with existing `ProviderAdapter`,
  `AdapterRegistry`, account/agent/session stores and orchestration. Streaming,
  native cancellation, history recovery and reported context usage are enabled.
- Native authentication status, plain `models`, supported `usage --json` and
  structured quota UI. Model availability does not imply verified tuning.

## Execution boundary

Enable only conversation execution under the tested native custom-agent profile
and Orpheus-owned execution settings. Remove default executable components;
reject file/terminal/web/MCP/delegation tools. Deny every unexpected native
permission request. Keep broader modes, network tools, per-session model/effort
setters, steering and compaction disabled. Existing global executable
customizations block this profile; do not rewrite them.

Revalidate native Google OAuth identity, exact execution policy, original runtime
version and positive quota before prompts/retries. ACP must report the verified
Starter (`free-tier`) entitlement. Pin AI credit overages off in the owned native
settings, select no API provider and exclude ambient API credentials/ADC/project
and endpoint switches. Unknown versions/tiers, unavailable or exhausted quota,
changed authentication and unexpected tools block execution. Do not retry with
paid credits or API credentials. Binding/executable changes invalidate old thread
references and authorization; pending connections cannot survive an account stop.

The settings directory isolates execution configuration, not credentials. It
retains normal HOME and native OS credential storage. No Keychain client, copied
credential, extra OS user or multi-account isolation mechanism is introduced.

## Deliberately unavailable

Production MCP collaboration and delegated execution remain disabled. The
explicitly approved read-only PoC proved existing host/bridge compatibility and
identity/one-time authorization; broader permission ceilings are unverified.
Future support must reuse that cross-platform transport and existing admission
and approval boundaries. Do not introduce a separate transport or approval path.

Only CLI 1.5.32 and Starter entitlement were live-verified on macOS. Broader
permissions, OS sandbox enforcement, other runtime versions/plans, actual quota
exhaustion and Windows/Ubuntu authenticated operation require further tests.
Cross-platform path/environment and official-SDK subprocess regressions are
included; they do not substitute for native OS live verification.
