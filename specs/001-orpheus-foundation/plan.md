# Implementation Plan: Orpheus Foundation

**Branch**: `001-orpheus-foundation` | **Date**: 2026-12-13 | **Spec**: [spec.md](./spec.md)

Written by hand in GitHub Spec Kit's plan-template shape, so it drops into Spec Kit's workflow later without rework if the CLI is adopted.

## Summary

Implement the Phase-1 MVP from `spec.md` (Stories 1 to 3: single Codex-bound agent chat, two agent aliases sharing one account, manual delegation between two Codex-bound agents with receiving-agent permission re-evaluation) as a modular monolith inside a VS Code extension. Each provider (Codex first) is an out-of-process adapter behind a capability-discovery contract; agent identity, account credentials, and session state are kept as independent modules per `docs/architecture.md`'s module structure; delegation permission re-evaluation is a dedicated, multi-layered, non-escalating policy evaluation, never inherited from the delegating agent.

**Real Codex transport mechanism (resolved: Option A.** `@openai/codex` (npm, pinned `0.177.4`) for platform-specific binary distribution only, with Orpheus's own JSON-RPC client (`src/providers/codex/{binaryResolver,jsonRpcClient,codexAdapter,codexAuth}.ts`) talking directly to `codex app-server` over its documented NDJSON protocol) not a global CLI install, not `@openai/codex-sdk` (verified materially thinner than raw app-server; see `docs/technical-feasibility.md`), not a custom binary downloader, not a from-scratch agentic loop against the raw Responses API. `initialize`/`account/read`/`account/rateLimits/read`/`model/list` shapes are live-verified against the real binary (read-only); `thread/start`/`turn/start`/`turn/interrupt`/`thread/resume`/`thread/compact/start`/approval-response remain documented-only, exercised against a fake fixture server.

## Technical Context

- **Language/Version**: TypeScript, targeting the VS Code Extension API's supported Node.js runtime.
- **Primary Dependencies**: VS Code Extension API; Node's `child_process` for provider process supervision (accepted (see `docs/architecture.md` §"Technical stack (decided)"); `@openai/codex` (pinned `0.177.4`, npm `dependencies`) solely for npm-managed platform-specific binary distribution) Orpheus's own code speaks the app-server's JSON-RPC protocol directly rather than using that package's own CLI entry point or the separate `@openai/codex-sdk` package. No provider binary is vendored by Orpheus itself: `@openai/codex`'s own `optionalDependencies` mechanism supplies the platform binary at `npm install` time (constitution's license-discipline constraint; Apache-2.0, one-way GPLv3-compatible).
- **Storage**: flat JSON/JSONL files under the extension's global storage URI for Phase 1 (accepted: `docs/architecture.md`).
- **Testing**: Node's built-in `node:test`/`node:assert` via `--experimental-strip-types` (available since Node 22.6 LTS): no added test-framework dependency. Directory shape per `docs/architecture.md` §"tests/ tree shape".
- **Target Platform**: VS Code desktop extension.
- **Project Type**: single extension (modular monolith, no separate backend: constitution Principle V).
- **Performance Goals**: not yet specified: no numeric targets exist in the discovery research; none invented here (constitution Principle IV).
- **Constraints**: GPLv3 license discipline (dependencies must be GPLv3-compatible; proprietary provider tools depended on only as the user's own separately-installed executables, never vendored: `docs/technical-feasibility.md`); Anthropic's prohibition on offering claude.ai login/rate limits without prior approval (`docs/security.md`); no mandatory backend (Principle V).
- **Scale/Scope**: single user, local machine, one VS Code window at a time for Phase 1: no multi-window or remote-session scope in this plan.

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

| Principle                            | Check                                                                                                                                                                                                                                                                                                                                                                 | Result                                    |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| I. Orchestration, Not Provision      | Every response in Stories 1 to 3 is attributed to a provider adapter's own output; Orpheus generates no completion itself                                                                                                                                                                                                                                             | **Pass**                                  |
| II. Provider Terms Are Load-Bearing  | Codex chosen first specifically because it's the only provider with a documented, open-source-sanctioned subscription path (SIWC); FR-008 is now resolved: Claude is deferred past this MVP rather than shipped under an unapproved pattern                                                                                                                           | **Pass** (FR-008 resolved, not left open) |
| III. Runtime-Enforced Permissions    | Delegation permission re-evaluation is a dedicated `permissions` module input, never the delegating agent's state; enforcement is via each provider's own approval mechanism, not a prompt                                                                                                                                                                            | **Pass**                                  |
| IV. No Invented Facts                | Provider-adapter contract uses capability discovery; Claude's lack of `readQuota` is a declared absence, not a placeholder; no performance/scale numbers invented above                                                                                                                                                                                               | **Pass**                                  |
| V. Local-First, No Mandatory Backend | Single extension, no server component in this plan                                                                                                                                                                                                                                                                                                                    | **Pass**                                  |
| VI. Minimal, Justified Abstraction   | `context` module deliberately NOT founded in this plan (no Story 1 to 3 need yet crosses its threshold on its own: founding happens the moment implementation work hits one of its trigger conditions, tracked as a Phase 1 implementation note, not a pre-built module); provider-adapter contract sized to exactly the three real providers, no speculative methods | **Pass**                                  |

No violations: the Complexity Tracking table below is empty.

## Project Structure

### Documentation (this feature)

```
specs/001-orpheus-foundation/
├── spec.md       # already written (discovery phase)
├── plan.md       # this file
└── tasks.md      # Phase 1 task breakdown (this continuation)
```

### Source code (real Codex transport now built; `ui/`, `permissions/`, `context/` still not created)

```
src/
├── extension.ts         # activation/deactivation lifecycle only: no composition-root wiring yet
├── providers/
│   ├── provider.contract.ts   # capability-discovery contract: provider-agnostic
│   └── codex/
│       ├── binaryResolver.ts  # resolves @openai/codex-<platform>'s native binary path
│       ├── jsonRpcClient.ts   # NDJSON JSON-RPC over stdio, request/response correlation
│       ├── codexAdapter.ts    # implements provider.contract.ts against the real binary
│       └── codexAuth.ts       # SIWC OAuth/PKCE sign-in + refresh (not yet exercised live)
│   # claude/, copilot/: Phase 2, out of scope here
├── accounts/
│   ├── accounts.ts / accounts.types.ts
│   ├── secretStore.types.ts       # mirrors vscode.SecretStorage's shape
│   └── codexCredentialStore.ts    # Codex OAuth tokens, secret-storage-backed, never in plain JSON
├── agents/
├── orchestration/        # handlePrompt + cancel only (US1 scope); delegate() is Phase 5
├── sessions/
└── storage/
    # permissions/, ui/, and context/ are intentionally absent this increment:
    # context/ in particular is reserved, founded only when a concrete trigger
    # (independent threads, optimization, handover, decision/checkpoint
    # preservation, same- or cross-provider delegation) is actually hit during
    # implementation, per docs/architecture.md. extension.ts does not yet wire
    # providers/codex into orchestration: that composition-root work happens
    # alongside ui/.
```

**Structure Decision**: single-project modular monolith inside the VS Code extension, matching the module table in `docs/architecture.md`. `src/providers/codex/` is now built (transport mechanism resolved); `src/permissions/` and `src/ui/` are still created in later increments once their blocking work (delegation; UI) is reached.

## Complexity Tracking

_No entries: no Constitution Check violations in this plan._

| Violation | Why Needed | Simpler Alternative Rejected Because |
| --------- | ---------- | ------------------------------------ |
| (         | )          | :                                    |

## Architectural Amendment: MCP-based delegation (2026-12-14)

Agent-initiated delegation's `delegate_to_agent` dynamic tool rides on Codex's
app-server `item/tool/call`/`ThreadStartParams.dynamicTools` mechanism, which
Codex's own documentation states "has experimental status and may change
without deprecation notice." An approved feasibility report followed by an
empirical spike (isolated `CODEX_HOME`, pinned `0.177.4` binary, no model
inference) confirmed Codex's stable, documented MCP surface is a viable
provider-independent replacement scoped to exactly two capabilities — agent
discovery and task delegation — and resolved the spike's one open question:
Codex's outbound `tools/call` request carries `params._meta.threadId`,
server-asserted, the same trust basis `DynamicToolCallParams.threadId`
already provides today.

**Decision**: implement this as `src/providers/mcp/` (a new module, not a
provider adapter — it is provider-independent groundwork, reusing
`orchestration`/`agents`/`sessions` exactly as the dynamic-tools path does),
behind `orpheus.mcpDelegationEnabled` (default `false`). `@modelcontextprotocol/sdk`
added as an exact-pinned dependency (`1.32.2`, MIT — see `THIRD_PARTY_LICENSES.md`),
low-level `Server` class only, no `zod`/HTTP-transport code reached from the
bundle. Full design, the two new empirical findings that shaped it (Codex
spawns a fresh OS process per MCP operation, not one per account/session; a
hard-killed app-server orphans a naively-implemented MCP child unless the
child itself exits on stdin EOF), and the full acceptance criteria are in
`docs/architecture.md`'s "Architectural amendment" section and `tasks.md`'s
T068. This amends the existing foundation spec/plan; it is not a new feature
requiring its own `specs/00N-*` directory, since its scope (replace one
delegation transport, preserve every T042/T059 guarantee) is squarely within
Story 3's existing delegation scope.

Dynamic tools remain the fully-functional default. The constitution's Principle
VI ("new abstractions, dependencies, or architectural layers require a
demonstrated need, not a hypothetical one") is satisfied by the dependency
being added only after exactly this: a documented instability in the existing
mechanism, a feasibility report, and an empirical spike resolving the one
concrete open risk — not speculatively ahead of any of that.

## Account quota monitoring increment (2026-12-14)

FR-012 extends the existing provider quota contract and Accounts tab. The Codex
adapter normalizes the pinned runtime's multi-bucket read and sparse
`account/rateLimits/updated` notifications. The existing per-account adapter
registry owns shared observations and coalesces refresh requests. Rendering reads
that state without RPCs; connect, Accounts-tab entry and explicit Refresh are the
read triggers. Notifications update the display without polling or inference.

Freshness follows failed reads, connection loss and reported reset boundaries;
there is no invented age threshold or inferred recovery. The current isolated
SIWC connection reports native account authentication unavailable and null rolling
windows. Keep numeric live-data acceptance open; do not borrow ambient credentials,
silently change authentication or guess a provider usage endpoint to fill the gap.

## Optional native Codex authentication (FR-013)

The accepted native-login proof permits an opt-in account method in the existing
adapter and management page. Legacy accounts retain SIWC. Native homes live in a
separate protected subtree; conversation working directories stay outside it.
Codex writes and refreshes credentials. Reauthentication uses a staging home,
compares native user/workspace identity, stops the old process and atomically
publishes the runtime-written credential file. Sandboxed profiles deny the native
subtree across both account methods. Full access requires a credential-exposure
confirmation, as approved by the maintainer. Shutdown never signs out; sign-out
and removal are explicit account actions. No new provider or dependency is needed.
