# Architecture (principles, module structure, and open decisions)

Current implementation status: [DEVELOPMENT](../DEVELOPMENT.md). Historical research and superseded proposals are preserved in [research](../specs/001-orpheus-foundation/research.md). Global extension-host exclusion is rejected and absent from activation. Multi-window state, revocation and repository-write coordination remain unresolved. Provider authentication, permission and billing boundaries are unchanged.

This phase documents architectural **principles**, a concrete **module structure** for the modular monolith, and the **decided technical stack** (§"Technical stack (decided) and remaining open decisions" below) for Phase 1.

## Current boundaries

Four provider adapters are present. Codex and Copilot support their verified chat/collaboration paths; Claude remains native-CLI only in trusted installed and development hosts; Gemini (Antigravity) remains native-ACP/conversation-only. Account authentication, direct-chat readiness and delegation compatibility are distinct. Existing lazy connection is preserved; disconnected transport alone does not establish unavailability.

Persistent stores and repository writer reservations currently coordinate only within one host. There is no global activation lock and no implemented conversation-level cross-host coordination. Shared-state races remain unresolved. The foundation [plan](../specs/001-orpheus-foundation/plan.md) records accepted technical decisions; its research preserves earlier alternatives. Earlier architecture amendments below are historical where they conflict with these current boundaries.

## The one fact that shapes everything else

No provider's official VS Code extension exposes an API another extension can call into (`docs/technical-feasibility.md` §"Key architectural implication"). Orpheus cannot be a thin client joining Codex's, Claude's, or Copilot's own chat UI. It must:

1. Present its **own** chat surface (built on VS Code's extension/contribution APIs: a webview-based chat view, decided per §"Technical stack (decided)" below).
2. Supervise each provider as an **out-of-process** resource: Codex via the app-server (JSON-RPC 2.0 over stdio/WebSocket), Claude via the CLI/Agent SDK (subprocess wrapping `claude`), Copilot via its SDK/CLI (subprocess or in-process library wrapping `copilot`).
3. Optionally **contribute into** the providers' existing surfaces where that's supported (Copilot: tools/skills/agents/MCP/models; VS Code's native chat UI: Orpheus's own sessions via the Chat Session Item Controller API): contribution, not replacement.

## Separation of concerns (provider / account / agent / session / task)

These five concepts must stay independent, per the brief, and the research confirms each provider's own model supports the separation differently:

- **Provider**: Codex, Claude Code, Copilot (extensible: new providers added without redesigning the core, per the brief). Each provider integration is an adapter translating Orpheus's internal process-supervision/delegation model into that provider's documented protocol (app-server RPCs / CLI flags+NDJSON / SDK calls).
- **Account**: one authenticated credential per provider. Isolation mechanism differs by provider and must be respected, not re-invented:
  - Codex: one app-server/CLI process per `ACCESS_TOKEN` / `~/.codex/auth.json`.
  - Claude: one `CLAUDE_CONFIG_DIR` per account.
  - Copilot: the SDK's native `account.list`/`setActive` (the only in-protocol multi-account primitive found across all three).
- **Agent**: a user-configured logical identity (alias, responsibilities, custom instructions, model/reasoning, permission policy) bound to one account. No provider has a native "multiple agent identities sharing one account" primitive (Claude's subagents and Copilot's `.agent.md` are roles _within_ a session/CLI invocation, not top-level identities): **this is Orpheus's own concept to implement**, as a layer that scopes system prompt, instructions, and conversation context per alias while routing the underlying API/CLI calls through the one bound account's credentials.
- **Session**: an Orpheus-level persistent unit (per the brief's full list: conversation history, primary/participating agents, provider thread references, workflow config, permissions, task state, delegations, decisions, review findings, checkpoints, usage). Each provider has its _own_ notion of a thread/session (Codex threads, Claude Code's JSONL transcripts, Copilot SDK sessions): an Orpheus session holds **references** to these provider-native sessions, it does not replace them. This is why "maintain provider thread references" is explicit in the brief: it's the join key between Orpheus's session model and each provider's own persistence.
- **Task**: a unit of work within a session, potentially delegated across agents: net-new Orpheus concept, no provider precedent.

## Context management

Per-provider native mechanisms exist and should be reused rather than re-implemented, per the brief's "reuse native provider compaction mechanisms wherever supported":

- Codex: `/compact` (Orpheus's own chat command, implemented via `Orchestration.compact()`), `model_auto_compact_token_limit`/`model_auto_compact_token_limit_scope` (real, schema-confirmed `Config` fields, not yet exposed as a setting), app-server `thread/compact/start`.
- Claude Code/Agent SDK: `/compact`, auto-compact (`auto` threshold, Anthropic-tuned).
- Copilot SDK: `session.rpc.history.compact()` / `clearContext()`.

Orpheus's own responsibility, layered above these: **shared session knowledge** (decisions, specs, engineering policies, task state) that must survive any individual provider's compaction and must be **transferable in summarized/task-relevant form only** when delegating across providers: per the brief, internal model context cannot be assumed to transfer verbatim between providers, and that assumption is now confirmed: each provider's compaction and session format is proprietary to it.

## Permissions and delegation

See `docs/security.md` for the full reasoning. Architecturally: each provider adapter must expose (a) a way to set that provider's permission mode/policy per the user's configuration, and (b) a way to observe approval events where the provider supports it (Codex app-server: three approval RPCs; Claude: `canUseTool`/hooks with documented auto-approval blind spot; Copilot: SDK `onPermissionRequest`, not available from the editor's own Copilot session). Orpheus's cross-agent delegation layer sits above all three adapters and re-evaluates permissions per receiving agent: it is not satisfied by any single provider's native permission system.

## Adaptive routing inputs that are actually available

Per the brief's "do not invent usage information when providers do not expose it": the routing layer can lean on:

- Codex: `account/rateLimits/read` and sparse updates (protocol verified; the current SIWC connection lacks native quota authentication; see `docs/provider-capabilities.md` §2b).
- Copilot: SDK `account.getQuota`, REST billing endpoints.
- Claude: **no programmatic quota read exists**: routing around Claude's limits must rely on reactive error signals (`system/api_retry` with `error: "rate_limit"`), not a proactive quota check. The architecture must treat "Claude quota unknown until it fails" as a first-class case, not an edge case.

## Module structure

Modular monolith, one module per concrete, documented concern. No module is a generic `utils`/`helpers`/`common` dumping ground, and none introduces an interface/factory/repository/service layer without a concrete requirement traceable to `specs/001-orpheus-foundation/spec.md`.

| Module                                    | Single responsibility                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Must not contain                                                                                                                                   | Allowed dependencies                                                                                       |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `extension.ts` (entry file, not a module) | VS Code activation/deactivation lifecycle: register commands/views, construct the composition root, wire disposables                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Business logic, provider protocol code, permission logic                                                                                           | → all modules (wiring only)                                                                                |
| `providers`                               | One adapter per provider (`providers/codex`, `providers/claude`, `providers/copilot`) implementing the shared adapter contract below; owns process/subprocess/SDK-client lifecycle and protocol translation                                                                                                                                                                                                                                                                                                                                                                                 | Cross-provider policy, agent/session concepts, UI, orchestration decisions (who talks to whom)                                                     | → `accounts` (read credential/config handle only)                                                          |
| `providers/mcp`                           | Provider-independent agent discovery + task delegation surface: an in-process MCP server (one per connected account, gated by `orpheus.mcpDelegationEnabled`, off by default) and the thin stdio↔socket bridge script Codex's own process spawns as its configured `mcp_servers.orpheus` command. Reuses `orchestration`/`agents`/`sessions` exactly as the dynamic-tools path does — no second authorization/execution path                                                                                                                                                                | A second authorization or execution path, provider-specific wire details beyond the MCP spec itself, a generic policy engine                       | → `orchestration`, `agents`, `sessions` (read/dispatch only, same as `ui`)                                 |
| `accounts`                                | Model one authenticated credential per provider; drive each provider's own sanctioned auth flow; store/retrieve the opaque handle (`CLAUDE_CONFIG_DIR` path, Codex `ACCESS_TOKEN`/`auth.json` ref, Copilot account id)                                                                                                                                                                                                                                                                                                                                                                      | Agent config, session state, UI, provider protocol detail beyond handing out a handle                                                              | → `storage`                                                                                                |
| `agents`                                  | CRUD for agent config: alias, bound account id, provider id, instructions, model/reasoning, permission policy                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Running/streaming logic, provider protocol, session history                                                                                        | → `accounts`, `storage`, `permissions` (security snapshot only)                                            |
| `orchestration`                           | The composition/decision core: owns a running session's turn-taking; routes a prompt from UI → correct agent → correct provider adapter instance; owns the manual/agent-initiated delegation workflow (`delegate`) and explicit retry (`retry`, FR-011), invoking `permissions` for the per-layer decision (`evaluateDelegationDecision`) and ceiling (`computeDelegationCeiling`), and `context` for task-relevant handoff; also exposes a read-only `previewDelegation` for UI display that reuses but never substitutes for `delegate`'s own checks                                      | Provider protocol details, persistence format, UI rendering, permission _policy rules_ themselves (it calls `permissions`, never defines the rule) | → `providers`, `agents`, `sessions`, `permissions`, `context`                                              |
| `sessions`                                | Owns the Session entity: history, participating agents, provider thread references, task state, delegation records, checkpoints; persists that shape. Per-task checkpoint fields (FR-011): `threadRef`, `workspacePath`, `permissionCeiling`, `delegatedBy`, `previousAttempts`                                                                                                                                                                                                                                                                                                             | Provider protocol, UI, permission logic, agent config CRUD                                                                                         | → `storage`                                                                                                |
| `permissions`                             | Defines and evaluates the delegation permission re-evaluation policy (see below, all seven layers per FR-007) and protected directed grants/admissions, plus the per-adapter permission-mode mapping, including `agentPermissions.narrowPermissions` (the Task-layer ceiling clamp, joint across sandbox mode/approval policy/network access)                                                                                                                                                                                                                                               | Provider wire protocol, session mutation, UI rendering                                                                                             | → `agents`, `accounts`, `sessions` (scope reads), `SecretStore` (grant authority); provider contract types |
| `storage`                                 | Thin persistence boundary: read/write the exact shape `accounts`/`agents`/`sessions` hand it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Entity-shape knowledge beyond serialize/deserialize, business rules, provider knowledge                                                            | leaf: no outgoing dependencies                                                                             |
| `ui`                                      | VS Code chat view/webview rendering, command registration, translating `@alias` input into `orchestration` calls, rendering streamed output and permission prompts. Also owns the management editor-tab panel (`ui/management`): agent/account CRUD forms, account connection/quota display (shared account observations, explicit refresh and notifications; no orchestration tie-in), model/reasoning picker, and the Delegation tab (agent selectors, read-only context/preview, submit — routes through `orchestration` exactly like the chat view, never a second business-logic path) | Business logic, persistence, provider protocol, permission _decisions_                                                                             | → `orchestration` only                                                                                     |

**"Task" stays folded into `sessions`'s state** for Phase 1 (per the spec's Key Entities list: task state, delegations, as session fields) rather than becoming its own module: promote it only if task lifecycle (status transitions, retries, independent persistence queries) grows real complexity beyond "a field on session state."

### `context`: founded (`src/context/context.ts`)

Founded for exactly two concrete needs, both hit in the same pass: team-awareness introduction text (`buildAgentIntroduction`, net-new scope with no prior design decision in this doc) and delegation's task-relevant summary (`buildTaskRelevantSummary`, below). Its original reserved responsibility surface:

- Task-relevant context sharing for delegation: **same-provider and cross-provider alike**, not cross-provider-only.
- Context optimization.
- Agent handover.
- Preservation of important decisions and checkpoints.
- Supporting multiple logical agents on the same provider/account that must maintain **independent** conversation threads without leaking context between them.

Only the first item is actually implemented so far (`buildTaskRelevantSummary` (deliberately minimal: task description + a one-line attribution, never the delegating agent's transcript). Context optimization, agent handover, and checkpoint preservation remain unbuilt until their own concrete need arrives) founding this module did not mean building its entire eventual surface speculatively.

**Updated (T075, 2026-12-15): `orchestration` now calls compaction, explicitly and only on user request.** `Orchestration.compact(sessionId, agentAlias)` is the one production caller of `providers/codex`'s `requestCompaction` (`codexAdapter.ts`'s `requestCompaction()`, wired to `thread/compact/start`), reached only via the chat view's `/compact` command for the currently selected agent — never automatically, never from a scheduler. Automatic compaction is unchanged: Codex's own threshold-triggered compaction (`model_auto_compact_token_limit`, `model_post_turn_compact_threshold_percent`) still runs with no Orpheus-side trigger, satisfying FR-010 by non-interference for that path, exactly as before.

Regenerating the pinned `0.177.4` binary's own TypeScript protocol bindings (`codex app-server generate-ts`) confirmed several facts that were previously prose-only or fixture-assumed: `thread/compact/start`'s real response is an empty ack (`Record<string, never>`, not the test fixture's previously-invented `{status: 'completed'}`, now fixed); the non-deprecated compaction-completion signal is a `ThreadItem` of `type: "contextCompaction"` delivered through the already-wired `item/completed` notification (not the deprecated `thread/compacted`); a separate, real `thread/tokenUsage/updated` notification reports per-thread context-window usage (`TokenUsageBreakdown` + `modelContextWindow`), distinct from both `account/rateLimits` (subscription quota) and `account/usage/read` (lifetime/billing activity); and `model_auto_compact_token_limit`/`model_auto_compact_token_limit_scope` are real `Config` fields, writable at runtime via `config/value/write`/`config/batchWrite`. None of this is live-verified against a running connection yet (see `docs/provider-capabilities.md`); none of the token-usage/auto-compact-configuration capability has been built — reported as findings only, pending a separately-approved follow-up.

### The one justified shared abstraction: provider-adapter contract via capability discovery

Every adapter (`providers/codex`, `providers/claude`, `providers/copilot`) implements a small set of core operations and _declares_ which optional capabilities it supports: no adapter is required to implement an operation its provider doesn't document, and no adapter may return a fabricated or misleading result for a capability it lacks (constitution Principle IV, "No Invented Facts").

**Core, required by every adapter:**

- `connect(accountHandle)`: Codex: app-server process per `ACCESS_TOKEN`/`auth.json`; Claude: subprocess per `CLAUDE_CONFIG_DIR`; Copilot: SDK client/session create.
- `submitPrompt(threadRef?, prompt)` and `streamResponse()`: the baseline every provider documents.

**Capability-discovered, declared per adapter, never assumed:**

| Capability                 | Codex                                                                                                                        | Claude                                                                                          | Copilot                                                                                                |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `cancel`                   | **Required for Phase 1** (`turn/interrupt` is documented                                                                     | reports supported) SIGINT / SDK `interrupt()`                                                   | reports supported: SDK `abort`                                                                         |
| `resumeSession`            | supported (`codex resume <id>`                                                                                               | supported) `-r`/`--resume`                                                                      | supported: SDK `resumeSession`                                                                         |
| `requestCompaction`        | supported (`/compact`, `thread/compact/start`                                                                                | supported) `/compact`                                                                           | supported: `history.compact()`                                                                         |
| `readQuota`                | protocol supported; unavailable for the current SIWC/custom-provider connection (see §2b of `docs/provider-capabilities.md`) | **reports unsupported**) no plan-quota API exists; adapter must say so, never fabricate a value | supported: `account.getQuota`                                                                          |
| `resolvePermissionRequest` | supported (three approval RPCs                                                                                               | supported) `canUseTool`/hooks (documented auto-approval blind spot)                             | supported via SDK only: `onPermissionRequest`; **not available from the editor's own Copilot session** |
| model/reasoning discovery  | supported (`model/list`                                                                                                      | supported) `/model`, `/effort`                                                                  | supported: model picker/list, enumerate at runtime (official docs' model list is stale)                |

`cancel` is called out specifically because it was previously at risk of being treated as a universal baseline operation: it is not. A provider without reliable, documented cancellation must report that honestly through this same capability-discovery shape rather than being presented as supporting it. The Codex adapter is the one exception that MUST both declare and implement `cancel` for Phase 1, since Story 1's acceptance scenario (`specs/001-orpheus-foundation/spec.md`) depends on it.

Callers check the provider capability before using an optional method. For quota,
`CodexAdapterRegistry.refreshQuota` is the guarded RPC caller; the management panel
reads shared account state without an RPC during rendering. Failed reads retain
explicit unavailable/stale state. Orchestration has no quota-based scheduling or
switching; usage display does not grant or restrict execution.

### Delegation permission re-evaluation: multi-layered, never escalating

`permissions` (founded: `src/permissions/permissions.ts`), invoked by `orchestration`, is specified to evaluate a delegated action against **all** applicable layers, not the receiving agent's policy alone:

1. Global (Orpheus-wide policy, e.g. from an engineering-policy file).
2. Workspace (per-repository trust/policy).
3. Account (what the bound account/credential is permitted to do).
4. Session (session-level permission configuration).
5. Provider (what the provider's own permission mode for that session allows).
6. Task (any restriction scoped to the specific task being delegated).
7. The **receiving** agent's own configured permission policy, never the delegating agent's run-state.

**Updated (T042, T114–T118, 2026-12-16): all seven layers are implemented**, each as a narrow, concrete rule traceable to `spec.md`'s FR-007, not a generic configurable policy engine per layer:

1. Global: `orpheus.delegationEnabled` (`package.json`, `scope: application`, so no workspace/folder settings file can override it), checked in `Orchestration.delegate`/`retry`.
2. Workspace: already structurally enforced by `runTurn`'s session-workspace resolution and per-turn workspace-trust check (no dedicated code needed; delegation shares the exact same path as a direct turn).
3. Account: a cross-account hop requires informed one-off consent or a matching explicit directed grant. Confirmation names both accounts and the scope of task-content sharing.
4. Session: `DelegationAuthorization` matches user-created directed grants against immutable agent/account/provider identities, canonical workspace and security policy. Conversation grants bind the session ID; persistent grants apply only within the exact workspace. Participation and teammate discovery never supply authority. Without a grant, manual approval is required.
5. Provider: availability and inherited-ceiling enforcement are checked for manual, agent-initiated, queued and retried delegation. A grant cannot make an unsupported receiver safe.
6. Task: `agentPermissions.narrowPermissions` clamps sandbox mode/approval policy/network access jointly to the more restrictive of the delegating task's own ceiling (propagated through nested delegation chains, `SessionTask.permissionCeiling`) and the receiving agent's configuration.
7. Receiving-agent Deny remains final. Legacy Allow supplies eligibility only; it no longer combines with participation to authorize a handoff.

Grant authority lives in SecretStorage, outside editable session/task provenance. The composition root wires existing agent/account/session mutation hooks to invalidation. Admission revalidates immediately before native submission; revocation rejects pending consent and cancels dependent tasks and descendants, preserving partial history and uncertain-outcome recovery. Independent work continues. Selected-teammate batch controls create only explicit directed edges, optionally including reverse edges. SecretStorage does not protect completely against unrestricted local execution.

The one invariant stated before this update still holds exactly: **delegation can only narrow permissions, never escalate them**; a delegated action is never granted more than the receiving agent's own baseline allows, and the delegating agent's run-state (beyond its own ceiling, which only ever narrows what's passed down) is never used to grant more. What remains unbuilt is a generic, user-configurable policy surface for layers 1-6 (e.g. an arbitrary engineering-policy file, a workspace-trust setting beyond VS Code's own Workspace Trust) — each concrete rule above exists because a concrete need was specified, not scaffolded ahead of one.

### Request traces through the module structure

**(a) Single-agent chat turn (Story 1).** The host enqueues a prompt with the selected agent and account. The same mutation validates and transfers the requested draft attachments. A scheduler retains pending wakeups per conversation and agent, including when a plan or a one-off run owns the turn. Dispatch rechecks the account binding. A retry reserves the original task ID and replaces its prior transcript entries in one mutation. Previous outputs remain in the task’s attempt history.

**User-guided discussion.** A completed reply can seed an editable quote. The user chooses the destination and submits a new prompt. The host checks the session, source identity, target account and queue mode. This creates no delegation grant or plan. No other provider thread is copied. The prompt requests analysis, while normal provider permissions continue to govern tool execution.

**(b) Two aliases, one account (Story 2).** Same per-alias flow as (a); `agents.resolve("cox")` and `agents.resolve("cal")` both bind to the same `accounts` entry. `orchestration` opens two distinct provider threads on one adapter instance (Codex app-server supports multiple concurrent threads), both recorded as participating agents/thread references on the one `sessions` entity. If independent-thread context leakage becomes a concrete problem here, this is the story that founds `context`, not a later one by default.

**(c) Delegation.** The Delegation panel and provider MCP/dynamic tools call `orchestration.delegate`. It validates identities, account availability and inherited ceilings, builds task-relevant context, and enters the shared `runTurn` gate. `DelegationAuthorization.acquire` registers cancellable admission, uses a matching protected grant or the existing inline manual approval, and validates again immediately before provider submission. Tasks retain their original identity, ceiling and grant provenance across explicit retry, which resolves authorization anew. Preview reads the same policy without admitting execution. Grant creation/revocation is exposed only through user-confirmed Management controls. Codex and Copilot keep independent native threads; existing unsupported Copilot ceilings remain refused.

## `tests/` tree shape

Testing framework: Node's built-in `node:test`/`node:assert` via `--experimental-strip-types` (Node 22.6 LTS+): no added dependency.

```
tests/
  unit/
    agents/ accounts/ permissions/ sessions/ orchestration/ context/
  integration/
    providers-codex/ providers-claude/ providers-copilot/ storage/
  e2e/
    story-1-single-agent-chat/ story-2-two-aliases-one-account/ story-3-manual-delegation/
  fixtures/
    codex/ claude/ copilot/ sessions/
```

Unit tests fake the adapter contract (each adapter is a natural testing seam, per the design-for-testability note below). Integration tests exercise one adapter against recorded fixtures, never live accounts. E2E tests map 1:1 to the spec's user stories. Fixtures are captured from documented protocol shapes (`docs/provider-capabilities.md`), never guessed: consistent with Principle IV.

## Technical stack (decided) and remaining open decisions

Accepted by the user: no longer proposals:

- **UI framework**: a VS Code webview-based chat view, since no provider extension exposes an API to piggyback on (confirmed in `docs/technical-feasibility.md`) and this is the only documented way to present a custom chat surface inside VS Code.
- **Persistence technology**: flat JSON/JSONL files under the extension's own global storage URI for Phase 1, matching the pattern every researched provider already uses for its own session storage; an embedded database remains a later option once query patterns (search, archive, cross-session lookup) are concrete.
- **Process supervision**: Node's `child_process` for the Codex app-server (and, in Phase 2, Claude/Copilot CLI subprocesses), since that's how every provider's own CLI/SDK is actually invoked per `docs/provider-capabilities.md`.

Still genuinely unresolved:

- **Whether Orpheus can register as a fourth harness with VS Code's Agent Host**, versus only ever being a consumer of the Copilot/Claude/Codex harnesses already wired into it: docs did not specify a public third-party-harness-registration mechanism.
- **The GitHub Generative AI Services Terms / Marketplace Terms of Use text** needed before a Copilot adapter ships (`docs/security.md`): planning continues per the user's decision, but this gates Phase 2 Copilot work specifically, not Phase 1.

## Codex integration mechanism: Option A implemented

Codex's own VS Code extension is not open source and exposes no documented extension-to-extension API (confirmed and sharpened, not reversed, when later re-checked specifically for the user's already-installed, already-authenticated extension (no exported `activate()` API, no `vscode://` URI handler, no documented way to detect/reuse its app-server process or session). Full option comparison in `docs/technical-feasibility.md` §"Codex integration mechanism" (five options, A to E). **Option A was selected and built**: `@openai/codex` (npm, pinned) for platform-specific binary distribution only) its own `optionalDependencies` mechanism installs the right native binary per platform, exactly like `esbuild`/`@vscode/vsce` already do in this project (with Orpheus's own code (`src/providers/codex/`) talking directly to `codex app-server` over its documented NDJSON JSON-RPC protocol, bypassing both a manually-installed global CLI and the separate `@openai/codex-sdk` package (verified, via its actual shipped `.d.ts`, to be a materially thinner wrapper) no interactive approval callback, no account-level quota read, no compaction control, no model/reasoning discovery, no first-class SIWC auth).

- `binaryResolver.ts` mirrors `@openai/codex`'s own shim logic (platform/arch → target triple → `require.resolve` the matching `@openai/codex-<platform>` package → its `vendor/<triple>/bin/codex`) but spawns that binary directly with piped stdio, since the shim itself only supports `stdio: "inherit"`.
- `jsonRpcClient.ts` / `codexAdapter.ts` implement the capability-discovery contract; `initialize`/`account/read`/`account/rateLimits/read`/`model/list` response shapes are **live-verified** against the real installed binary (read-only handshake probes, never `thread/start`+`turn/start`, which would invoke the agent); the rest are documented-prose-derived and exercised only against a fake fixture server so far.
- `codexAuth.ts` implements the SIWC OAuth/PKCE sign-in flow; not yet exercised: that requires the user's own interactive browser step.
- **Ruled out regardless of option**: Orpheus building its own sandboxing/shell-execution framework, or a custom agentic loop against the raw Responses API (Option E): neither was built.
- Packaging verified (`npm run package`, `.vsix` contents inspected directly): the native binary and its executable bit are present at the resolved path, installation-path-agnostic. Package size is large (~139 MB, driven by bundled voice/ripgrep/code-mode-host assets in `@openai/codex-darwin-arm64` beyond the `codex` binary): flagged for a future look, not addressed here.

## Design-for-testability note

Each provider adapter is a natural seam: it talks only to its provider's documented protocol (app-server JSON-RPC, CLI subprocess + NDJSON, SDK calls) and nothing else, which makes each independently fakeable in tests without needing live provider credentials for most of Orpheus's own orchestration logic.

## Takeover implementation update: 2026-12-13

The composition root in `extension.ts` now registers the chat view and native
commands. `ui/` is implemented as a webview with host-owned state; persistent
session selection uses workspace state and existing SessionStore JSON records.
New conversations do not erase old threads. Header actions use native `view/title`
contributions. The approved minimum VS Code version is 1.106, with a default
`secondarySidebar` container; the extension does not move views after registration.

Provider wire shapes are checked against the installed 0.177.4 schema generator.
The adapter installs per-thread event buffers before submitting turns, tracks turn
IDs for cancellation, and resumes persisted threads in a new process. Native
approval requests use bidirectional JSON-RPC responses, not `permission/respond`.
The composition root supplies the user approval dialog; the adapter translates
that explicit decision and does not approve requests itself. Unhandled requests
fail closed. The selected initial security mode is read-only/on-request.

SIWC explicitly selects the documented ChatGPT-plan Responses provider. Separate
runtime homes live under extension global storage, indexed by account ID. OAuth
identity validation uses the user-approved MIT `jose` dependency (bundled by
esbuild), while all tokens remain in VS Code SecretStorage. Runtime initialization
has been tested without inference; real sign-in, turns, approvals and refresh
remain pending interactive verification. Historical claims above about placeholder
methods and absent UI are superseded by this implementation note and DEVELOPMENT.md.

## Runtime regression corrections: 2026-12-13

Initialization opts into the pinned runtime's experimental API before registering
dynamic tools. Unsupported experimental features produce a visible collaboration
warning while retaining ordinary chat. Tool failures use the generated
`DynamicToolCallResponse` content-items schema. Resuming a thread does not send
`dynamicTools`, which is absent from `ThreadResumeParams`.

Workspace-free turns use an application-owned directory and a named native
permission profile with minimal system reads, reads of that directory only,
network disabled, and no escalation. A working directory alone is not an access
control. Workspace selection persists per session and applies equally to delegated
turns. User messages persist before provider connection. Running tasks carry
cancellation signals, linked parentage, and persisted outcomes/partial output.
Execution timeouts default to disabled and are configured separately from protocol
request and stream inactivity timeouts. Delegation cannot revisit an active agent.

## Streaming and recovery

Each running attempt owns a response buffer. The first content event is saved immediately. Later events schedule a checkpoint after 750 ms and update the visible response at most once per 40 ms. A pending write finishes before the terminal mutation. A crash can lose output since the last durable checkpoint. Recovery still treats interrupted turns as uncertain.

The webview receives numbered snapshots and smaller updates containing the active response parts. It checks the session, task, attempt start and sequence, requests a fresh snapshot after a gap, and batches paints with animation frames. Full snapshots rebuild task and reply indexes. Live updates reuse the row and unchanged Markdown blocks. A live response update still scales with that response’s size.

## Chat presentation increment

The existing webview remains the UI surface. Provider item IDs identify response
segments and execution activity; normalized events and persisted task response parts
preserve their order and boundaries. Approval responses remain inside the Codex
adapter. The host gives the webview opaque, request-scoped option IDs; only the
adapter maps a validated choice to a native response. No model-supplied content
can invoke VS Code commands directly. File links use a host-validated open-file
message, and external links are limited to HTTP(S). The owner approved marked 18.4.1 as the sole new runtime dependency. Its lexer
feeds an allowlisted DOM renderer, never model HTML or `innerHTML`. No UI framework or proprietary extension code is used.

## Composer permissions and reusable content refinement

The composer permission control edits session settings keyed by agent ID, separate
from persistent Agent records. Effective settings combine the existing adapter
defaults, that agent's settings and its current session override; workspace-free
native restrictions still take precedence. Only pinned Codex sandbox/approval
values are offered. Full access is a deliberate user selection with a risk
confirmation, never an implicit policy change or a pending-approval resolution.
Clipboard actions use VS Code's clipboard API and a request-ID acknowledgement;
visual success is shown only after the write completes. Whole-response copying
uses stored Markdown, while code copying uses raw block content.

## Content blocks and change presentation

Content blocks retain the safe DOM renderer and acknowledged clipboard path.
Diff fences are proposed content, never evidence that a workspace changed. Native
file-change items carry typed paths/kinds/diffs; only those items supply file
summaries and counts. Add/delete payloads are complete contents and update payloads
are unified diffs in pinned 0.177.4. Unparseable update counts remain unavailable.
The current native Git comparison is delegated to VS Code's built-in Git extension
using its public v1 repository API and `git.openChange`; no Git mutation or patch
application is introduced. This comparison can include existing user changes and
is labeled separately from the historical provider patch. Existing workspace path
checks also guard file and diff actions, including deleted paths and symlinks.

## Architectural amendment: Orpheus-managed local MCP server (2026-12-14)

Agent-initiated delegation's dynamic-tools mechanism (`item/tool/call`, gated
by `capabilities.experimentalApi`) is, by Codex's own documentation, explicitly
experimental and may change without deprecation notice. An approved empirical
spike against the pinned `0.177.4` binary (isolated `CODEX_HOME`, no model
inference) confirmed Codex's stable, documented MCP surface is a viable
provider-independent replacement for exactly two capabilities — agent
discovery and task delegation — and resolved the one open design question:
Codex's outbound `tools/call` request carries `params._meta.threadId`,
server-asserted, architecturally equivalent to today's
`DynamicToolCallParams.threadId`.

**Implemented, behind `orpheus.mcpDelegationEnabled` (boolean, default
`false`, scope `application`)**: `src/providers/mcp/` — an in-process MCP
`Server` (`@modelcontextprotocol/sdk`, low-level `Server` class only, plain
JSON Schema tool definitions, never the `zod`-based `McpServer` wrapper or
the HTTP/SSE transports) listening on a per-account local socket (Unix domain
socket on macOS/Linux, a named pipe on Windows), and a thin, dependency-free
stdio↔socket bridge script (`mcpBridge.ts`, built as its own esbuild entry
point, `dist/mcpBridge.js`) that Codex's own process spawns per that
account's `[mcp_servers.orpheus]` config.toml registration. The bridge is
launched via `process.execPath` with `ELECTRON_RUN_AS_NODE=1` rather than
`command: "node"`, since the bridge is spawned by Codex's own process, not by
VS Code/Electron, and a system-installed Node cannot be assumed.

**Identity, never filesystem permissions alone.** A per-account secret token,
rotated every connection generation, is sent as one preamble line by the
bridge before any MCP protocol byte; the listener rejects a missing, wrong,
or stale-generation token before promoting the connection to a real MCP
`Server`. Above that transport-level gate, the existing reverse
`threadId -> {agentId, sessionId}` lookup (extracted from `chatViewProvider`'s
private `resolveApprovalContext` into a shared `threadIdentity.ts`, used by
both the dynamic-tools and MCP paths now) scopes candidates to the
already-authenticated account and fails closed — not silently guesses — on a
missing, unknown, or ambiguous thread identity. The `accountId` itself is
never read off the wire; it is which per-account socket/pipe a connection
arrived on, the same trust model `CodexAdapter`'s `accountId` closure already
uses.

**No second authorization or execution path.** The MCP tool handlers
(`orpheusMcpTools.ts`: `list_teammates`, `delegate_task`) are thin adapters
onto the exact same `Orchestration.delegate`/`listAvailableTeammates` calls
the dynamic-tools handler already makes — T042's seven layers and T059's
checkpoint/recovery guarantees apply identically, by construction, because
nothing new was built on that side.

**Mutually exclusive with dynamic tools, by construction, not a runtime
guard.** `CodexAdapterRegistry` tracks actual per-account MCP readiness
(`mcpReadyFor`, true only once that account's socket is listening and its
`config.toml` block was written successfully for the current connection
generation) — never the raw setting directly. `CodexAdapter`'s `dynamicTools`
gate consults that readiness, not the setting. The MCP registration is
written once, before that account's app-server process is spawned, and
`config/mcpServer/reload` is never called — a setting change takes effect
only on that account's next connect, never mid-thread or mid-turn, so there
is no code path that could switch mechanisms during an active execution.
Dynamic tools remain the fully-functional default; this stays true until a
maintainer-run manual side-by-side comparison (real model-initiated MCP
calls, live account) is performed and the default is deliberately changed —
not part of this increment.

## Account quota monitoring (FR-012)

Quota remains an informational Accounts-tab surface, independent of orchestration.
The existing `CodexAdapterRegistry` shares one quota observation per account and
coalesces reads; all agents bound to that account see the same state. The adapter
normalizes both rolling windows in every reported bucket, credits and spend-control
limits, and merges supported sparse quota notifications. Management refreshes use
cached state; only connection, Accounts entry or explicit Refresh requests quota.
No polling, scheduling, account switching or extra inference is introduced.

A failed read, lost connection or elapsed reported reset marks retained values
stale. Reset times never prove recovery. Missing values stay unavailable, including
the current SIWC connection's native-account RPC rejection and null window updates.
This does not justify substituting another account's credentials or usage figures.

## Optional native Codex accounts (FR-013)

Account metadata selects SIWC (including legacy records) or native Codex. Both use
the existing adapter/registry and quota state. Native Codex owns token persistence
and refresh in account-specific homes under a protected native subtree. Separate
conversation directories keep credentials outside agent working directories.
Sandboxed profiles deny that subtree; unrestricted execution requires an explicit
credential-exposure confirmation. Reauthentication validates user/workspace in a
staging home before publishing credentials, preserving the old identity on failure.
Stopping a provider retains credentials; sign-out and removal are distinct actions.

### Phase 2 MCP provider boundary

Copilot sessions reuse the Orpheus MCP host and bridge with one token-bound host per native session. The host supplies the thread identity; request metadata cannot override it. Discovery checks current delegation eligibility. Both providers use the same consent, task persistence, cancellation and writer reservations. Receiver adapters must enforce the inherited ceiling: Copilot rejects restricted/offline/stronger-approval delegation because its callback gates do not provide Codex-equivalent sandbox isolation. The existing UI does not expose an unrestricted Copilot receiver configuration; positive live acceptance remains open. Copilot steering/compaction remain deferred. The Copilot CLI runtime packaging/redistribution question is resolved (bundled, spawned out-of-process); the OneAuth-bearing SDK platform package remains permanently excluded.

## Claude native host boundary (2026-12-28)

The [offline adapter](../specs/001-orpheus-foundation/research.md#claude-adapter-plan) now has approved [native preparation](../specs/001-orpheus-foundation/research.md#claude-native-f5), with the published hosting basis and accepted private beta scope in FR-008. Local account records, executable/version validation, separate directories and native authentication/status are available in trusted production and development hosts independently of inference authorization. Accounts/Agents display authentication and execution readiness separately; rename, reauthentication and metadata removal do not connect an inference adapter. Reauthentication invalidates grants and provider thread references; removal retains runtime-owned authentication state. Prompt/MCP execution remains unreachable before inference clearance. Executable/version diagnostics are available independently: use the user-level path or host PATH/standard native locations, verify the target while retaining its installation symlink, and never invoke shell startup files. No runtime/SDK distribution or custom credential flow is included.

Native authentication requires confirmation before opening the original runtime; after inference clearance, native mode also requires confirmation before every turn. It has no filesystem/network confinement; Orpheus represents it as unrestricted for writer reservations and ceiling comparison. Explicit restrictive policies and workspace-free turns refuse execution; delegation retains the existing authorization gates and accepts only an unrestricted receiver ceiling. Native `default` tool policy remains active; Orpheus relays supported tool approvals without providing a sandbox. MCP reuses host-bound session identity and rotating tokens. Separate configuration directories isolate directory-backed state, not ambient authentication or OS access. Standalone attach, quota/model discovery, approval resolution, steering and manual compaction remain disabled. Streaming/resume/cancellation and native preparation are tested with fake Node processes; live behavior and F5 acceptance remain unverified under FR-008.
