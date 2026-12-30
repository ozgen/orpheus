**Feature Branch**: `001-orpheus-foundation`

Current authority: the existing four-provider implementation and documented capability restrictions remain in force. The 2026-12-29 workspace decision supersedes earlier window restrictions. Historical amendments below retain their original scope; verification tasks remain open unless supported by recorded acceptance. See [current status](../../DEVELOPMENT.md) and [consolidated evidence](research.md).

**Created**: 2026-12-13
**Status**: Draft
**Input**: User description: "Establish the foundation of Orpheus, a free, open-source, local-first AI agent orchestration extension for VS Code that lets developers build customizable AI engineering teams using their existing authorized AI accounts and subscriptions (initially OpenAI Codex, Claude Code, GitHub Copilot)."

Written by hand in this discovery phase, in GitHub Spec Kit's spec-template shape, so it can be dropped into Spec Kit's workflow later without rework if the CLI is adopted.

## User Scenarios & Testing _(mandatory)_

### User Story 1: Configure one agent on one account and talk to it (Priority: P1)

A developer with one Codex account configures a single Orpheus agent (alias, instructions, model) bound to that account, opens Orpheus's chat view, and has a working conversation with streaming responses.

**Why this priority**: this is the smallest end-to-end slice that proves the core architectural bet (Orpheus can supervise a provider process and present a usable chat surface) without any multi-agent or multi-provider complexity. Nothing else in the product is possible if this doesn't work.

**Independent Test**: can be fully implemented, tested, and demoed alone: one provider, one account, one agent, one session, no delegation.

**Acceptance Scenarios**:

1. **Given** a developer has signed in to Codex via its own sanctioned auth flow and configured one Orpheus agent alias bound to that account, **When** they send a prompt in Orpheus's chat view, **Then** they see a streamed response attributed to that agent, and the underlying Codex account's own usage reflects the request.
2. **Given** an active conversation, **When** the developer closes and reopens VS Code, **Then** the session and its history are still present and resumable.
3. **Given** an active conversation, **When** the developer cancels an in-flight response, **Then** execution stops and the session remains usable for a new prompt.

### User Story 2: Two logical agents, one account, one session (Priority: P2)

The same developer configures a second agent alias (e.g. a "reviewer" persona) bound to the _same_ Codex account, and addresses each by its alias within one session.

**Why this priority**: validates the agent/account separation that is central to the product's value proposition and was confirmed in research to have no provider-native equivalent: it is Orpheus's own logic to get right.

**Independent Test**: depends on Story 1's chat surface, but is independently demoable once it exists: two aliases, one account, no second provider needed.

**Acceptance Scenarios**:

1. **Given** two agent aliases bound to the same account, **When** the developer mentions each alias in turn, **Then** each responds with its own configured instructions/responsibilities while both requests draw on the same account's usage allowance.
2. **Given** both aliases are active in one session, **When** the developer inspects the session, **Then** the brief's required per-session state (participating agents, provider thread references) is visibly present and distinguishes the two.

### User Story 3: Basic delegation between two agents (Priority: P3)

**Rescoped from the original "across two providers" framing** per the resolved FR-008 decision below: Claude is deferred past this MVP, so this story proves delegation and permission re-evaluation using two Codex-bound agents on the same account (e.g. `@cox` and `@coxreviewer`, both already introduced in Story 2) rather than requiring a second provider. Cross-provider delegation (the original framing) becomes a Phase 2 follow-on story once a second provider adapter exists; see `docs/roadmap.md`.

The developer, with the two agent aliases from Story 2 already configured, manually delegates a task from one to the other within a session.

**Why this priority**: this is the first place the delegation/permission-reevaluation requirement (`docs/architecture.md`, `docs/security.md`) actually has to exist, not just be designed: it does not require a second provider to prove.

**Independent Test**: depends on Stories 1 to 2's infrastructure but is a distinct, independently demoable capability: manual delegation only, no automatic routing, no second provider.

**Acceptance Scenarios**:

