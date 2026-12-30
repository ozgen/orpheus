# Implementation Plan: Orpheus Foundation

Current authority: the existing four-provider implementation and documented capability restrictions remain in force. The 2026-12-29 workspace decision supersedes earlier window restrictions. Historical amendments below retain their original scope; verification tasks remain open unless supported by recorded acceptance. See [current status](../../DEVELOPMENT.md) and [consolidated evidence](research.md).

**Branch**: `001-orpheus-foundation` | **Date**: 2026-12-13 | **Spec**: [spec.md](./spec.md)

Written by hand in GitHub Spec Kit's plan-template shape, so it drops into Spec Kit's workflow later without rework if the CLI is adopted.

## Current accepted technical decisions

- Retain the ProviderAdapter/account/agent/session/task separation and existing local JSON persistence. Provider-specific checks enforce permission ceilings; prompts never grant authority.
- Codex uses the pinned app-server with SIWC or native authentication. Accepted native repair (2026-12-20): retain `default_permissions` alongside custom profiles so native configuration reloads remain valid. Preserve independent account homes, credential deny maps, user/workspace checks and Full access confirmation. Restore the explicit authentication picker; existing accounts do not migrate and SIWC denial never silently triggers native login. Copilot uses its SDK/native device flow and existing MCP transport. Resolve its installed SDK runtime with the official CLI's libc detector because F5 can omit Node report data; preserve explicit runtime overrides. Production sessions spawn the bundled CLI binary out-of-process (RuntimeConnection.forSpawnedStdio) rather than the SDK's in-process FFI runtime; the OneAuth-bearing SDK platform package is never resolved on that path and remains permanently excluded from the packaged VSIX.
- Claude uses the user-installed unmodified native CLI in the development host, native authentication and scoped native-execution consent. No OS sandbox or quota/model discovery is claimed.
- Gemini (Antigravity) uses the official ACP SDK, native Google authentication, one account and independent sessions. Verified conversation-only execution retains runtime/identity/quota checks, owned restrictive settings, disabled paid-credit fallback and ambient credential exclusion. Broader tools, production delegation and tuning remain disabled.
- User approval of a collaboration plan does not execute it or grant permissions. Explicit Start execution dispatches sequential tasks under existing admission, cancellation and recovery checks.
- Global activation ownership was rejected and reverted. Credential-filter improvements remain. Conversation-level coordination and socket-mutex results are research, not an accepted implementation. No database or migration is approved.
- Node 24 is approved as the CI development baseline. Actual host compatibility, metadata alignment and three-platform acceptance remain implementation/verification work.
- Accepted CI stabilization: ordinary and coverage tests share complete shell-independent discovery and fatal test results. Validate LCOV separately; only the external Codecov upload is nonfatal. Native release tests retain those semantics. Local fixture checks do not close hosted-platform or publishing acceptance.

Evidence, alternatives and native verification limits are in [research](research.md). Existing amendments below describe the historical sequence; these current decisions supersede contradictory discovery assumptions.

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

## Configurable delegation authorization — approved (2026-12-16)

Status: approved and implemented; automated checks pass, live F5 acceptance remains open. Revocation stops affected running delegated tasks and blocks future handoffs. No workflow engine, objective authorization, autonomous planning or routing is included.

### Findings that informed implementation

- The previous `Orchestration.evaluateDelegationDecision` combined receiving-agent allow/ask/deny, session participation and an unconditional cross-account approval floor. The shared admission gate now covers both `delegate` and `retry`.
- `SessionStore.setThreadRef` adds participation during ordinary execution. Participation therefore cannot serve as proof of a directed user grant. There are no explicit session grants to migrate.
- Keep `requestDelegationApproval`/`ApprovalRegistry` for one-off manual consent, the existing Delegation panel for grant management, and the shared MCP/dynamic/manual execution path. No provider tool will create or revoke grants.

### Approved scope and policy semantics

