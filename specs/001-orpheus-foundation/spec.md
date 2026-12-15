**Feature Branch**: `001-orpheus-foundation`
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
4. **Given** a receiving agent has never participated in the current session, **When** a delegation targets it, **Then** the request is treated as at least `ask` regardless of that agent's own configured `delegationAuthorization`, even if that agent is listed as a discoverable/connected teammate; only after a human has explicitly approved that agent's entry into this specific session may its own configured policy apply unmodified to later delegations within it.
5. **Given** the delegating and receiving agents are bound to different accounts, **When** a delegation would otherwise be auto-allowed, **Then** it is instead presented to the user as an explicit approval naming the source account, the receiving account, and the task content being shared, and proceeds only on explicit confirmation.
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
  - **Account**: delegation within the same account is subject to the other layers only; delegation across accounts always requires an explicit, informed approval naming both accounts and what task content is being shared, even where the receiving agent's own policy would otherwise auto-allow.
  - **Session**: a receiving agent that has not yet participated in the current session is never auto-allowed, regardless of its own configured policy or its presence on the discoverability/teammate roster (discoverability is not authorization); only an agent a human has already explicitly approved into this session may use its own configured policy unmodified for later delegations within it.
  - **Provider**: delegation is rejected when the receiving agent's provider account is not connected or the receiving agent is globally denied, checked identically for both manual and agent-initiated delegation; native provider approvals/permissions are never bypassed.
  - **Task**: the receiving agent's effective sandbox mode, approval policy, and network access are clamped jointly (not as independently-ranked scalars) to no more than the delegating task's own effective permission ceiling, and this ceiling propagates through nested delegation chains against the chain's original ceiling, not merely the immediate parent's.
  - **Combination**: an explicit denial at any layer is final; an allow/ask outcome at one layer never relaxes a restriction imposed at another.
- **FR-008 (resolved)**: Claude is **deferred past this MVP**. System MUST NOT implement a Claude integration pattern that offers claude.ai login or rate limits as a third-party-provided feature, absent prior Anthropic approval; when Claude is added in a later phase, it MUST use the user's own API key. This MVP ships Codex-only (Stories 1 to 3, with Story 3 rescoped to same-provider delegation); Copilot and Claude adapters are Phase 2 per `docs/roadmap.md`.
- **FR-009**: System MUST surface a clear, non-silent error when a bound provider's process is unavailable (not installed, not authenticated, or crashed) rather than failing silently or inventing a response.
- **FR-010**: System MUST reuse each provider's native context-compaction mechanism rather than re-implementing compaction per provider, for both automatic (provider-default) and explicit, user-triggered compaction. Where a provider exposes a native per-conversation compaction command, users MUST be able to invoke it for a single selected agent's own provider thread, without a custom summarization mechanism, without additional model calls, without affecting any other agent's thread, and without altering Orpheus's own persisted/displayed history. The system MUST NOT fabricate token-usage, context-size, or quota-recovery information, and context-window usage MUST NOT be conflated with provider account/subscription quota (FR-012) or with provider-reported lifetime/billing usage. Provider-native automatic compaction remains the default and MUST NOT be duplicated by an Orpheus-side scheduler or length-based heuristic; where a provider exposes a reliable, documented configuration surface for its own automatic-compaction threshold, a later increment MAY expose it as a setting that writes through to that same provider mechanism. **(Added 2026-12-15)** Where a provider reports the completion of its own automatic compaction as a discrete event, that event MUST be surfaced through the same activity mechanism already used for other provider activity, reported as complete only once the provider itself confirms completion (never on a merely-started signal), and MUST NOT be distinguished from user-triggered compaction unless the protocol supplies a reliable, non-timing-based way to do so.
- **FR-011**: System MUST let a user explicitly retry a failed, interrupted, or timed-out task without losing that task's prior partial results or failure reasons, and MUST persist, at meaningful lifecycle transitions (not per streamed token), the minimum checkpoint data needed to do so: task identity/objective, parent task and session identity, assigned agent and provider thread reference, the authorized workspace, completed work/partial results, last known status, and (for a delegated task) its effective permission ceiling and delegation provenance. Retry MUST re-validate every applicable authorization layer (FR-007) against current state and MUST NOT grant the retried task more permission than either its original ceiling or its current configuration allows, whichever is more restrictive. System MUST NOT automatically retry a task unless the provider protocol can positively confirm the request was never dispatched or never began executing; where no such confirmation exists (the case for Codex today), only explicit, user-triggered retry is supported, and this limitation MUST be documented rather than approximated. System MUST NOT automatically resubmit an interrupted task on restart (restart recovery marks it interrupted and stops there). Cancelling one task MUST NOT affect an unrelated task running for a different agent or session.
- **FR-012**: The Accounts management page MUST display provider-reported quota independently per account, shared by all agents using that account. Display all reported rolling windows and spend-control limits with their remaining percentages and reset timestamps; absent values remain unavailable. Reads must be coalesced per account, with explicit refresh and provider quota notifications instead of periodic polling. Retained values are stale after a failed refresh, lost connection or elapsed reported reset; a reset alone never proves quota recovery. Distinguish stale, unavailable and exhausted limits without estimating usage. This increment MUST NOT add automatic switching, scheduling, new providers or inference for quota discovery. SIWC quotas MUST remain unavailable until a documented source is verified; native observations MUST NOT be substituted for SIWC accounts.
- **FR-013 (amended 2026-12-15 — native authentication temporarily disabled)**: Adding a Codex account MUST offer SIWC or native Codex authentication. Missing authentication metadata means SIWC; existing accounts MUST NOT migrate. Native login uses the pinned runtime's documented account endpoints, with Codex-managed persistence/refresh in an isolated home per account. Reauthentication MUST validate the same user and workspace before replacing credentials. Provider shutdown retains authentication; explicit sign-out removes credentials but retains the account; removal deletes the account. Sandboxed agent tools MUST be denied access to native credential storage. Full access remains available only after an explicit credential-exposure confirmation. Existing quota, MCP, delegation, authorization and session paths remain shared. **A live investigation (isolated from Orpheus, against the real pinned binary and a real native-authenticated account) confirmed that Orpheus's custom per-account permission-profile mechanism — required for native credential isolation — reproducibly breaks native thread execution** ("failed to load workspace requirements: invalid input parameter"), independent of delegation, independent of `modelProvider`. Fixing this without weakening credential isolation requires redesigning that mechanism, which is out of scope for this increment. New native account creation and reauthentication are therefore temporarily disabled; existing native accounts, their credentials, and the quota-monitoring infrastructure remain intact and unmodified, but direct and delegated execution for native accounts is refused with a clear, non-silent error, and native agents are excluded from delegation eligibility. SIWC is unaffected. See `DEVELOPMENT.md` for the investigation, the re-enabling criteria, and what was ruled out.
- **FR-014 (added 2026-12-15)**: Where a provider reports per-thread context-window usage, System MUST track it independently per agent's own provider thread and session, MUST NOT aggregate it at the account level, and MUST NOT conflate it with subscription quota (FR-012) or with cumulative/lifetime token consumption reported separately by the provider. Only values the provider itself reports MAY be displayed; System MUST NOT estimate, fabricate, or derive context capacity, reserved overhead, or utilization from conversation length or any other local heuristic. Telemetry that no longer corresponds to the agent's current provider thread or configured model (following account reassignment, a new thread, or a model change) MUST be treated as unavailable, never shown as current. The chat composer MUST display a compact, accessible indicator of context usage for the currently selected agent, reusing existing styling, remaining compact at narrow sidebar widths; selecting it MUST show detail (token count, capacity and percentage where reliably available, and recency) without triggering compaction, and a separate, explicit action MUST be available to invoke the existing manual-compaction mechanism (FR-010), disabled while that agent has an active turn or compaction in progress; an in-progress composer draft MUST be preserved regardless of either action. Configurable automatic-compaction thresholds remain deferred past this increment.