1. **Given** an active session with two Codex-bound agent aliases (from Story 2), **When** the developer explicitly delegates a task from one alias to the other (e.g. `@cox ... ask @coxreviewer to review it`), **Then** the receiving alias gets task-relevant context (not the full raw transcript verbatim) and responds within the same session.
2. **Given** the receiving agent's permission mode differs from the delegating agent's, **When** a delegated action requires approval, **Then** the approval is evaluated under the _receiving_ agent's configured permission mode and all applicable global/workspace/account/session/provider/task restrictions, never inherited or loosened from the delegating agent's state.
3. **Given** `orpheus.delegationEnabled` is set to `false` at User level, **When** any agent attempts to delegate (manually or via the `delegate_to_agent` tool), **Then** the delegation is rejected with a clear error and each agent's own direct conversation continues to work normally; an untrusted or trusted repository's workspace/folder settings MUST NOT be able to re-enable delegation (the setting is `scope: application`, User-level only).
4. **Given** a directed pair has no matching user-created grant, **When** delegation targets it, **Then** manual approval is required regardless of participation, discovery or legacy Allow. One-off approval never creates persistent trust.
5. **Given** agents use different accounts, **When** the user grants conversation or workspace authorization, **Then** confirmation names both accounts and future task-content scope. Only the explicit directed edges bypass repeated delegation consent; native approvals and inherited security restrictions remain enforced.
6. **Given** a delegation chain of two hops (agent A delegates to agent B, which delegates to agent C), **When** C's task executes, **Then** its effective permission (sandbox mode, approval policy, and network access evaluated together, not as independently-ranked scalars) is clamped to no more than the most restrictive of A's original ceiling, B's own configuration, and C's own configuration — never merely C's or B's alone.

### Edge Cases

- What happens when the bound account's provider reports a rate-limit/quota error mid-response (documented reactive signal for Claude; documented proactive read for Codex/Copilot)?
- What happens when a provider's CLI/SDK process crashes or is not installed/authenticated when an agent bound to it is addressed?
- What happens when two aliases bound to the same account are both actively running turns concurrently (relevant per the Copilot SDK's documented "concurrent access to the same session is undefined" constraint)?
- What happens when a delegated task's context, if transferred verbatim, would exceed the receiving provider's context/compaction behavior?

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: System MUST let a user configure at least one Orpheus agent (alias, bound account, provider, custom instructions, model/reasoning where the provider supports it) without requiring any new subscription or API key beyond what the user already holds for that provider.
- **FR-002 (resolved)**: System MUST support at least the Codex provider end-to-end for the MVP (programmatic prompt submission, streaming, session resume, cancellation), per the provider-capabilities findings. **Integration mechanism**: `@openai/codex` npm package (pinned) for platform-specific binary distribution, with Orpheus's own JSON-RPC client talking directly to `codex app-server` (Option A, `docs/technical-feasibility.md` §"Codex integration mechanism"), not a global CLI install, not `@openai/codex-sdk`, not a custom binary downloader.
- **FR-003**: Users MUST be able to address a configured agent by its alias in the chat view and receive a response attributed to that agent.
- **FR-004**: System MUST persist each chat view as an independent session (history, participating agents, provider thread references) that survives a VS Code restart.
- **FR-005**: System MUST support multiple agent aliases bound to the same provider account within one session, without the provider needing any native multi-identity feature.
- **FR-006**: System MUST support manual delegation of a task from one agent to another within a session, sharing only task-relevant context rather than the full raw transcript.
- **FR-007**: System MUST re-evaluate permissions for a delegated action against the receiving agent's configured permission mode **together with** any applicable global, workspace, account, session, provider, and task-level restrictions, taking the most restrictive applicable outcome: an agent MUST NOT approve its own permission request or grant permissions to another agent, and delegation MUST NOT escalate a permission beyond what the receiving agent would independently have (per the constitution's Principle III). Concretely, per layer:
  - **Global**: a user-level, workspace-immune (`scope: application`) setting can disable all delegation; direct (non-delegated) agent operation is unaffected.
  - **Workspace**: a delegated task always inherits the originating session's own workspace and re-runs the session's workspace-trust check; it can never target a different repository or bypass trust.
  - **Account**: cross-account content sharing requires informed one-off approval or a matching user-created directed grant. Grant confirmation names both accounts and the scope of future task-relevant transfers; no account-wide or transitive authority is implied.
  - **Session**: manual approval is the default unless an explicit directed conversation or exact-workspace grant matches immutable agent/account/provider identities and reviewed security policy. Participation, discovery and legacy receiver-wide Allow do not supply authority. Conversation grants bind the persisted session ID; persistent grants remain workspace-scoped. No existing participants or approvals are migrated into trust. Users may batch-select teammates and explicitly authorize reverse directions without authorizing selected teammates to each other.
  - **Provider**: delegation is rejected when the receiving agent's provider account is not connected or the receiving agent is globally denied, checked identically for both manual and agent-initiated delegation; native provider approvals/permissions are never bypassed.
  - **Task**: the receiving agent's effective sandbox mode, approval policy, and network access are clamped jointly (not as independently-ranked scalars) to no more than the delegating task's own effective permission ceiling, and this ceiling propagates through nested delegation chains against the chain's original ceiling, not merely the immediate parent's.
  - **Combination**: an explicit denial at any layer is final; an allow/ask outcome at one layer never relaxes a restriction imposed at another.
  - **Lifecycle**: authoritative grants reside in SecretStorage, separately from editable session history. Revalidate immediately before dispatch. Revocation invalidates pending approvals and stops dependent delegated tasks and descendants while preserving partial history and uncertain-outcome recovery. Queued work and retries must reauthorize. Security changes invalidate affected grants before mutation; agents cannot create or extend grants. SecretStorage is not complete protection against unrestricted local execution.