1. Keep **Allow once / Deny** as the default manual path. Add user-created **Allow for this conversation** and **Trust this directed pair in this workspace** in the existing Delegation interface. The persistent option authorizes future conversations only in that exact workspace. Batch selection creates origin→selected-teammate edges; an explicit both-directions option also creates each reverse edge. No implicit reciprocal, transitive, selected-teammate mesh, provider-wide or all-agent grants.
2. Bind every grant to immutable source/receiver agent IDs, both account IDs and providers, canonical workspace identity and reviewed security configuration. Session grants also bind the existing persisted Orpheus session ID and survive reload of that conversation; restart never resumes tasks automatically. Conversation-only mode permits session grants bound to the explicit no-workspace context, but no persistent workspace grant.
3. Show both agents, providers/accounts, workspace, scope and the future task-content transfer being authorized before confirmation. A matching explicit grant supplies advance cross-account consent for task-relevant handoffs; it does not permit raw transcript sharing or native tool approval.
4. A receiving-agent deny, global delegation disable, untrusted workspace, unsupported provider ceiling or account restriction remains final. A valid scoped grant can replace repeated ask/participation/cross-account prompts only. Without a grant, manual approval is required; stale/revoked requests do not fall back silently to another grant or consent response.
5. Do not migrate participation, one-off approvals or legacy receiver-wide allow into directed trust. Approved compatibility tightening: receiver-wide allow remains an eligibility setting, but no longer automatically authorizes an ungranted pair just because the receiver has participated. Existing deny continues to override all grants. Explain this change in the panel; obtain fresh explicit consent rather than expanding old settings.

### Implementation

1. **Grant records and storage.** Add one small delegation-authorization module under `permissions`, with typed records, matching/invalidation and serialized grant/revoke operations. Reuse the existing `SecretStore` interface backed by VS Code SecretStorage for authoritative grant records, in a separate namespace from credentials. Ordinary session JSON may retain grant IDs for provenance, but must never confer authority by itself. This avoids granting trust through agent-editable JSON. Store only scope, identity/security snapshots, creation/revocation state; do not store task text or credentials. Unknown/corrupt records and storage errors fail closed. No general policy engine or new dependency.
2. **Shared execution gate.** Use the same authorization evaluation in preview, manual delegation, MCP/dynamic handoff and explicit retry. Check again after consent, after connection/preparation and immediately before native submission. Bind in-flight execution to the exact grant record or one-off approval that admitted it. Serialize admission with grant revocation and register cancellation before asynchronous preparation so revocation during startup cannot escape it. A retry resolves authorization anew and retains its original task ID and permission ceiling.
3. **Invalidation and revocation.** Centralize invalidation in existing agent/account/session mutation paths. Changes to account/provider bindings, authentication/security identity, instructions/role, model/reasoning, execution permissions, delegation authorization or workspace invalidate affected grants; the provider enforcement gate is independently rechecked before execution; changes to display names/aliases, labels or execution timeouts do not. Invalidate before committing a security change, and compare stored snapshots at use time to detect stale/external changes. Persist inactive state so reverting configuration cannot revive an invalidated grant. Session permission changes invalidate session grants and persistent pair/workspace grants affected by the changed execution policy; unrelated pairs/workspaces remain valid. Normal provider shutdown/restart and token refresh under the same authenticated identity do not invalidate grants. Temporary disconnection or quota exhaustion blocks execution as usual without granting authority or changing scope. Deleted entities or sessions cannot reuse authorization.
4. **Stop only dependent work.** On revoke/invalidation, reject pending approvals/admissions and cancel running delegated tasks admitted by that grant, including their delegated descendants. Preserve partial output, provenance, uncertainty and existing recovery behavior. Do not cancel independent turns or all work sharing an account. If provider interruption is unconfirmed, retain existing write reservations and require explicit recovery; never report guaranteed rollback. Revocation must also invalidate stale panel submissions and outstanding one-off approvals for that scope.
5. **Delegation panel controls.** Reuse the current source/receiver selectors and context preview. Add explicit scope selection and a grant confirmation, plus a compact list showing direction, accounts/providers, workspace/session, active/inactive status and invalidation reason, with Revoke. Display whether the current handoff will ask once, use a named grant, or be blocked. Inspect/revoke inactive grants as well. Validate all IDs, scope and current configuration in the host; reject forged/stale webview messages. Do not expose a grant API through MCP, prompts or native tools.
6. **Verification and handover.** Add the regressions and F5 checks below, run compilation/typecheck/lint/formatting and the full suite, then update implementation status. Preserve Copilot receiver ceiling restrictions, deferred steering/compaction, and unresolved credential/security and packaging tasks. Keep the existing account/agent/session/provider/task separation; add objective/plan scopes only in a future separately approved increment.

### Security boundary

