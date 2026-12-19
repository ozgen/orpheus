# Implementation Roadmap

Historical discovery roadmap. Provider and feature status below predates the current
four-provider milestone. Use [DEVELOPMENT](../DEVELOPMENT.md) for implemented scope
and the [public preview stabilization plan](public-preview-stabilization-plan.md)
for proposed next work. This page will be reconciled after plan review.

Prioritized, derived from `docs/technical-feasibility.md` and `specs/001-orpheus-foundation/spec.md`. Nothing here is scheduled against dates: priority order only. No implementation begins until the user reviews this discovery phase.

## Phase 0: Proof of Concept (see `docs/poc-plan.md`)

Validate the riskiest architectural bet (process supervision + agent/account separation) before investing in any UI or persistence design.

## Phase 1: MVP, Codex-only (mandatory, matches `specs/001-orpheus-foundation/spec.md` Stories 1 to 3, resolved FR-008)

1. Codex provider adapter: app-server process supervision, auth via sanctioned flow (ChatGPT sign-in or SIWC for Orpheus's own open-source/local posture), programmatic prompt submission, streaming, **required** cancellation (`turn/interrupt`), session resume: all via the capability-discovery adapter contract in `docs/architecture.md`.
2. Orpheus's own chat surface: VS Code webview-based (accepted technical-stack decision, see `docs/architecture.md`).
3. Session model: flat JSON/JSONL persistence (accepted technical-stack decision) satisfying the brief's full per-session state list.
4. Agent configuration: alias, bound account, instructions, model/reasoning where supported.
5. Multiple agent aliases sharing one account (Story 2).
6. Manual delegation **between two same-provider agents** (Story 3, rescoped: Claude is deferred, see below) with task-relevant (not verbatim) context sharing, and the multi-layered, non-escalating permission re-evaluation requirement (FR-007).
7. Clear, non-silent error handling when a provider process is unavailable (FR-009).

Claude is explicitly **not** in this MVP (resolved FR-008): offering claude.ai login/rate limits without Anthropic's prior approval remains prohibited, and the API-key-only path is deferred to Phase 2 rather than rushed into MVP.

## Phase 2: Later improvements (explicitly not MVP)

- Claude provider adapter, API-key-only (per resolved FR-008), unlocking a cross-provider delegation story that reuses the same `permissions`/`context` machinery built for Phase 1's same-provider delegation.
- Copilot provider adapter via its SDK — **recommended next provider after Codex** (2026-12-16 evaluation, `docs/provider-capabilities.md` §4a): no ToS blocker found for individual-subscriber use, entitlement-based billing, MIT-licensed SDK, native steering/queueing matching Orpheus's existing provider contract.
- Automatic/adaptive delegation and routing (vs. manual delegation only in MVP).
- Extend multiple-account support to later providers (Copilot SDK's `account.list`/`setActive`; Claude via per-process isolation). Optional isolated native Codex accounts are now part of the approved foundation increment (FR-013); live acceptance remains open.
- Equal-agent collaboration, parallel execution, dynamic primary-agent handover workflows from the product brief's orchestration list.
- Centralized engineering-policy support beyond respecting existing AGENTS.md/CLAUDE.md/Copilot-instructions files (the brief's "centralized... at global, workspace, session and agent levels").
- Context usage indicators in the UI, where a provider exposes context usage. Account quota monitoring is a separate foundation feature (FR-012).
- Orpheus-owned sessions registered into VS Code's native chat UI via the Chat Session Item Controller API (stability of that API needs reconfirmation first).
- Contributing tools/skills/agents/MCP servers/models into Copilot's existing surfaces (distinct from, and additional to, driving Copilot via its SDK).

## Explicitly out of scope (not a future phase, a standing boundary)

- Monetization.
- A mandatory backend/server component.
- Acting as an AI model provider.
- Any integration pattern a provider's documented terms prohibit (notably: offering claude.ai login/rate limits without Anthropic's prior approval).

## Decisions resolved

UI framework (VS Code webview), persistence technology (flat JSON/JSONL), process supervision (Node `child_process`), testing (Node's built-in `node:test`), FR-008 (Claude deferred past MVP), and the **real Codex integration mechanism** (Option A: `@openai/codex` npm package for binary distribution + Orpheus's own JSON-RPC client talking directly to `codex app-server`) are all decided; see `docs/architecture.md` §"Technical stack (decided)", `specs/001-orpheus-foundation/spec.md`'s resolved FR-008/FR-002, and `docs/technical-feasibility.md` §"Codex integration mechanism."

## Decisions still open

- Whether Orpheus can register as a fourth VS Code Agent Host harness.
- Whether to trim `@openai/codex-darwin-arm64`'s bundled voice/ripgrep/code-mode-host assets from the packaged `.vsix` (currently ~139 MB) or move to per-platform `vsce package --target` builds: flagged, not yet decided.
- When to run the real-provider test tier (live SIWC sign-in, `thread/start`/`turn/start` against a real account): requires the user's own interactive involvement; not yet scheduled.