- **FR-008 (accepted for private beta, 2026-12-28)**: Enable the original user-installed Claude Code CLI in trusted VS Code production and development hosts. The maintainer confirmed the Commercial Terms prerequisite under [Anthropic's hosting conditions](https://code.claude.com/docs/en/legal-and-compliance). Do not bundle or modify Claude Code, mediate credentials or usage, or change native sign-in choices. Public publication is a separate decision. Local Claude account creation, executable/version validation, independent directories, native runtime authentication/status, rename, reauthentication, removal and agent configuration continue to work independently from inference readiness. Runtime, authentication, inference readiness and delegation remain separate states with specific reasons; account-management acceptance (creating, configuring or authenticating an account) MUST NOT by itself imply inference readiness — inference readiness is derived separately from actual runtime, authentication and supported host state (resolved; see T151). Reuse the existing adapter for the original user-installed CLI, native authentication choices, independent account directories, UUID sessions, streaming, explicit resume and cancellation. Detect PATH and standard native installation locations, including `~/.local/bin/claude`; permit an application-scoped custom executable, never a workspace override. Retain installation symlinks, validate executable/version before connection and provide a version-only diagnostic command with clear resolution errors. Native mode has no filesystem/network confinement and MUST require user confirmation before opening the native interactive runtime and before every direct, resumed or delegated turn (persistable per-account/workspace via `NativeExecutionAuthorization`, auto-invalidated on any executable/version/authMethod/configDirectory change). Workspace-free execution and restrictive inherited ceilings MUST fail closed; existing delegation authorization, MCP identity binding and writer reservations remain authoritative. Unsupported capabilities MUST remain disabled. No custom OAuth, credential extraction, binary/SDK bundling or mandatory API keys/costs. Automated tests MUST use fixture runtimes; live F5 account-management and inference were both confirmed by the maintainer (T150-T153). Reauthentication invalidates existing delegation authority and provider thread references. Removal MUST state that native authentication state is retained. Unsupported providers MUST NOT fall back to Codex or Copilot. [Native preparation and acceptance](research.md#claude-native-f5). Codex and Copilot retain their existing functionality and restrictions.
- **FR-009**: System MUST surface a clear, non-silent error when a bound provider's process is unavailable (not installed, not authenticated, or crashed) rather than failing silently or inventing a response.
- **FR-010**: System MUST reuse each provider's native context-compaction mechanism rather than re-implementing compaction per provider, for both automatic (provider-default) and explicit, user-triggered compaction. Where a provider exposes a native per-conversation compaction command, users MUST be able to invoke it for a single selected agent's own provider thread, without a custom summarization mechanism, without additional model calls, without affecting any other agent's thread, and without altering Orpheus's own persisted/displayed history. The system MUST NOT fabricate token-usage, context-size, or quota-recovery information, and context-window usage MUST NOT be conflated with provider account/subscription quota (FR-012) or with provider-reported lifetime/billing usage. Provider-native automatic compaction remains the default and MUST NOT be duplicated by an Orpheus-side scheduler or length-based heuristic; where a provider exposes a reliable, documented configuration surface for its own automatic-compaction threshold, a later increment MAY expose it as a setting that writes through to that same provider mechanism. **(Added 2026-12-15)** Where a provider reports the completion of its own automatic compaction as a discrete event, that event MUST be surfaced through the same activity mechanism already used for other provider activity, reported as complete only once the provider itself confirms completion (never on a merely-started signal), and MUST NOT be distinguished from user-triggered compaction unless the protocol supplies a reliable, non-timing-based way to do so.
- **FR-011**: System MUST let a user explicitly retry a failed, interrupted, or timed-out task without losing that task's prior partial results or failure reasons, and MUST persist, at meaningful lifecycle transitions (not per streamed token), the minimum checkpoint data needed to do so: task identity/objective, parent task and session identity, assigned agent and provider thread reference, the authorized workspace, completed work/partial results, last known status, and (for a delegated task) its effective permission ceiling and delegation provenance. Retry MUST re-validate every applicable authorization layer (FR-007) against current state and MUST NOT grant the retried task more permission than either its original ceiling or its current configuration allows, whichever is more restrictive. System MUST NOT automatically retry a task unless the provider protocol can positively confirm the request was never dispatched or never began executing; where no such confirmation exists (the case for Codex today), only explicit, user-triggered retry is supported, and this limitation MUST be documented rather than approximated. System MUST NOT automatically resubmit an interrupted task on restart (restart recovery marks it interrupted and stops there). Cancelling one task MUST NOT affect an unrelated task running for a different agent or session.
- **FR-012**: The Accounts management page MUST display provider-reported quota independently per account, shared by all agents using that account. Display all reported rolling windows and spend-control limits with their remaining percentages and reset timestamps; absent values remain unavailable. Reads must be coalesced per account, with explicit refresh and provider quota notifications instead of periodic polling. Retained values are stale after a failed refresh, lost connection or elapsed reported reset; a reset alone never proves quota recovery. Distinguish stale, unavailable and exhausted limits without estimating usage. This increment MUST NOT add automatic switching, scheduling, new providers or inference for quota discovery. SIWC quotas MUST remain unavailable until a documented source is verified; native observations MUST NOT be substituted for SIWC accounts.
- **FR-013 (native restoration approved 2026-12-20; SIWC temporarily disabled 2026-12-22)**: Adding a Codex account MUST offer SIWC or native Codex authentication. Missing authentication metadata means SIWC; existing accounts MUST NOT migrate. Native login uses the pinned runtime's documented account endpoints, with Codex-managed persistence/refresh in an isolated home per account. Reauthentication MUST validate the same user and workspace before replacing credentials. Provider shutdown retains authentication; explicit sign-out removes credentials but retains the account; removal deletes the account. Sandboxed agent tools MUST be denied access to native credential storage. Full access remains available only after an explicit credential-exposure confirmation. Existing quota, MCP, delegation, authorization and session paths remain shared. **The temporary native-authentication block from 2026-12-15 is superseded by the approved 2026-12-20 repair:** retain the selected `default_permissions` alongside custom profiles so native configuration reloads remain valid. Preserve all credential isolation and identity checks. Offer native login explicitly alongside SIWC, with no silent fallback or migration. Verify native routing and credential denial against the real pinned binary with synthetic fixtures; real browser/F5 acceptance remains open. **Amendment (2026-12-22):** SIWC is temporarily disabled for _new_ connections — a product decision (`src/providers/codex/codexAccess.ts`'s `SIWC_AUTHENTICATION_ENABLED`), not a provider restriction, and the SIWC implementation itself (`codexAuth.ts`) is untouched and reactivatable by flipping that one flag. New-account creation offers only Native Codex and skips the method picker entirely rather than showing a single-option dialog. An existing SIWC account is never silently migrated, deleted, or blocked from loading: it is shown as requiring migration, keeps its stored credential untouched, and continues to fail closed with a specific reason for any new connection/reconnection/token-refresh attempt (`SIWC_DISABLED_REASON`) until the user explicitly reauthenticates it — reauthenticating a disabled-SIWC account now performs a fresh Native Codex sign-in and moves that same account record (same id, label, agent assignments, history) to native in place, rather than refreshing SIWC tokens; this is the one explicit, user-initiated exception to "existing accounts MUST NOT migrate" above, and it still never happens silently. A migrated account's Codex-side provider threads cannot be resumed afterward (the SIWC and native codexHome directories are disjoint, and Codex's own thread state lives under whichever CODEX_HOME created it) — Orpheus clears the stale thread reference for every affected agent so the next turn starts a fresh thread instead of a failed resume; Orpheus's own displayed conversation history is unaffected, since it is stored independently of the provider's thread state. Multiple independently authenticated Native Codex accounts, and their isolation/inference/model-selection/usage-reporting/reauthentication/sign-out behavior, are unchanged by this amendment (already covered by `tests/integration/providers-codex/nativeAccounts.test.ts`).
- **FR-014 (added 2026-12-15)**: Where a provider reports per-thread context-window usage, System MUST track it independently per agent's own provider thread and session, MUST NOT aggregate it at the account level, and MUST NOT conflate it with subscription quota (FR-012) or with cumulative/lifetime token consumption reported separately by the provider. Only values the provider itself reports MAY be displayed; System MUST NOT estimate, fabricate, or derive context capacity, reserved overhead, or utilization from conversation length or any other local heuristic. Telemetry that no longer corresponds to the agent's current provider thread or configured model (following account reassignment, a new thread, or a model change) MUST be treated as unavailable, never shown as current. The chat composer MUST display a compact, accessible indicator of context usage for the currently selected agent, reusing existing styling, remaining compact at narrow sidebar widths; selecting it MUST show detail (token count, capacity and percentage where reliably available, and recency) without triggering compaction, and a separate, explicit action MUST be available to invoke the existing manual-compaction mechanism (FR-010), disabled while that agent has an active turn or compaction in progress; an in-progress composer draft MUST be preserved regardless of either action. Configurable automatic-compaction thresholds remain deferred past this increment.