SecretStorage keeps grants out of ordinary editable session files and uses existing host-only APIs; it is not an OS sandbox for the extension host itself. Fully unrestricted commands running as the same OS user can compromise that host. Do not claim this increment resolves that existing full-access security limitation. No agent-facing interface may grant authorization, and no unsigned/imported session history may manufacture it. Do not change permission ceilings to make a grant usable: restricted Codex→Copilot delegation remains blocked.

### Regression and F5 acceptance

Automated coverage must include:

- Manual default, directed session grants, exact-workspace persistent grants across sessions/restart, and no reciprocal/transitive/account-wide authority. One-off approval never creates a grant.
- Alias/display rename versus agent ID recreation, account reassignment/removal, workspace changes, permission/instruction/model changes and change-then-revert. Tampered session grant references do not authorize execution.
- Missing/corrupt storage, denied/global-disabled/untrusted cases, cross-provider ceiling refusal, cross-account content-consent disclosure and write-conflict rejection despite a valid grant.
- Revocation while awaiting consent, connecting, preparing, submitting, streaming, retrying and in nested delegation. Cancel only dependent tasks, preserve uncertainty/partial history, and reject revoked grants and stale UI actions. Reuse existing cancellation/recovery tests.
- Provider tool execution still prompts/denies as configured; teammate discovery does not grant delegation authority. Agent-generated tool requests cannot grant or extend scope.

F5 scenarios:

1. With manual mode, delegate twice across two named accounts: approve once, then deny; verify no remembered grant.
2. Create A→B conversation authorization, repeat handoffs without Orpheus delegation prompts, and verify B→A and a different conversation still ask. Native tool approvals must remain independent.
3. Create a persistent workspace grant. Reload and start another conversation in the same workspace; verify the grant applies without automatic task replay. A different workspace/account/agent must not match.
4. Revoke during a long delegated task or pending consent. Verify the dependent child/descendants stop, unrelated turns continue, partial results remain, and retry needs fresh authorization. Exercise unconfirmed interruption without releasing writer protection.
5. Change account binding, instructions, model or permissions; verify visible invalidation, including after reverting the change. Recheck supported Copilot→Codex collaboration and fail-closed restricted Codex→Copilot behavior with a grant present.

## Agent-led collaboration planning — approved and implemented (2026-12-16)

Status: approved and implemented; automated checks pass, live F5 acceptance remains open. Scope is structured plan creation, persistence, visualization and approval only, per the user's explicit decision — no auto-dispatch, no new workflow engine.

### Findings that informed implementation

