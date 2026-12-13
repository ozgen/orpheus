# Architecture (principles, module structure, and open decisions)

This phase documents architectural **principles**, a concrete **module structure** for the modular monolith, and the **decided technical stack** (§"Technical stack (decided) and remaining open decisions" below) for Phase 1.

## The one fact that shapes everything else

No provider's official VS Code extension exposes an API another extension can call into (`docs/technical-feasibility.md` §"Key architectural implication"). Orpheus cannot be a thin client joining Codex's, Claude's, or Copilot's own chat UI. It must:

1. Present its **own** chat surface (built on VS Code's extension/contribution APIs — a webview-based chat view, decided per §"Technical stack (decided)" below).
2. Supervise each provider as an **out-of-process** resource: Codex via the app-server (JSON-RPC 2.0 over stdio/WebSocket), Claude via the CLI/Agent SDK (subprocess wrapping `claude`), Copilot via its SDK/CLI (subprocess or in-process library wrapping `copilot`).
3. Optionally **contribute into** the providers' existing surfaces where that's supported (Copilot: tools/skills/agents/MCP/models; VS Code's native chat UI: Orpheus's own sessions via the Chat Session Item Controller API) — contribution, not replacement.

## Separation of concerns (provider / account / agent / session / task)

These five concepts must stay independent, per the brief, and the research confirms each provider's own model supports the separation differently:

- **Provider**: Codex, Claude Code, Copilot (extensible — new providers added without redesigning the core, per the brief). Each provider integration is an adapter translating Orpheus's internal process-supervision/delegation model into that provider's documented protocol (app-server RPCs / CLI flags+NDJSON / SDK calls).
- **Account**: one authenticated credential per provider. Isolation mechanism differs by provider and must be respected, not re-invented:
  - Codex: one app-server/CLI process per `ACCESS_TOKEN` / `~/.codex/auth.json`.
  - Claude: one `CLAUDE_CONFIG_DIR` per account.
  - Copilot: the SDK's native `account.list`/`setActive` (the only in-protocol multi-account primitive found across all three).
- **Agent**: a user-configured logical identity (alias, responsibilities, custom instructions, model/reasoning, permission policy) bound to one account. No provider has a native "multiple agent identities sharing one account" primitive (Claude's subagents and Copilot's `.agent.md` are roles _within_ a session/CLI invocation, not top-level identities) — **this is Orpheus's own concept to implement**, as a layer that scopes system prompt, instructions, and conversation context per alias while routing the underlying API/CLI calls through the one bound account's credentials.
- **Session**: an Orpheus-level persistent unit (per the brief's full list: conversation history, primary/participating agents, provider thread references, workflow config, permissions, task state, delegations, decisions, review findings, checkpoints, usage). Each provider has its _own_ notion of a thread/session (Codex threads, Claude Code's JSONL transcripts, Copilot SDK sessions) — an Orpheus session holds **references** to these provider-native sessions, it does not replace them. This is why "maintain provider thread references" is explicit in the brief: it's the join key between Orpheus's session model and each provider's own persistence.
- **Task**: a unit of work within a session, potentially delegated across agents — net-new Orpheus concept, no provider precedent.

## Context management

Per-provider native mechanisms exist and should be reused rather than re-implemented, per the brief's "reuse native provider compaction mechanisms wherever supported":

- Codex: `/compact`, `model_auto_compact_token_limit`, app-server `thread/compact/start`.
- Claude Code/Agent SDK: `/compact`, auto-compact (`auto` threshold, Anthropic-tuned).
- Copilot SDK: `session.rpc.history.compact()` / `clearContext()`.

Orpheus's own responsibility, layered above these: **shared session knowledge** (decisions, specs, engineering policies, task state) that must survive any individual provider's compaction and must be **transferable in summarized/task-relevant form only** when delegating across providers — per the brief, internal model context cannot be assumed to transfer verbatim between providers, and that assumption is now confirmed: each provider's compaction and session format is proprietary to it.

## Permissions and delegation

See `docs/security.md` for the full reasoning. Architecturally: each provider adapter must expose (a) a way to set that provider's permission mode/policy per the user's configuration, and (b) a way to observe approval events where the provider supports it (Codex app-server: three approval RPCs; Claude: `canUseTool`/hooks with documented auto-approval blind spot; Copilot: SDK `onPermissionRequest`, not available from the editor's own Copilot session). Orpheus's cross-agent delegation layer sits above all three adapters and re-evaluates permissions per receiving agent — it is not satisfied by any single provider's native permission system.

## Adaptive routing inputs that are actually available

Per the brief's "do not invent usage information when providers do not expose it" — the routing layer can lean on:

- Codex: `account/rateLimits/read` (documented; SIWC-scoping unverified — see `docs/provider-capabilities.md` §2).
- Copilot: SDK `account.getQuota`, REST billing endpoints.
- Claude: **no programmatic quota read exists** — routing around Claude's limits must rely on reactive error signals (`system/api_retry` with `error: "rate_limit"`), not a proactive quota check. The architecture must treat "Claude quota unknown until it fails" as a first-class case, not an edge case.

## Module structure

Modular monolith, one module per concrete, documented concern. No module is a generic `utils`/`helpers`/`common` dumping ground, and none introduces an interface/factory/repository/service layer without a concrete requirement traceable to `specs/001-orpheus-foundation/spec.md`.

| Module                                    | Single responsibility                                                                                                                                                                                                                                                                       | Must not contain                                                                                                                                   | Allowed dependencies                                                                                    |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `extension.ts` (entry file, not a module) | VS Code activation/deactivation lifecycle: register commands/views, construct the composition root, wire disposables                                                                                                                                                                        | Business logic, provider protocol code, permission logic                                                                                           | → all modules (wiring only)                                                                             |
| `providers`                               | One adapter per provider (`providers/codex`, `providers/claude`, `providers/copilot`) implementing the shared adapter contract below; owns process/subprocess/SDK-client lifecycle and protocol translation                                                                                 | Cross-provider policy, agent/session concepts, UI, orchestration decisions (who talks to whom)                                                     | → `accounts` (read credential/config handle only)                                                       |
| `accounts`                                | Model one authenticated credential per provider; drive each provider's own sanctioned auth flow; store/retrieve the opaque handle (`CLAUDE_CONFIG_DIR` path, Codex `ACCESS_TOKEN`/`auth.json` ref, Copilot account id)                                                                      | Agent config, session state, UI, provider protocol detail beyond handing out a handle                                                              | → `storage`                                                                                             |
| `agents`                                  | CRUD for agent config: alias, bound account id, provider id, instructions, model/reasoning, permission policy                                                                                                                                                                               | Running/streaming logic, provider protocol, session history                                                                                        | → `accounts`, `storage`                                                                                 |
| `orchestration`                           | The composition/decision core: owns a running session's turn-taking; routes a prompt from UI → correct agent → correct provider adapter instance; owns the manual-delegation workflow (invoking `permissions` for the re-evaluation, and `context` once founded, for task-relevant handoff) | Provider protocol details, persistence format, UI rendering, permission _policy rules_ themselves (it calls `permissions`, never defines the rule) | → `providers`, `agents`, `sessions`, `permissions`, `context` (once founded)                            |
| `sessions`                                | Owns the Session entity: history, participating agents, provider thread references, task state, delegation records, checkpoints; persists that shape                                                                                                                                        | Provider protocol, UI, permission logic, agent config CRUD                                                                                         | → `storage`                                                                                             |
| `permissions`                             | Defines and evaluates the delegation permission re-evaluation policy (see below) and the per-adapter permission-mode mapping                                                                                                                                                                | Provider wire protocol, session storage, UI prompts (returns a decision/request object; `ui` renders it)                                           | → `agents`, `providers` (to apply an already-made decision via the adapter's native approval mechanism) |
| `storage`                                 | Thin persistence boundary: read/write the exact shape `accounts`/`agents`/`sessions` hand it                                                                                                                                                                                                | Entity-shape knowledge beyond serialize/deserialize, business rules, provider knowledge                                                            | leaf — no outgoing dependencies                                                                         |
| `ui`                                      | VS Code chat view/webview rendering, command registration, translating `@alias` input into `orchestration` calls, rendering streamed output and permission prompts                                                                                                                          | Business logic, persistence, provider protocol, permission _decisions_                                                                             | → `orchestration` only                                                                                  |

**"Task" stays folded into `sessions`'s state** for Phase 1 (per the spec's Key Entities list: task state, delegations, as session fields) rather than becoming its own module — promote it only if task lifecycle (status transitions, retries, independent persistence queries) grows real complexity beyond "a field on session state."

### `context` — reserved, not founded, for Phase 1

`context`'s eventual responsibility surface, stated now so it isn't forgotten and isn't founded early:

- Task-relevant context sharing for delegation — **same-provider and cross-provider alike**, not cross-provider-only.
- Context optimization.
- Agent handover.
- Preservation of important decisions and checkpoints.
- Supporting multiple logical agents on the same provider/account that must maintain **independent** conversation threads without leaking context between them.

It is founded the moment _any one_ of these has a concrete implementation need — that could surface as early as the two-aliases-one-account story (independent threads) or as late as cross-provider delegation; no story number is pre-assigned as "the" trigger. Standing it up now, before any concrete need exists, would itself be the "empty module for a hypothetical feature" the constitution's Principle VI forbids. Until founded, provider-native compaction is invoked directly from `orchestration` via the adapter's own capability (see below) — a one-line call, not a module.

### The one justified shared abstraction: provider-adapter contract via capability discovery

Every adapter (`providers/codex`, `providers/claude`, `providers/copilot`) implements a small set of core operations and _declares_ which optional capabilities it supports — no adapter is required to implement an operation its provider doesn't document, and no adapter may return a fabricated or misleading result for a capability it lacks (constitution Principle IV, "No Invented Facts").

**Core, required by every adapter:**

- `connect(accountHandle)` — Codex: app-server process per `ACCESS_TOKEN`/`auth.json`; Claude: subprocess per `CLAUDE_CONFIG_DIR`; Copilot: SDK client/session create.
- `submitPrompt(threadRef?, prompt)` and `streamResponse()` — the baseline every provider documents.

**Capability-discovered, declared per adapter, never assumed:**

| Capability                 | Codex                                                                                                         | Claude                                                                                           | Copilot                                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| `cancel`                   | **Required for Phase 1** — `turn/interrupt` is documented                                                     | reports supported — SIGINT / SDK `interrupt()`                                                   | reports supported — SDK `abort`                                                                         |
| `resumeSession`            | supported — `codex resume <id>`                                                                               | supported — `-r`/`--resume`                                                                      | supported — SDK `resumeSession`                                                                         |
| `requestCompaction`        | supported — `/compact`, `thread/compact/start`                                                                | supported — `/compact`                                                                           | supported — `history.compact()`                                                                         |
| `readQuota`                | supported — `account/rateLimits/read` (SIWC-scoping still unverified, see `docs/provider-capabilities.md` §2) | **reports unsupported** — no plan-quota API exists; adapter must say so, never fabricate a value | supported — `account.getQuota`                                                                          |
| `resolvePermissionRequest` | supported — three approval RPCs                                                                               | supported — `canUseTool`/hooks (documented auto-approval blind spot)                             | supported via SDK only — `onPermissionRequest`; **not available from the editor's own Copilot session** |
| model/reasoning discovery  | supported — `model/list`                                                                                      | supported — `/model`, `/effort`                                                                  | supported — model picker/list, enumerate at runtime (official docs' model list is stale)                |

`cancel` is called out specifically because it was previously at risk of being treated as a universal baseline operation: it is not. A provider without reliable, documented cancellation must report that honestly through this same capability-discovery shape rather than being presented as supporting it. The Codex adapter is the one exception that MUST both declare and implement `cancel` for Phase 1, since Story 1's acceptance scenario (`specs/001-orpheus-foundation/spec.md`) depends on it.

Callers (`orchestration`) check a capability before calling it (`if (adapter.capabilities.readQuota) ...`) rather than calling every method unconditionally — this is the mechanism, not just a convention, that prevents a fabricated/placeholder result from ever reaching a user.

### Delegation permission re-evaluation — multi-layered, never escalating

`permissions`, invoked by `orchestration`, evaluates a delegated action against **all** applicable layers, not the receiving agent's policy alone:

1. Global (Orpheus-wide policy, e.g. from an engineering-policy file).
2. Workspace (per-repository trust/policy).
3. Account (what the bound account/credential is permitted to do).
4. Session (session-level permission configuration).
5. Provider (what the provider's own permission mode for that session allows).
6. Task (any restriction scoped to the specific task being delegated).
7. The **receiving** agent's own configured permission policy — never the delegating agent's run-state.

The effective decision is the most restrictive outcome across all seven layers. **Delegation can only narrow permissions, never escalate them** — a delegated action is never granted a permission the receiving agent, session, account, workspace, or global policy would not independently allow. This is what makes "an agent must never approve its own request or grant permissions to another agent" (constitution Principle III) structurally true rather than a convention: the delegating agent's state is never one of the seven inputs, and no single layer being permissive can override another layer being restrictive.

### Request traces through the module structure

**(a) Single-agent chat turn (Story 1).** `ui` → `orchestration.handlePrompt(sessionId, text)` → `orchestration` resolves the agent via `agents.resolve(alias)` and the session's provider thread ref via `sessions.get(sessionId)` → `orchestration` calls `providers.codex.submitPrompt(threadRef, text)` and consumes `streamResponse()` → deltas forwarded to `ui` → on completion `orchestration` calls `sessions.appendHistory(...)`, persisted via `storage`. Cancellation: `ui` → `orchestration.cancel(sessionId)` → `providers.codex.cancel(threadRef)` (capability-checked first). `ui` never touches `providers`/`sessions` directly; `providers` never knows about `sessions`/`ui`.

**(b) Two aliases, one account (Story 2).** Same per-alias flow as (a); `agents.resolve("cox")` and `agents.resolve("cal")` both bind to the same `accounts` entry. `orchestration` opens two distinct provider threads on one adapter instance (Codex app-server supports multiple concurrent threads), both recorded as participating agents/thread references on the one `sessions` entity. If independent-thread context leakage becomes a concrete problem here, this is the story that founds `context`, not a later one by default.

**(c) Manual delegation with receiving-agent permission re-evaluation (Story 3 — rescoped to two Codex-bound agents, same account).** `ui` (`@cox ... ask @coxreviewer to review it`) → `orchestration.delegate(sessionId, fromAgent, toAgent, taskDescription)` → `orchestration` calls `context.buildTaskRelevantSummary(...)` (once founded) for a task-relevant, non-verbatim handoff → `orchestration` calls `permissions.evaluateDelegatedAction(toAgent, action, {global, workspace, account, session, provider, task})` → on "ask," `orchestration` routes through `ui` for the user's decision, then back through `permissions.recordDecision(...)` and `providers.codex.resolvePermissionRequest(...)` if a live approval is pending → on approval, `orchestration` calls `providers.codex.submitPrompt(...)` on `coxreviewer`'s thread (second thread, same adapter instance as `cox`'s), streams through `ui`, records the delegation and outcome via `sessions`. No module does another's job: `permissions` never touches provider protocol except via `orchestration` handing a decision to `providers`; `agents` never evaluates a decision, only stores policy; `providers` never decides whether to approve, only executes/reports. (Cross-provider delegation, e.g. to a Claude-bound agent, is the Phase 2 extension of this same trace once a second provider adapter exists.)

## `tests/` tree shape

Testing framework: Node's built-in `node:test`/`node:assert` via `--experimental-strip-types` (Node 22.6 LTS+) — no added dependency.

```
tests/
  unit/
    agents/ accounts/ permissions/ sessions/ orchestration/   # context/ added once founded
  integration/
    providers-codex/ providers-claude/ providers-copilot/ storage/
  e2e/
    story-1-single-agent-chat/ story-2-two-aliases-one-account/ story-3-manual-delegation/
  fixtures/
    codex/ claude/ copilot/ sessions/
```

Unit tests fake the adapter contract (each adapter is a natural testing seam, per the design-for-testability note below). Integration tests exercise one adapter against recorded fixtures, never live accounts. E2E tests map 1:1 to the spec's user stories. Fixtures are captured from documented protocol shapes (`docs/provider-capabilities.md`), never guessed — consistent with Principle IV.

## Technical stack (decided) and remaining open decisions

Accepted by the user — no longer proposals:

- **UI framework**: a VS Code webview-based chat view, since no provider extension exposes an API to piggyback on (confirmed in `docs/technical-feasibility.md`) and this is the only documented way to present a custom chat surface inside VS Code.
- **Persistence technology**: flat JSON/JSONL files under the extension's own global storage URI for Phase 1, matching the pattern every researched provider already uses for its own session storage; an embedded database remains a later option once query patterns (search, archive, cross-session lookup) are concrete.
- **Process supervision**: Node's `child_process` for the Codex app-server (and, in Phase 2, Claude/Copilot CLI subprocesses), since that's how every provider's own CLI/SDK is actually invoked per `docs/provider-capabilities.md`.

Still genuinely unresolved:

- **Whether Orpheus can register as a fourth harness with VS Code's Agent Host**, versus only ever being a consumer of the Copilot/Claude/Codex harnesses already wired into it — docs did not specify a public third-party-harness-registration mechanism.
- **The GitHub Generative AI Services Terms / Marketplace Terms of Use text** needed before a Copilot adapter ships (`docs/security.md`) — planning continues per the user's decision, but this gates Phase 2 Copilot work specifically, not Phase 1.

## Codex integration mechanism — Option A implemented

Codex's own VS Code extension is not open source and exposes no documented extension-to-extension API — confirmed and sharpened, not reversed, when later re-checked specifically for the user's already-installed, already-authenticated extension (no exported `activate()` API, no `vscode://` URI handler, no documented way to detect/reuse its app-server process or session). Full option comparison in `docs/technical-feasibility.md` §"Codex integration mechanism" (five options, A–E). **Option A was selected and built**: `@openai/codex` (npm, pinned) for platform-specific binary distribution only — its own `optionalDependencies` mechanism installs the right native binary per platform, exactly like `esbuild`/`@vscode/vsce` already do in this project — with Orpheus's own code (`src/providers/codex/`) talking directly to `codex app-server` over its documented NDJSON JSON-RPC protocol, bypassing both a manually-installed global CLI and the separate `@openai/codex-sdk` package (verified, via its actual shipped `.d.ts`, to be a materially thinner wrapper — no interactive approval callback, no account-level quota read, no compaction control, no model/reasoning discovery, no first-class SIWC auth).

- `binaryResolver.ts` mirrors `@openai/codex`'s own shim logic (platform/arch → target triple → `require.resolve` the matching `@openai/codex-<platform>` package → its `vendor/<triple>/bin/codex`) but spawns that binary directly with piped stdio, since the shim itself only supports `stdio: "inherit"`.
- `jsonRpcClient.ts` / `codexAdapter.ts` implement the capability-discovery contract; `initialize`/`account/read`/`account/rateLimits/read`/`model/list` response shapes are **live-verified** against the real installed binary (read-only handshake probes, never `thread/start`+`turn/start`, which would invoke the agent); the rest are documented-prose-derived and exercised only against a fake fixture server so far.
- `codexAuth.ts` implements the SIWC OAuth/PKCE sign-in flow; not yet exercised — that requires the user's own interactive browser step.
- **Ruled out regardless of option**: Orpheus building its own sandboxing/shell-execution framework, or a custom agentic loop against the raw Responses API (Option E) — neither was built.
- Packaging verified (`npm run package`, `.vsix` contents inspected directly): the native binary and its executable bit are present at the resolved path, installation-path-agnostic. Package size is large (~139 MB, driven by bundled voice/ripgrep/code-mode-host assets in `@openai/codex-darwin-arm64` beyond the `codex` binary) — flagged for a future look, not addressed here.

## Design-for-testability note

Each provider adapter is a natural seam: it talks only to its provider's documented protocol (app-server JSON-RPC, CLI subprocess + NDJSON, SDK calls) and nothing else, which makes each independently fakeable in tests without needing live provider credentials for most of Orpheus's own orchestration logic.