- **FR-015**: Prompts MUST support persistent per-agent queues with preview, edit, removal, persisted reordering, pause/resume and restart recovery. Atomic claims MUST exclude conflicting tasks and reuse the original task ID. Queue-mode submissions MUST persist before dispatch; an eligible idle agent MUST dispatch immediately without user intervention. Recovery MUST NOT introduce pauses from completed or previously acknowledged terminal history. Existing explicit pauses remain enforced and visible. A per-item Run now action MUST atomically claim only that pending item as a normal turn, preserving pause state and task identity. A Move to front action MUST use pending-only persisted ordering. Failed or uncertain execution MUST preserve the prompt and pause further dispatch; retry MUST NOT silently resume it. Explicit user submissions to different idle agents MAY execute concurrently, scoped by session and immutable agent ID; same-thread execution MUST remain exclusive. Pause, failure and cancellation MUST remain agent-scoped. Unrelated overlapping repository writers MUST be excluded before provider submission; unrestricted writers conflict with all other writers. Writer reservations MUST remain held until completion or confirmed interruption. Existing authorization, permission ceilings, delegation consent and account-level quota sharing remain enforced.
- **FR-016**: Queues MUST render outside the composer border with intended-agent previews and inline editing. The composer MUST resize for multiline drafts and retain accessible configuration, context/Compact and distinct Send/Stop controls. Agent selection and configuration controls MUST retain focus, selection and open menus during streamed updates. Busy composers MUST offer distinct Queue and Steer submission actions with an application-level default. Steering MUST use native `turn/steer`, bound to immutable session/agent/task identity and the expected active turn, without cancellation or implicit queue fallback. Explicit Steer MUST reject when no compatible captured turn exists, without silently creating queued work. History labels accepted steering once with its target agent; failed steering preserves the draft. `/compact` remains a command before routing, and manual compaction/context telemetry remain unchanged.

