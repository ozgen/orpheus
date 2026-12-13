# Implementation Plan: Orpheus Foundation

**Branch**: `001-orpheus-foundation` | **Date**: 2026-12-13 | **Spec**: [spec.md](./spec.md)

Written by hand in GitHub Spec Kit's plan-template shape, so it drops into Spec Kit's workflow later without rework if the CLI is adopted.

## Summary

Implement the Phase-1 MVP from `spec.md` (Stories 1–3: single Codex-bound agent chat, two agent aliases sharing one account, manual delegation between two Codex-bound agents with receiving-agent permission re-evaluation) as a modular monolith inside a VS Code extension. Each provider (Codex first) is an out-of-process adapter behind a capability-discovery contract; agent identity, account credentials, and session state are kept as independent modules per `docs/architecture.md`'s module structure; delegation permission re-evaluation is a dedicated, multi-layered, non-escalating policy evaluation, never inherited from the delegating agent.

**Real Codex transport mechanism is an open, user-gated decision, not an implementation default.** Three documented options exist (see `docs/technical-feasibility.md` §"Codex integration mechanism"): (1) `@openai/codex-sdk` as an npm project dependency, (2) a separately-installed `codex` CLI wired as an optional/configurable integration, (3) direct Responses API via Sign-in-with-ChatGPT (SIWC), which would require Orpheus to own the entire agentic loop itself. None is chosen or implemented here. This increment builds only the provider-independent foundation (`storage`, `accounts`, `agents`, `sessions`, the provider-adapter contract) and tests it against an in-memory fake — real Codex transport code is deferred until the user picks one of the three options.

## Technical Context

- **Language/Version**: TypeScript, targeting the VS Code Extension API's supported Node.js runtime.
- **Primary Dependencies**: VS Code Extension API; Node's `child_process` for provider process supervision (accepted — see `docs/architecture.md` §"Technical stack (decided)"). No provider CLI/SDK is vendored — each is a user-installed, separately-licensed external dependency invoked at runtime (constitution's license-discipline constraint).
- **Storage**: flat JSON/JSONL files under the extension's global storage URI for Phase 1 (accepted — `docs/architecture.md`).
- **Testing**: Node's built-in `node:test`/`node:assert` via `--experimental-strip-types` (available since Node 22.6 LTS) — no added test-framework dependency. Directory shape per `docs/architecture.md` §"tests/ tree shape".
- **Target Platform**: VS Code desktop extension.
- **Project Type**: single extension (modular monolith, no separate backend — constitution Principle V).
- **Performance Goals**: not yet specified — no numeric targets exist in the discovery research; none invented here (constitution Principle IV).
- **Constraints**: GPLv3 license discipline (dependencies must be GPLv3-compatible; proprietary provider tools depended on only as the user's own separately-installed executables, never vendored — `docs/technical-feasibility.md`); Anthropic's prohibition on offering claude.ai login/rate limits without prior approval (`docs/security.md`); no mandatory backend (Principle V).
- **Scale/Scope**: single user, local machine, one VS Code window at a time for Phase 1 — no multi-window or remote-session scope in this plan.

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

| Principle                            | Check                                                                                                                                                                                                                                                                                                                                                               | Result                                    |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| I. Orchestration, Not Provision      | Every response in Stories 1–3 is attributed to a provider adapter's own output; Orpheus generates no completion itself                                                                                                                                                                                                                                              | **Pass**                                  |
| II. Provider Terms Are Load-Bearing  | Codex chosen first specifically because it's the only provider with a documented, open-source-sanctioned subscription path (SIWC); FR-008 is now resolved — Claude is deferred past this MVP rather than shipped under an unapproved pattern                                                                                                                        | **Pass** (FR-008 resolved, not left open) |
| III. Runtime-Enforced Permissions    | Delegation permission re-evaluation is a dedicated `permissions` module input, never the delegating agent's state; enforcement is via each provider's own approval mechanism, not a prompt                                                                                                                                                                          | **Pass**                                  |
| IV. No Invented Facts                | Provider-adapter contract uses capability discovery; Claude's lack of `readQuota` is a declared absence, not a placeholder; no performance/scale numbers invented above                                                                                                                                                                                             | **Pass**                                  |
| V. Local-First, No Mandatory Backend | Single extension, no server component in this plan                                                                                                                                                                                                                                                                                                                  | **Pass**                                  |
| VI. Minimal, Justified Abstraction   | `context` module deliberately NOT founded in this plan (no Story 1–3 need yet crosses its threshold on its own — founding happens the moment implementation work hits one of its trigger conditions, tracked as a Phase 1 implementation note, not a pre-built module); provider-adapter contract sized to exactly the three real providers, no speculative methods | **Pass**                                  |

No violations — the Complexity Tracking table below is empty.

## Project Structure

### Documentation (this feature)

```
specs/001-orpheus-foundation/
├── spec.md       # already written (discovery phase)
├── plan.md       # this file
└── tasks.md      # Phase 1 task breakdown (this continuation)
```

### Source code (this increment creates only the provider-independent subset — real provider transport, `ui/`, `permissions/`, `context/` are not created yet)

```
src/
├── extension.ts         # activation/deactivation lifecycle only
├── providers/
│   └── provider.contract.ts   # capability-discovery contract — provider-agnostic
│   # codex/ real adapter deferred — mechanism not yet chosen (see Summary above)
│   # claude/, copilot/ — Phase 2, out of scope here
├── accounts/
├── agents/
├── orchestration/        # handlePrompt + cancel only (US1 scope); delegate() is Phase 5
├── sessions/
└── storage/
    # permissions/, ui/, and context/ are intentionally absent this increment —
    # context/ in particular is reserved, founded only when a concrete trigger
    # (independent threads, optimization, handover, decision/checkpoint
    # preservation, same- or cross-provider delegation) is actually hit during
    # implementation, per docs/architecture.md.
```

**Structure Decision**: single-project modular monolith inside the VS Code extension, matching the module table in `docs/architecture.md`. This increment scaffolds only the provider-independent subset; `src/providers/codex/`, `src/permissions/`, and `src/ui/` are created in later increments once their blocking decisions (transport mechanism; delegation work; UI work) are reached.

## Complexity Tracking

_No entries — no Constitution Check violations in this plan._

| Violation | Why Needed | Simpler Alternative Rejected Because |
| --------- | ---------- | ------------------------------------ |
| —         | —          | —                                    |