- No prior "plan", "objective", "workflow" or "coordinator" concept existed anywhere in the codebase: this is net-new, not a refactor of something partial.
- `docs/architecture.md` already set the precedent for this exact judgment call (Task folded into `sessions`'s state rather than a new module, promoted only once lifecycle complexity outgrows "a field on session state"). A collaboration plan is one step further (a small task graph plus its own approval workflow) but still session-scoped with no independent query need, so it follows the same precedent: `Session.plans?: CollaborationPlan[]`, not a new top-level store/module.
- `Orchestration.previewDelegation` already computes everything needed to classify a suggested assignee (decision allow/ask/deny, cross-account flag, ceiling, connection hint) — reused per task rather than duplicated.

### Approved scope and policy semantics

1. Any eligible agent (same bar as existing delegation: connected account, not globally denied) may call a new `propose_plan` MCP tool with an objective and a list of tasks (local id, description, acceptance criteria, an optional suggested-assignee alias, optional dependencies on other task ids in the same plan). No fixed "coordinator" role is introduced.
2. A suggested assignee alias is resolved to an immutable agent id at proposal/edit time and persisted as such; the alias is kept only as a display/input convenience, never re-derived as authoritative (an agent rename never retroactively changes what was assigned).
3. Plan structure is validated and rejected (never silently corrected) on: duplicate task ids, empty required fields, a self-dependency, a dependency referencing an unknown task id, or a dependency cycle.
4. A plan carries a `revision` counter. Editing or deciding a plan requires the caller's last-seen revision to still match (optimistic concurrency); a mismatch is rejected with a clear error rather than silently overwriting a concurrent edit or decision.
5. Plan decisions (approve/reject) and edits are reachable only from the chat webview's host-validated messages, never from an MCP tool, a dynamic tool call, or any agent-facing surface — mirroring the existing rule that delegation grants have no agent-facing API.
6. Approving a plan creates no `SessionTask`, acquires no delegation grant, and starts no provider turn. It only flips `CollaborationPlan.status`. Each task is still delegated individually, afterward, through the unchanged `delegate_task`/manual Delegation-tab path, so existing delegation authorization (including its grant-matching that avoids repeated consent), permission-ceiling narrowing, and repository-write-conflict protection apply unchanged and automatically the moment that happens.
7. Approval revalidates plan structure and every assignment against current configuration before committing; it is refused (not silently dropped) if a suggested assignee's agent record no longer exists. Rejection does not revalidate assignments and remains available even when delegation is globally disabled, so a stale pending plan is never stuck.
8. A read-only, session-scoped `get_plan` MCP tool lets the proposing (or any same-session) agent retrieve a plan's current objective, tasks (including user edits), and status — the only way an agent observes the outcome of its own proposal, since decisions are never pushed to it.

### Implementation

1. **Types and persistence.** `PlanTask`/`CollaborationPlan` added to `src/sessions/sessions.types.ts`; `Session.plans?: CollaborationPlan[]`. `SessionStore` gained `proposePlan`/`getPlan`/`updatePlan`/`decidePlan`, all routed through the existing per-session `mutate()` lock — no new storage class, no new `beforeSecurityChange` wiring (plans carry no credential/permission authority of their own).
2. **Validation and cross-entity resolution.** `Orchestration` gained `resolvePlanTasks` (private: structural validation plus alias→id resolution via the existing `agents.resolve`), `proposePlan`, `updatePlanTasks`, `decidePlan`, and `previewPlan` (public, read-only: per-task assignee classification — `unassigned`/`unknownAgent`/`self`/`eligible`/`requiresAuthorization`/`unavailable` — built entirely by calling the existing `previewDelegation` per suggested assignee, never a second authorization code path). `proposePlan`/`updatePlanTasks`/approving all gate on the existing `delegationEnabled` hook; rejecting never does.
3. **MCP surface.** `propose_plan` and `get_plan` added to `ORPHEUS_MCP_TOOLS` and `handleOrpheusMcpToolCall` in `src/providers/mcp/orpheusMcpTools.ts` — thin adapters onto the `Orchestration` methods above, exactly like `list_teammates`/`delegate_task` already are. `get_plan` is strictly session-scoped (never searches another session's plans). Both tool names (bare and `orpheus-`-prefixed) were added to Copilot's exact permission allowlist (`copilotAdapter.ts`) and to the Copilot MCP server's registered tool list (`extension.ts`) — never a broadened "allow unknown tool" rule. Codex needed no equivalent change: its MCP tool roster is discovered generically from `ORPHEUS_MCP_TOOLS` with no Orpheus-side name allowlist.
4. **Chat UI.** `ChatRenderState` gained `plans`/`planPreview`/`planPreviewToken` (the latter two following the existing token-echo pattern already used by the management panel's `delegationPreview`, so a superseded preview request is discarded client-side rather than racing). `WebviewMessage` gained `previewPlan`/`decidePlan`/`editPlan`, handled in `chatViewProvider.ts` by calling the `Orchestration` methods and re-posting state; a session mismatch is refused via the existing error-surfacing path, never silently. The webview (`media/chat.js`) renders a plan panel (`#plan-panel`, placed like the existing prompt-queue panel) with Approve/Reject/Edit controls, reusing `.approval`-style buttons; inline edit drafts are preserved across unrelated streaming re-renders by caching the live editor DOM node per plan id and short-circuiting re-render via a signature check, the same mechanism already proven for queued-prompt inline editing.

### Security boundary

No agent-facing interface may approve, reject, or edit a plan; only the chat webview's host-validated messages can, and the host revalidates every id/alias/revision/status transition server-side. Approving a plan is inert with respect to execution: it mutates only `CollaborationPlan.status`, never creates a `SessionTask`, acquires a grant, or starts a turn, so none of the existing delegation-authorization, permission-ceiling, or repository-write-conflict guarantees are bypassed, narrowed, or duplicated by this feature — they simply apply again, unchanged, the moment a plan's task is later delegated by hand.

### Regression and F5 acceptance

Automated coverage added: plan proposal resolving/persisting an immutable assignee id independent of later alias renames; rejection of an unknown assignee alias, duplicate task ids, empty fields, self-dependency, unknown dependency references, and dependency cycles; delegation-disabled blocking propose/edit/approve while rejection remains available; approval revalidation blocking on a removed assignee agent without mutating the plan, while rejection still succeeds; approval creating no task/turn/active-agent state; `previewPlan` correctly classifying unassigned/self/unknown/authorization-pending/unavailable assignees; stale-revision rejection on both edit and decide; plan persistence surviving a simulated restart; the MCP tool pair's read/write annotations, session-scoping, and malformed-input rejection; and the chat-view message handlers' session-identity checks and revision enforcement.

F5 scenarios (open):

1. From a real connected agent, call `propose_plan` with a multi-task objective referencing a valid teammate alias. Verify the plan appears as a pending card in the chat view with accurate per-task assignee status (not just "assigned").
2. Edit the plan's objective and a task's description/assignee/dependencies inline; verify the save succeeds and the agent's `get_plan` call reflects the edit. Attempt a decision against the pre-edit revision and verify it is refused with a clear message.
3. Approve the plan. Verify no task, thread, or delegation grant was created, and then separately delegate one of its tasks by hand through the existing Delegation tab/`delegate_task`, verifying existing authorization/ceiling/write-protection behavior is unaffected.
4. Reject a different pending plan and verify `get_plan` reflects the rejection with its reason to the proposing agent. Remove a suggested assignee's agent after proposal and verify approval is refused while rejection still succeeds.
5. Confirm Copilot can call `propose_plan`/`get_plan` without a managed-approval prompt (same allowlist as `list_teammates`/`delegate_task`), and that an unrelated/unknown tool name remains denied.

## Plan cancellation — approved and implemented (2026-12-18)

Adds `cancelled` as a fourth plan status, reachable only from `approved`. `SessionStore.cancelPlan` (user-only, no MCP/agent path, no `Orchestration` involvement — mirrors `setPlanDismissed`) requires the caller's last-seen revision and records `cancelledAt`/`cancellationReason` separately from the original `decidedAt`/`decisionReason`, so the approval decision is preserved, not overwritten. The chat webview requires native modal confirmation (same pattern as `deleteSession`) before sending `cancelPlan`; a cancelled plan auto-collapses in the panel exactly like a fresh decision does, and can be dismissed/reopened like any other decided plan. `get_plan` reports `cancelled` with its reason and a note that it can no longer be approved or executed. No delegation grant is touched and no unrelated execution is affected; no plan-to-task linkage exists yet to cancel a running/queued task, so none is — this is the documented extension point for that later.

Regression coverage: `SessionStore.cancelPlan` invalid-transition/stale-revision/restart-survival, `Orchestration.decidePlan` refusing a cancelled plan, `get_plan` reporting cancellation, the chat host's confirm/decline/wrong-session handling, and `media/chat.js` presentation (Cancel action only on approved plans, auto-collapse, dismissed-list label).

## Experimental Claude CLI adapter — approved offline scope (2026-12-17)

The original [offline plan](research.md#claude-adapter-plan) was completed with fake CLI tests and explicit provider routing. The subsequent approved [native preparation](research.md#claude-native-f5) reuses that adapter with guarded real subprocess launch, executable/version detection, a user-level custom path, native terminal authentication, independent account directories and the existing per-session MCP bridge. Production includes Orpheus's own adapter code, never the proprietary runtime or Anthropic SDK. Authentication and prompt launches remain blocked by an unset source-controlled authorization reference, regardless of development mode or settings. Version-only diagnostics can run before clearance. Native mode requires confirmation on each turn and advertises no filesystem/network confinement; restrictive ceilings and workspace-free execution remain refused. No API-key route or enablement setting is added. See T135–T145 and DEVELOPMENT.md; all native F5 acceptance remains open.

## Public preview P0 ownership amendment — approved 2026-12-19

Status: superseded on 2026-12-20. The global ownership integration was selectively
reverted to restore development activation. The entries below are historical;
credential-filter improvements remain. Multi-window concurrency is unresolved.
See [DEVELOPMENT](../../DEVELOPMENT.md) for current behavior. No coordination
implementation or P1 work is authorized in the restoration task.

The original single-window scope is now enforced per shared global-storage
folder. Acquisition precedes recovery, state services and provider initialization.
Inactive windows expose only an explanation. Atomic append-only reservations use
native boot identity and a clean-release marker; no PID or timeout permits takeover.
Shutdown fences late writes and drains admitted persistence operations. Existing
single-owner session/grant serialization, admission and writer checks remain.

The owner explicitly approved crash recovery only after a verified OS restart.
Provider descendant cleanup is not proved by existing shutdown APIs, so any
possibly started runtime withholds clean release. Native checks/login can trigger
this conservative rule. See [P0 acceptance](research.md#public-preview-p0).

Credential environment corrections are provider-local. Preserve native auth,
explicit account paths, billing safeguards, permission intersections and lazy
connection. Discovery visibility, transport instructions, CI and package work
remain outside this milestone; P1 requires review of P0 results first.

### P0 graceful cleanup clarification — 2026-12-19

Routine native status/quota/login and verified provider shutdown release ownership
without an OS restart. Deactivation cancels/drains admitted operations and awaits
terminal, adapter and MCP cleanup before clean release. Only an unexpected host
crash or genuinely uncertain/rejected cleanup retains the boot-epoch reservation.
The previous unconditional runtime-start rule is superseded; no timeout/PID-based
recovery, credential or delegation relaxation is introduced.

## Single active extension host — accepted 2026-12-20

The owner approved an extension-wide exclusion gate, warning/retry and crash
recovery. Before constructing state services or running recovery, canonicalize
`globalStorageUri` and acquire an exclusive IPv4 loopback listener. Map the real
storage path (case folded on Windows/macOS) to one fixed port in 49152–65535 with
SHA-256. A collision or foreign listener blocks activation; never choose a fallback
port. No application data is exchanged. No dependencies or data migration.

Hold the listener for the entire extension-host process lifetime, including after
`deactivate`: disposing providers does not prove that all pending callbacks have
finished. Closing/reloading the owning VS Code window ends that process and the
OS releases the listener, including after a crash. Blocked windows register only
an explanatory view and commands that offer Retry (reload this window). Legacy
boot-epoch reservations remain unused. This supersedes their OS-restart recovery
policy for extension-host exclusion only.

Scope is cooperating hosts sharing a local storage directory and network namespace.
This prevents concurrent live Orpheus hosts; it does not prove provider-descendant
cleanup, cross-process SecretStorage completion, or transactional crash recovery.
Hosted Windows/macOS and real VS Code two-window acceptance remain required.

## Copilot permission prompt correction — accepted 2026-12-21

Route Copilot SDK permission callbacks to the existing inline approval registry
and native picker fallback. Bind the SDK invocation session ID to the account's
saved provider thread; require a trusted workspace and known workspace session.
Show the exact request, command/diff and runtime warnings. Offer Approve once and
Deny, plus explicit command-identifier or file-write session scopes when the SDK
advertises them. Managed requests and sandbox escalation get no remembered approval.
Enable the Copilot composer selector for manual, assisted and allow-all modes in
the selected conversation; confirm allow-all and reapply modes on subsequent
create/resume. Do not expose Codex sandbox tiers or its independent approval-policy
selector as Copilot guarantees. Preserve managed restrictions and the existing narrow
Orpheus MCP allowlist. Cancelled or completed turns must not accept a late approval.

### Discussion round

Accepted for manual return: persist the original agent, account and provider thread with the review task. Recheck the thread when sending and dispatching. Keep both turns separate from steering. Bind the return to its completed attempt. Reuse normal user submissions, threads and runtime permissions. Prefer explicitly marked final text for the editable quote. Preserve manual quoting for unclassified text. Never include activity records. Automatic return remains deferred pending evidence of enforceable tool isolation and authorization on both legs.

### Claude file permissions (accepted)

Keep Claude in default native mode. Answer individual stdio requests using an explicit decision or a matching user grant for the same account, agent, runtime configuration, canonical workspace and file tool. Conversation grants live in memory with the conversation ID. Save workspace grants separately in SecretStorage. Recheck paths on each request. This checks permission requests and provides no OS sandbox or protection against simultaneous filesystem replacement.

## Local repository sets

Use a native folder picker and confirmed session snapshot. Validate canonical roots, invalidate threads and grants on reconfiguration, and lock all writable roots together. Use named Codex filesystem profiles for mixed access. Reject unsupported runtimes and out-of-scope escalation. Keep the existing agent permission ceiling.

## Accepted decision for prompted access

Match literal Git roots in user text only. Use conversation assignments for conversation approval. Bind one-turn access to a queued task and its delegated work in memory. Keep persistent grants in SecretStorage, activated only for explicitly referenced roots. Check grants again before dispatch. Isolate scoped provider threads and retain native sandbox enforcement.

### Windows repository permissions (accepted design)

Use the pinned elevated native sandbox for Windows drive paths. Require explicit selection in the repository approval dialog with a broader-read warning. Deny unassigned attached roots and protected paths. Restrict writes to assigned writable roots with metadata exceptions. Bind thread reuse to both assigned and excluded paths. Keep the default-deny read profile on Linux, including WSL, and macOS. Never fall back to unrestricted execution.

### Pending Codex questions (accepted design)

Route item/tool/requestUserInput through the originating turn, independently of native approvals. Keep the question and draft answers in memory. Users may preview a question or batch and send it to eligible reviewers via existing, authorized delegation. Require a human decision for each answer. Never forward secret questions or resolve permission requests through consultation. Abort pending UI work on turn termination.

Use the optional `/plan` prefix for direct Codex turns that need blocking questions. Set read-only permissions and disable approval escalation for that turn. Explicitly restore default collaboration mode on ordinary turns so planning cannot persist on a reused thread.

### Task takeover (accepted design)

Keep the stopped task and create a linked continuation on another account or alias. Manual takeover starts a user-reviewed prompt with explicit confirmation of the recipient's permissions. Automatic fallback is opt-in per conversation or workspace, for provider-reported quota and availability errors only. Apply delegation authorization and permission ceilings, require fresh approval for broader access, and never retry actions with an unconfirmed stop. Bind automatic routing to current identities, workspace and permissions. Do not copy native thread references, attachments, raw tool logs or hidden model state. Exclude plans, delegated work and scoped repository turns. Preserve the source queue.

## Accepted — universal runtime migration

Build one desktop VSIX without native provider packages. Keep native dependencies for
development tests. Resolve the host OS and architecture at runtime. Use a separate Node
worker for direct npm downloads because the extension host stalled on registry requests.
Verify the pinned SHA-512 before extracting the full package with system tar to private
staging. Promote only complete installations into versioned global storage. Share installs
per provider, never account homes. Keep native authentication and explicit local paths.
Do not start a download during a passive Claude status check. Publication remains frozen.

## Workspace chats — accepted 2026-12-29

Supersede profile-wide exclusion. Use a canonical folder or workspace file identity under profile storage and retain the process-lifetime listener per workspace. Empty windows share one general scope. Serialize shared account and agent edits with a short profile lock. Separate provider sign-ins from workspace permission keys. Import legacy folder history once by its saved primary path and keep unbound history in the general scope.

Accepted writer coordination. Keep same-host delegation rules and check other hosts' active write roots under a short profile lock. A live listener backs each reservation. Remove stale records only after exclusive reacquisition. Retain the reservation if provider interruption is unconfirmed.

### Native continuation (accepted)

Reuse Codex RPCs and Copilot callbacks. Keep the existing Claude tool approval and scoped file grants. Pause the execution budget of the task and waiting ancestors while approval is pending. Preserve conversation-only restrictions, provider policy and delegation ceilings. Never infer authorization from generated text.

### All-workspace history (accepted)

Read summaries on opening History. Resolve the opaque History row in the host. For direct replies, acquire the owner lock before opening workspace services, then route the sidebar to that owner. Keep locks until host exit. Scope drafts and stale message checks by workspace and session. After confirmation, acquire exclusive ownership of the target workspace and verify the snapshot before writing. Reject stale entries and release temporary edit locks after the edit. Keep execution commands, provider threads, attachment paths and approvals local to their owner. Exclude legacy backups after the owning workspace has imported them. Bind continuation to the owning workspace identifier and session ID. Record the original local folder or saved workspace file on activation. For older conversations, use the working folder only if its canonical workspace identifier matches.

### Personal skill discovery (accepted; supersedes bundled engineering skills)

Read personal installations from the existing Codex and shared agent skill directories. Remove the extension catalog and bundled engineering skill resources. Reject those resources during package verification. Preserve personal skill precedence and digest verification for preview and send.

### Add selected text to chat (accepted)

Use the webview selection range to position one themed button within the viewport. Keep selections tied to their workspace and session. Store full selections alongside the existing composer draft and show collapsed, editable quote cards with CSS ellipsis. Include their Markdown quote blocks in normal submission without a new host message or provider behavior. Compare quote snapshots before clearing an acknowledged draft.