### Key Entities

- **Provider**: a supported AI agent product (Codex, Claude Code, Copilot, extensible). Represents the integration adapter, not the account or the agent.
- **Account**: one authenticated credential for one provider, isolated per the provider's own documented mechanism (`CLAUDE_CONFIG_DIR`, app-server `ACCESS_TOKEN`/`auth.json`, Copilot SDK `account.list`/`setActive`).
- **Agent**: a user-configured logical identity (alias, instructions, model/reasoning, permission policy) bound to exactly one account.
- **Session**: an Orpheus-level persistent unit holding conversation history, participating agents, provider thread references, task state, delegations, decisions, and checkpoints, per the product brief's full list.
- **Task**: a unit of work within a session, potentially delegated from one agent to another, retryable (explicitly, by the user) when failed/interrupted/timed-out, and checkpointed at lifecycle transitions with enough state (thread reference, workspace, permission ceiling, delegation provenance, prior attempts) to retry without losing recoverable progress.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: A developer can go from "Codex account already signed in" to "first streamed response from a configured Orpheus agent" without creating any new provider credential.
- **SC-002**: A session's history and configuration survive a full VS Code restart with zero data loss, verified by closing and reopening the editor and finding the prior conversation intact.
- **SC-003**: Two agent aliases bound to one account can both be addressed within a single session, each visibly maintaining distinct instructions/responsibilities, with zero additional account sign-ins.
- **SC-004**: A manually delegated task's receiving agent operates under its own permission mode, demonstrated by at least one test case where the receiving agent's mode is stricter than the delegating agent's and the delegated action is correctly blocked/prompted rather than auto-approved.
- **SC-005**: No functional requirement above required inventing a capability, default, or usage number not found in `docs/provider-capabilities.md` or explicitly flagged there as unresolved.

## Assumptions

- **The MVP is Codex-only** (OpenAI's documented SIWC sanctioning makes it the lowest-friction, fully-sanctioned starting point). Claude is explicitly deferred past this MVP per the resolved FR-008; Copilot remains Phase 2 pending the still-unretrieved GitHub ToS text (`docs/security.md`): planning for it continues, but no adapter ships in this MVP either.
- "Multiple logical agents per account" is accepted as purely an Orpheus-level concept for the MVP, not a provider-native feature, consistent with every provider's documented absence of such a primitive.
- Automatic/adaptive delegation (vs. the manual delegation in Story 3) is deferred past the MVP, consistent with the roadmap in `docs/roadmap.md`.
- Cross-provider delegation (the original framing of Story 3) is deferred to Phase 2, once a second provider adapter exists; this MVP's Story 3 proves the same delegation/permission mechanism using two same-provider agents instead.