- **FR-017**: Any pending prompt MAY be promoted to its same-session agent's compatible active turn using native steering. A persistent reservation MUST exclude concurrent dispatch and editing until acknowledgement. Acceptance MUST consume the pending item and record history once in one mutation. Confirmed rejection MUST preserve its queue position. Uncertain outcomes MUST remain preserved for explicit recovery and MUST NOT automatically execute. Other queued prompts and the active turn MUST remain unaffected.

- **FR-018 (added 2026-12-16)**: System MUST let any eligible agent (no fixed "coordinator" role; eligibility is the same bar as existing delegation: a connected, non-denying account) propose a structured, objective-specific collaboration plan through an MCP tool, naming an objective and a list of tasks (description, acceptance criteria, a suggested assignee as a preference never binding at dispatch time, and dependencies on other tasks in the same plan). Proposed/edited task lists MUST be rejected, not silently corrected, on a duplicate task id, an empty required field, a self-dependency, a dependency referencing an unknown task id, or a dependency cycle. A suggested assignee MUST be resolved from the supplied alias to an immutable agent id at proposal/edit time; the alias is a display/input convenience only and is never re-derived as authoritative. Plans MUST persist as part of the Orpheus session (independent of any provider's own native thread/conversation), survive a restart, and MUST be presented in the chat view for the user to inspect, edit (while pending), approve, or reject. Approving or rejecting a plan is a user-only decision: System MUST NOT expose any way for an agent, MCP tool, or dynamic tool call to approve, reject, or edit a plan. Approving a plan MUST NOT create a task, acquire a delegation grant, or start a provider turn; each plan task is still delegated individually, afterward, through the unchanged manual/MCP delegation path, so existing delegation authorization (avoiding repeated consent where a valid grant exists), permission-ceiling narrowing, and repository-write protection apply unchanged. Approving MUST revalidate plan structure and each assignment against current configuration, rejecting the approval (not silently dropping the assignment) if a suggested assignee's agent record no longer exists; rejecting a plan MUST remain available even when this revalidation would fail or when delegation is globally disabled, so a stale pending plan is never stuck. An edit or a decision MUST be rejected with a clear error if made against a plan revision other than the one last read (optimistic concurrency), rather than silently overwriting a concurrent change. The chat view's preview of each task's suggested assignee MUST distinguish a known agent (a configured agent record still exists) from one currently eligible for delegation, one that would require manual authorization, and one unavailable or behind an incompatible permission ceiling — never collapsing these into a single "assigned" state. This increment MUST NOT implement automatic/dependency-driven dispatch, parallel execution, replanning, bounded correction loops, intelligent agent selection, or coordinator handover; the data model MUST NOT be designed to foreclose them, but none of them are built now. Simple, single-step delegation MUST continue to work unchanged without ever requiring a plan. **(Added 2026-12-18)** An approved plan MUST be cancellable by the user only, with explicit confirmation, transitioning to a persisted `cancelled` status that preserves the plan, its tasks, and its original approval decision; a cancelled plan MUST NOT be approvable, rejectable, or re-cancellable, and `get_plan` MUST report it accurately. Cancellation MUST NOT revoke delegation grants or cancel unrelated agent executions, and MUST NOT itself cancel any already-dispatched task (no plan-to-task linkage exists yet); it is designed to extend to that once such linkage exists, not implemented now.

- **FR-019 (added 2026-12-19)**: System MUST let the user execute an approved plan sequentially, one task at a time, in dependency order, reusing existing orchestration, delegation authorization, task persistence and permission enforcement unchanged: a task assigned to the plan's proposer runs as a direct turn; any other task is delegated through the existing authorization path. Each task's prompt MUST include the plan's objective and the results of its completed prerequisites. The first task failure MUST stop the run; later tasks remain unexecuted. Ownership of the dispatched task MUST be established and persisted before any provider call, never discovered afterward from a mutable lookup, and cancellation MUST act only on that exact owned task, never an unrelated active task for the same agent, and MUST NOT cancel or revoke anything for an unrelated agent or session. System MUST support user-initiated start, pause, resume and cancellation; pause MUST take effect only after the in-flight task finishes. A restart MUST mark a mid-flight run `paused` and its in-flight task `interrupted`, never resuming automatically; resuming past an `interrupted` task MUST require explicit, natively-confirmed retry authorization naming that task. A `completed` or `cancelled` run MUST NOT be silently restarted. Previous attempts and partial results MUST be preserved, never overwritten, across a retry. An approved plan with a missing or invalid assignment MUST be editable (reverting it to `pending` for re-approval) rather than being permanently stuck. This increment MUST NOT implement parallel/concurrent dispatch, replanning, intelligent agent selection, or automatic coordinator handover.

### Key Entities

- **Provider**: a supported AI agent product (Codex, Claude Code, Copilot, extensible). Represents the integration adapter, not the account or the agent.
- **Account**: one authenticated credential for one provider, isolated per the provider's own documented mechanism (`CLAUDE_CONFIG_DIR`, app-server `ACCESS_TOKEN`/`auth.json`; for Copilot, one isolated `COPILOT_HOME` and one subprocess/SDK client per account, mirroring Codex's per-account process model, rather than the SDK's own in-process `account.list`/`setActive` — implemented in `src/providers/copilot/copilotAdapterRegistry.ts`, see `DEVELOPMENT.md`).
- **Agent**: a user-configured logical identity (alias, instructions, model/reasoning, permission policy) bound to exactly one account.
- **Session**: an Orpheus-level persistent unit holding conversation history, participating agents, provider thread references, task state, delegations, decisions, and checkpoints, per the product brief's full list.
- **Task**: a unit of work within a session, potentially delegated from one agent to another, retryable (explicitly, by the user) when failed/interrupted/timed-out, and checkpointed at lifecycle transitions with enough state (thread reference, workspace, permission ceiling, delegation provenance, prior attempts) to retry without losing recoverable progress.
- **Collaboration plan (added 2026-12-16)**: a structured, objective-specific proposal (objective, tasks with description/acceptance-criteria/suggested-assignee/dependencies) held on the session, independent of any provider's own thread/conversation. Distinct from a Task: proposing or approving a plan creates no Task and starts no provider turn; it is pure structure and a user decision, not execution. Reuses the session's existing persistence/revision-on-write pattern; carries its own `pending`/`approved`/`rejected` status, never conflated with a Task's execution status.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: A developer can go from "Codex account already signed in" to "first streamed response from a configured Orpheus agent" without creating any new provider credential.
- **SC-002**: A session's history and configuration survive a full VS Code restart with zero data loss, verified by closing and reopening the editor and finding the prior conversation intact.
- **SC-003**: Two agent aliases bound to one account can both be addressed within a single session, each visibly maintaining distinct instructions/responsibilities, with zero additional account sign-ins.
- **SC-004**: A manually delegated task's receiving agent operates under its own permission mode, demonstrated by at least one test case where the receiving agent's mode is stricter than the delegating agent's and the delegated action is correctly blocked/prompted rather than auto-approved.
- **SC-005**: No functional requirement above required inventing a capability, default, or usage number not found in `docs/provider-capabilities.md` or explicitly flagged there as unresolved.

## Assumptions

- **The MVP is Codex-only** (OpenAI's documented SIWC sanctioning makes it the lowest-friction, fully-sanctioned starting point). Claude native execution is now enabled in trusted installed and development hosts under FR-008, and no API-key implementation exists. Copilot is the Phase 2 provider (GitHub's ToS text has been retrieved and read — no blocker found for Orpheus's individual-subscriber target segment, `docs/provider-capabilities.md` §4a); Phase 1 (chat execution, account management, model/reasoning discovery, quota) is implemented, with Phase 1 execution confirmed by user F5 testing, cross-provider MCP subject to the Phase 2 constraints below, and steering/compaction still deferred.
- "Multiple logical agents per account" is accepted as purely an Orpheus-level concept for the MVP, not a provider-native feature, consistent with every provider's documented absence of such a primitive.
- Automatic/adaptive delegation (vs. the manual delegation in Story 3) is deferred past the MVP, consistent with the roadmap in `docs/roadmap.md`.
- Cross-provider delegation (the original framing of Story 3) is now the Phase 2 increment, subject to the fail-closed constraints below; this MVP's Story 3 proves the same delegation/permission mechanism using two same-provider agents instead.

### Phase 2 cross-provider MCP constraints

Codex and Copilot share Orpheus discovery, consent, delegation tasks and recovery. Copilot MCP connections bind thread identity at the host; tool arguments and provider metadata cannot override it. Discovery excludes authorization/security-ineligible receivers. Copilot receivers reject sandboxed/offline/stronger-approval ceilings; only explicitly unrestricted, network-enabled, approval-never ceilings are supported. Existing accounts are not migrated or relaxed. Positive Codex-to-Copilot live acceptance remains open because the existing Copilot UI does not expose that unrestricted tuple. Provider packaging and security blockers remain unresolved.

### Configurable delegation authorization — implemented, live acceptance open

FR-007 now uses explicit directed grants instead of participation-based automatic approval. The approved scope, invalidation rules and revocation behavior are in `plan.md`; automated and open F5 checks are recorded in `DEVELOPMENT.md`. Discovery, delegation consent and native execution permissions remain separate. Existing provider/security limitations remain enforced. No workflow engine, collaboration plans or automatic agent selection are included.

### Public preview execution ownership — approved 2026-12-19

Status: superseded on 2026-12-20. The global ownership integration was selectively
reverted to restore development activation. The entries below are historical;
credential-filter improvements remain. Multi-window concurrency is unresolved.
See [DEVELOPMENT](../../DEVELOPMENT.md) for current behavior. No coordination
implementation or P1 work is authorized in the restoration task.

One extension host owns each shared global-storage directory. Ownership must precede
recovery, provider initialization and state mutation. Other windows show inactivity
without initializing providers or modifying sessions, queues, accounts or grants.
Shutdown fences stale callbacks and drains admitted persistence operations before
clean release. No PID, heartbeat or timeout authorizes takeover. Crash or uncertain
provider-descendant cleanup blocks reuse until a verified OS restart. Native runtime
checks can retain ownership under this conservative policy. Simultaneous active
windows and cross-profile/remote-host coordination remain outside the preview scope.

### P0 graceful cleanup clarification — 2026-12-19

Routine native status/quota/login and verified provider shutdown release ownership
without an OS restart. Deactivation cancels/drains admitted operations and awaits
terminal, adapter and MCP cleanup before clean release. Only an unexpected host
crash or genuinely uncertain/rejected cleanup retains the boot-epoch reservation.
The previous unconditional runtime-start rule is superseded; no timeout/PID-based
recovery, credential or delegation relaxation is introduced.

### Single active extension host — accepted 2026-12-20

Only one cooperating Orpheus extension host may access a shared local storage
directory at a time. Acquire ownership before recovery, credentials, provider
initialization or state services. Other windows must show an explanation and offer
retry without starting those services. Ownership lasts until the owning host
process exits, including after deactivation; normal exit or a crash permits a fresh
host to acquire it without deleting stale records or restarting the OS. An
unavailable ownership endpoint must block activation rather than bypass exclusion.

This replaces the superseded global gate's OS-restart policy for host exclusion.
It does not establish provider-descendant cleanup, multi-file transactions or
cross-profile/remote-host coordination. Acceptance includes simultaneous acquisition,
canonical path aliases, owner death, repeated host restarts, blocked commands and
retry, plus real two-window and three-platform verification.

### Copilot permission controls — accepted 2026-12-21

A valid Copilot tool request must reach the user through the existing approval UI
instead of being silently denied by a missing callback. The request names its
calling agent, workspace and exact command or operation. Allow once, deny and
runtime-supported session approval scopes must be available. Session command
approvals name command identifiers and must not be presented as approvals limited
to one argument list. Managed requests and sandbox escalation cannot receive a
remembered grant through this UI.

The selected Copilot agent's composer permission control must allow Manual,
Assisted and Allow-all for this conversation, with confirmation before Allow-all.
Agent defaults stay unchanged; restoring defaults removes the override. Changes
apply on the next turn and cannot alter a running turn or resolve a pending request.
Do not imply OS sandbox confinement. Unknown callers, untrusted/workspace-free
sessions and late approvals for cancelled turns must fail closed.

### MVP discussion round (accepted scope)

An editable review request can be followed by one user-confirmed return to the original agent. Both replies remain visible. Show the reviewer, destination and editable text before sharing. A changed account, failed answer or stale attempt must never route the return silently. The final recommendation should explain accepted and rejected objections, remaining disagreement and a next step. A separate action is needed to implement anything.

### Claude file permissions (accepted)

For direct Claude turns, offer one use, this conversation, this workspace or denial for eligible file requests. Allow users to configure each tool and revoke grants. Keep shell, external tools and delegated tasks on individual decisions. Never convert native execution consent into file access.

## Local repository sets

A trusted user can attach disjoint local Git roots to one conversation without adding VS Code folders. One prompt can change multiple assigned repositories. Access is explicit per agent and account, with no access by default for additions. Delegation cannot expand access. Single-folder conversations remain compatible.

## Prompted repository access

A typed absolute or home-relative Git root in a Codex prompt can request access for the sender and a named delegate. Show the canonical path, principals, operation and prompt before approval. Offer once, this conversation, always or deny. Keep manual controls, agent ceilings and separate handoff checks. Allow revocation in Management.

## Runtime delivery

A trusted desktop user can add Codex, Copilot or Claude without a global CLI install.
First use identifies the provider and asks before downloading. Declining, cancellation,
unsupported hosts and failed verification must leave accounts and other providers intact.
A verified installation is reusable offline. Native sign-in still belongs to each provider.

## Workspace chats — accepted 2026-12-29

Distinct VS Code workspaces in one profile can chat concurrently using shared account and agent definitions. History, drafts, attachments, task recovery and approvals belong to the originating workspace even after changing the chat target. A duplicate of the same workspace offers retry.

### Workspace tool approvals (accepted)

Before reporting an access blocker, workspace agents should request the narrowest available native approval. Continue the pending operation without resubmitting the task. Denial, cancellation and unavailable permissions must never trigger automatic escalation.

### All-workspace history (accepted)

Show all conversations in the same profile from any trusted workspace. Let the user search by conversation or folder and read another workspace's messages without changing active tasks or access. Allow rename and confirmed deletion from History. Reject changes while another window owns the workspace. Selecting a History row opens the writable chat and focuses its composer in the current sidebar. Keep the editor on its current project and route replies through the original workspace. Never run a reply against the viewing workspace by accident.

### Bundled engineering skills (superseded)

Remove engineering skill copies from the repository and distributed extension. Discover personally installed skills in the existing trusted picker and require explicit selection before sending instructions.

### Add selected text to chat (accepted)

Selecting conversation text shows a small Add to chat popup. Clicking it adds a compact quote card to the current composer, preserving its draft and selected agent. Show a single-line preview with an ellipsis when needed; expand it to review or edit the full selection, or remove it. Preserve quote cards with their conversation drafts and send their full text as Markdown quotes only on explicit send. Dismiss the popup on Escape, scrolling, resizing, clearing the selection or changing conversations.
