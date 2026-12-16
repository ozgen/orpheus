# Tasks: Orpheus Foundation

Written by hand in GitHub Spec Kit's tasks-template shape. Task ID format: `[ID] [P?] [Story] Description`, where `[P]` = parallelizable (different files, no dependency) and `[Story]` = `US1`/`US2`/`US3` for traceability to `spec.md`. Tests are included because `spec.md`'s acceptance scenarios amount to an explicit test request (Spec Kit's own rule: tests are optional unless the spec requests them: these scenarios do).

Implementation is approved and underway. Checkboxes below reflect true completion state, updated as work lands; see `DEVELOPMENT.md` for the current narrative status.

## Current handover: 2026-12-14

The maintainer committed and pushed the MCP/usability milestone. This increment
adds account quota monitoring (FR-012). Acceptance evidence is separated from
implementation below; historical milestone prose does not close live checks.

- Implemented: Codex app-server integration pinned to 0.177.4; isolated account
  runtimes; independent logical-agent threads; manual/dynamic-tool delegation;
  persistent tasks/history; linked cancellation, partial recovery and cycle checks;
  configurable timeouts with no execution deadline by default; native approvals;
  per-agent conversation permissions; safe Markdown, copy icons and file summaries.
- The user confirmed basic Codex chat, repository context, file modification, agent
  switching and approval requests in F5. That does not complete all story E2E cases.
- Prior stabilization verification: 192 automated tests passed, 1 live-provider placeholder
  skipped; compile, typecheck and lint passed. No runtime regression reproduced.
  Native-runtime tests use isolated no-inference checks; mocks do not prove live
  delegation, cancellation, reload or visual behavior.
- T042 (full multi-layer delegation authorization) and T059 (checkpoint/retry/
  task controls) are implemented and tested per FR-007/FR-011; automatic retry
  stays a deliberately-not-built, documented protocol limitation (see T059).
  Manual delegation now has a dedicated Delegation tab in the management panel
  (renamed "Orpheus Management": Agents/Accounts/Delegation) replacing the old
  sequential QuickPick dialogs; `Orchestration` gained a read-only
  `previewDelegation` built from the same checks `delegate` itself re-runs.
- T050/T051/T052 (provider-unavailable review, capability/documentation drift,
  module-table/trace audit) are complete for the Codex-only MVP; see their
  entries below for what was found and corrected in `docs/architecture.md`.
- Open: T026/T035/T045 story acceptance, T062/T065/T067 UI checks — all six
  require the maintainer's own F5 session with a real account; none can be
  completed from static analysis. See DEVELOPMENT.md's consolidated F5
  checklist for the single remaining list of what to verify.
- Latest icon correction removes the placeholder SVG and uses
  `media/orpheus-icon_v0.png` for the sidebar container and chat view.
- Latest F5 evidence (`window54`, 2026-12-14): `delegate_task` reached the MCP
  handler and succeeded after a native approval request. Stored-token expiry
  triggered refresh and successful persistence. Neither observation completes
  cancellation, cross-account consent, reload/resume or the full auth lifecycle.
- Quota: the same connection's native quota RPC fails with an account-authentication
  error. Its recent turn records contain null primary/secondary windows. Keep
  positive numeric-data acceptance open; no ambient account or inferred values
  may be substituted.

## Phase 1: Setup

- [x] T001 Technical stack accepted (TypeScript/VS Code Extension API, `child_process` supervision, JSON/JSONL storage, webview UI) per `plan.md` Technical Context.
- [x] T002 [P] Initialize the VS Code extension project skeleton (`package.json`, `tsconfig.json`, extension manifest, `esbuild.js`, `eslint.config.js`, `.prettierrc.json`, `.vscodeignore`). `npm run compile` produces `dist/extension.js`.
- [x] T003 [P] Set up the `tests/` tree (`tests/unit/{agents,sessions,orchestration}`): Node's built-in `node:test` via `--experimental-strip-types`, no added framework.

## Phase 2: Foundational (blocking: no user story work until complete)

- [x] T010 `storage`: leaf persistence boundary: `FileStorage` (read/write JSON for whatever shape is handed to it; no entity knowledge).
- [x] T011 `accounts`: account/credential-handle CRUD via storage; actual Codex authentication and credential isolation are implemented under T014b. Live lifecycle verification remains separate.
- [x] T012 `agents`: `AgentStore`: CRUD for agent config (alias, bound account id, provider id, instructions, model/reasoning); validates the bound account exists; rejects duplicate aliases; persists via `storage`.
- [x] T013 `sessions`: persistent history, per-agent thread references, workspace selection, agent permission overrides and basic task state/parentage/partial results. Restart recovery marks abandoned running tasks interrupted; checkpoints/retries remain T059.
- [x] T014a `providers/provider.contract.ts`: the capability-discovery contract (`connect`, `submitPrompt`, `streamResponse`, capability map for `cancel`/`resumeSession`/`requestCompaction`/`readQuota`/`resolvePermissionRequest`): provider-agnostic, no real transport.
- [x] T014b `providers/codex`: pinned `@openai/codex@0.177.4` executable plus NDJSON app-server adapter, SIWC OAuth, isolated runtimes, refresh wiring, native approvals, dynamic tools and capability discovery. Generated-schema, process-fixture and real no-inference tests cover protocol shapes. The user confirmed basic real chat/edit/approval behavior; complete authentication lifecycle, cancellation/resume and delegation acceptance remain open. No live inference was run in this stabilization pass.
- [x] T015 `extension.ts`: **composition root wired**: constructs `storage → accounts/agents/sessions → CodexAdapterRegistry → orchestration`, registers the `orpheus.chatView` webview and the `orpheus.signIn`/`orpheus.disconnectAccount`/`orpheus.configureAgent` commands. New `src/providers/codex/codexAdapterRegistry.ts` (account→live-adapter cache) and `src/providers/codex/signInFlow.ts` (`performSignIn`, with rollback) support this; both unit-tested without a real `vscode` module.

**Foundation checkpoint**: implementation exists and automated checks pass. See the current handover for verification limits; do not infer full story acceptance from fixtures.

## Phase 3: User Story 1: Configure one agent on one account and talk to it (Priority: P1)

**Goal**: end-to-end single-agent chat turn, streaming, cancellation, resume across restart (spec.md Story 1).

- [x] T020 [US1] Chat webview, streaming/history/cancel/error UI, management and native theme controls are implemented. Host/DOM tests exist; actual F5 layout/clipboard/editor behavior remains T062/T065/T067.
- [x] T021 [US1] `orchestration.handlePrompt`: agent/account resolution, independent thread selection, durable submission, streamed response parts and task outcome persistence. Automated coverage passes; user confirmed basic real chat. Remaining story acceptance is T026.
- [x] T022 [US1] `orchestration.cancel(sessionId, agentAlias)`: capability-checks `cancel` on the adapter before calling it; throws a clear error when unsupported. **Wired to the chat stop control; fixture-tested, live cancellation still pending T026.**
- [x] T023 [US1] Session resume: unit-tested via a fresh `SessionStore` instance over the same storage dir, confirming thread-ref/history integrity: simulates the restart case without a running extension host.
- [x] T024 [P] [US1] Agent, session and orchestration unit regressions cover identity/bindings, persistence, execution, cancellation, configured timeouts and partial results. Current suite totals are in the handover, not frozen per-file counts.
- [x] T025 [P] [US1] Process-fixture integration covers submit/stream/interrupt/resume/compaction/quota/native approvals, concurrent threads and nested dynamic calls. Real isolated runtime checks make no inference requests. `liveCodex.test.ts` is a gated, unimplemented placeholder: enabling its flag does not create an E2E test.
- [ ] T026 [US1] Complete Story 1 E2E acceptance. Basic chat/repository context/edit/approval behavior was reported working by the user. Still verify cancellation, follow-up, reload/resume and account lifecycle; do not describe basic chat as blocked on first sign-in.

**Target checkpoint (pending T026)**: Story 1 is independently demoable: one provider, one account, one agent, streaming, cancellation, persistence.

## Phase 4: User Story 2: Two logical agents, one account, one session (Priority: P2)

**Goal**: two aliases bound to one account, addressed within one session, each with distinct instructions (spec.md Story 2).

- [x] T030 [US2] `agents`: support a second alias bound to the same account id; validate no provider-level conflict. Already worked with no production-code change needed: `AgentStore.create` only enforces global alias uniqueness, not per-account exclusivity. Unit-tested: "multiple agents can share one account and model with independent identities/instructions" (`tests/unit/agents/agents.test.ts`).
- [x] T031 [US2] `orchestration`: open and track two distinct provider threads on one adapter instance, both recorded on the one `sessions` entity's participating-agents/thread-reference list. Already worked structurally (`Session.providerThreadRefs` is keyed by `agentId`, not global): confirmed and unit-tested: "two agents on the same account get independent provider threads within one session" (`tests/unit/orchestration/handlePrompt.test.ts`).
- [x] T032 [US2] Server-side `@alias` routing and client-side mention autocomplete are implemented. The user confirmed agent switching; autocomplete-specific and full isolation acceptance are not implied by that report.
- [x] T033 [US2] Evaluate whether independent-thread context leakage between the two aliases constitutes the concrete trigger for founding `context` (per `docs/architecture.md`): if so, found it here with exactly the scope needed, not speculatively broader. **Founded `src/context/context.ts`**, scoped to exactly two concrete needs hit this pass: team-awareness introduction text (`buildAgentIntroduction`) and delegation's task-relevant summary (`buildTaskRelevantSummary`, Phase 5). See DEVELOPMENT.md's current section for the full rationale.
- [x] T034 [P] [US2] Unit + integration tests for two-thread isolation (no state bleed between aliases sharing one account). "two agents on the same account get independent provider threads within one session" and "switching agents does not overwrite or reuse another agent's thread" (`tests/unit/orchestration/handlePrompt.test.ts`).
- [ ] T035 [US2] Complete two-aliases/one-account E2E: distinct instructions and thread context, no transcript leakage, follow-up and reload. Basic agent switching was user-verified; automated isolation tests alone do not complete this task.

**Target checkpoint (pending T035)**: verified two-agent identity and thread isolation on top of Story 1.

## Phase 5: User Story 3: Basic delegation between two agents (Priority: P3)

**Goal**: manual delegation between the two Codex-bound agent aliases from Story 2, with multi-layered, non-escalating permission re-evaluation (spec.md Story 3, rescoped: no longer blocked on a second provider, since Claude is deferred past MVP per the resolved FR-008).

- [x] T041 [US3] Found `context` (if not already founded in Phase 4) scoped to task-relevant summary construction for delegation handoff (same-provider scope for Phase 1; cross-provider is Phase 2's concrete trigger to extend it, not a speculative surface built now. `context.buildTaskRelevantSummary(fromAgent, taskDescription)`) deliberately minimal: task description + one-line attribution, never the delegating agent's transcript.
- [x] T042 [US3] Implemented per FR-007's concrete scope: (1) `orpheus.delegationEnabled` (application-scoped, workspace-immune) global on/off switch (`package.json`, `Orchestration.delegate`/`retry`). (2) Workspace layer already structurally enforced via session-workspace resolution; documented in `permissions.ts`, not re-implemented. (3) Provider-availability (`isProviderAvailable`, not globally denied) centralized in `Orchestration.evaluateDelegationDecision`, used by manual delegation, agent-initiated `delegate_to_agent`, and retry alike (the prior ad hoc duplicate check in `chatViewProvider.handleAgentToolCall` was removed). (4) Session layer: a receiving agent not yet in `session.participatingAgentIds` is floored to at least `ask` regardless of its own policy or discoverability-roster membership; discoverability (`listAvailableTeammates`) is explicitly not authorization. (5) Account layer: cross-account delegation forces `ask` and the approval names both account labels and the shared task content (`chatViewProvider.requestDelegationApproval`). (6) Task layer: `agentPermissions.narrowPermissions` jointly clamps sandbox mode/approval policy/network access on all three axes, propagated through nested delegation against the chain's original ceiling (`SessionTask.permissionCeiling`), not just the immediate parent. (7) Combination: denial at any layer is final, never relaxed by another layer's allow/ask. Tested in `tests/unit/orchestration/delegate.test.ts` (one test per layer plus a two-hop chain case) and `tests/unit/ui/chatViewProvider.test.ts` (cross-account approval wording). Compile/typecheck/lint/format/tests all pass (205 passed, 1 gated live-provider test skipped).
- [x] T043 [US3] Manual and `delegate_to_agent` delegation use receiving-agent authorization, task summary, session workspace and independent provider thread. Active children link to their parent task for cancellation; task/history provenance and partial results persist. Full policy remains T042; live acceptance remains T045.
- [x] T044 [P] [US3] Unit tests: `evaluateDelegatedAction`'s stricter-policy-never-escalates case (`tests/unit/permissions/permissions.test.ts`), plus `orchestration.delegate`'s self-delegation/deny/ask/approve paths (`tests/unit/orchestration/delegate.test.ts`): this is `spec.md`'s SC-004.
- [ ] T045 [US3] Complete real manual and agent-initiated delegation acceptance: actual tool call/result, ask/deny behavior, parent cancellation during a child/approval, persisted outcomes and no circular calls. Existing orchestration/process fixtures do not complete F5 acceptance.

**Target checkpoint (pending T045)**: authorized, verified delegation within the Codex-only MVP. T042's policy is implemented and tested; T045's live F5 acceptance is still open.

## Phase 2 (post-MVP) preview: not scheduled in this task file

- `providers/claude`: adapter implementing the core contract plus declared capabilities (`cancel`, `resumeSession`, `requestCompaction`, `resolvePermissionRequest`; `readQuota` explicitly declared **unsupported**, never a placeholder): API-key auth only, per resolved FR-008/`docs/security.md`. Unlocks a Phase 2 cross-provider delegation story, re-using the same `permissions`/`context` machinery built in Phase 5 above.
- `providers/copilot`: adapter via the Copilot SDK, pending the GitHub ToS text review noted in `docs/security.md`.

## Phase 6: Polish & Cross-Cutting

- [x] T050 [P] Provider-unavailable surfacing review (completed 2026-12-14, per FR-009). Codex process exit (`jsonRpcClient.ts`'s `child.on('exit', ...)` rejects pending requests), request rejection (JSON-RPC error responses, unknown-method case tested), connect/handshake failure (experimental-capability rejection, tested), and protocol-request timeout all surface as plain `Error`s with no fabricated response. Every UI entry point that can trigger a turn (`submitPrompt`, `runDelegation`, `retryTask`, agent-initiated `delegate_to_agent`) shares the same catch-and-display path (`ChatViewProvider.postError`/`streamState.error`, confirmed by reading each call site): a connect/exit/rejection failure always reaches the user as a visible, non-fabricated error, never silence or an invented response. No OS-level special-casing of "not installed" vs "not authenticated" vs "crashed" exists (all three surface as whatever `Error` the underlying failure actually produced) — FR-009 only requires a clear, non-silent, non-invented error, which this satisfies; a friendlier per-cause message would be a UX nicety, not a requirement gap. Claude/Copilot remain deferred, not reviewed (no implementation exists to review).
- [x] T051 [P] Capability/documentation drift review (completed 2026-12-14). Codex's declared capabilities (`cancel`/`resumeSession`/`requestCompaction`/`readQuota`/`resolvePermissionRequest`, all `true` in `codexAdapter.ts`) match `docs/provider-capabilities.md`/`docs/architecture.md`'s capability table at the structural level. Found and corrected two behavioral drifts in `docs/architecture.md`: it claimed `orchestration` actively calls `requestCompaction` (false: the method is implemented and capability-flagged but has no production caller anywhere; Codex's own automatic compaction runs with no Orpheus-side trigger, which still satisfies FR-010's "reuse, don't reimplement") and claimed `orchestration` checks `readQuota` (false: the only caller is the management panel's account-card display, a passive on-demand UI value with no orchestration tie-in and no quota-based routing/warning/blocking anywhere in the codebase). Both corrected in `docs/architecture.md`'s Context management and capability-discovery sections. Claude/Copilot capability review stays deferred (no implementation exists to drift-check).
- [x] T052 Documentation reconciliation (completed 2026-12-14). `docs/architecture.md`'s module table and the three request-trace narratives were audited against the current code and corrected: the `orchestration` row now names `previewDelegation`/`retry`/`computeDelegationCeiling`; the `permissions` row now names `narrowPermissions` and the Task-layer ceiling; the stale "v1 implements only layer 7" statement is replaced with an accurate seven-layer summary (T042); request trace (c) no longer cites the never-built `permissions.recordDecision`, and instead describes the actual `evaluateDelegationDecision`/`requestDelegationApproval`/`computeDelegationCeiling`/`previewDelegation` flow; the `ui` row now covers the management panel (Agents/Accounts/Delegation tabs, quota display, model picker); the `sessions` row now names the specific FR-011 checkpoint fields (`threadRef`, `workspacePath`, `permissionCeiling`, `delegatedBy`, `previousAttempts`). Also fixed `package.json`'s `orpheus.manageAgents` command title, which still said "Orpheus: Manage Agents & Accounts" after the panel itself was renamed to "Orpheus Management" with a third Delegation tab.
- [x] T053 [P] `.vscode/launch.json` + `.vscode/tasks.json`: F5 launches an Extension Development Host via `--extensionDevelopmentPath`, `preLaunchTask` runs `npm run compile`. Verified the underlying compile step succeeds; `.vscode/` excluded from the packaged `.vsix`.
- [x] T054 [P] Restored activation/disposal wiring coverage by bundling the real composition root with esbuild and supplying mocked VS Code APIs through a Node VM harness. This is a host-level unit test, not a real Extension Host activation test; actual F5 acceptance remains in T026.
- [x] T055 [P] Packaging was previously built and inspected on darwin-arm64 (~139.6 MB, native executable present with executable permissions). The latest icon correction has manifest-path checks and a successful compile; repackage before distributing it. Other platforms remain unverified.

- [x] T056 Correct experimental initialization, dynamic-tool result schemas and strict fake capability enforcement. Add pinned-runtime no-inference capability/native-filesystem smoke tests.
- [x] T057 Persist automatic and explicit workspace selection; enforce workspace-free native restrictions. Persist submissions before connection and retain partial output on interruption. Host/fixture/native-runtime tested; visual/live acceptance remains T026/T035/T045.
- [x] T058 Basic persistent task outcomes/parentage/partial results, restart recovery, active-ancestor cycle rejection, parent cancellation and configurable timeout policies. Defaults impose no execution deadline. This did not implement a general delegation-chain budget; T042/T059's concrete policies are implemented separately below.
- [x] T059 Per FR-011, implemented: checkpoint fields (`threadRef`, `workspacePath`, `permissionCeiling`, `delegatedBy`, `previousAttempts`) added to `SessionTask` and populated at meaningful lifecycle transitions. Explicit user-triggered retry (`Orchestration.retry`, `retryTask` message, chat UI Retry button), restricted to `failed`/`interrupted`/`timedOut` tasks, re-validating every FR-007 layer against current state and clamping to the more restrictive of the original ceiling and current config; prior attempt state is pushed to `previousAttempts`, never overwritten; this is retry (a fresh turn reusing the existing provider thread for continuity), never claimed as resuming the interrupted turn itself. Cancellation-scope (one task, not unrelated work) and no-silent-restart-on-reload were already correct; covered by regression tests, not new code. Tested in `tests/unit/orchestration/retry.test.ts` and `tests/unit/ui/chatViewProvider.test.ts`. **Left explicitly open, not marked done**: automatic retry. Codex's protocol (`codexAdapter.ts`/`jsonRpcClient.ts`) has no typed signal distinguishing "never dispatched" from "dispatched, outcome unknown"; every connection/transport/execution failure is an indistinguishable plain `Error`. Inferring safety from "no stream event observed yet" was considered and rejected as unsound (absence of an observed event is not proof of absence of a side effect). No automatic retry should be added until a real protocol-level dispatch-confirmation signal exists.

- [x] T060 [US1] Safe token-based Markdown DOM rendering, local bundle/CSP, code copying/highlighting and host-validated file/line references; renderer and host regression tests.
- [x] T061 [US1] Inline independently identified native v2 approvals with numbered schema-derived choices, context and expandable commands; persisted native execution/response segments and streaming-boundary regressions.
- [ ] T062 [US1] Run the presentation F5 checklist in DEVELOPMENT.md, including real offered approval choices, narrow layouts, scrolling, code copy and file links. DOM fixtures do not complete visual/live acceptance.

- [x] T063 [US1] Compact per-agent shield, persisted conversation overrides and reset, explicit full-access consent, concise inspectable approvals and grouped activity; regression tests preserve default/session isolation and native semantics.
- [x] T064 [US1] Raw-code and original-Markdown clipboard actions with VS Code acknowledgement, temporary feedback, hover/focus accessibility and regression tests; never execute copied content.
- [ ] T065 [US1] Run the new refinement F5 checklist: independent session permissions, full-access warning/cancellation, compact approvals, real OS clipboard, keyboard/selection, streaming and narrow layouts.

- [x] T066 [US1] Compact acknowledged copy icons, reusable language headers, inert proposed diff colors and persisted provider file summaries/counts; workspace-scoped native Git comparisons and regression tests without repository mutation.
- [ ] T067 [US1] Run the content-presentation F5 checklist: narrow headers, real clipboard, selection/keyboard/streaming, proposed/applied provenance and native Git add/update/delete/rename comparisons with existing staged and unstaged changes.

- [x] T068 Implement experimental account-isolated MCP discovery/delegation, token-authenticated local transport and process cleanup, reusing existing orchestration and permission checks. Model-initiated discovery and a successful `delegate_task` are now observed in F5 logs. Dynamic tools remain the default.
- [ ] T069 Complete live MCP acceptance: cancellation, error paths, cross-account consent and comparison with dynamic tools. Cancellation, error-path and cross-account-identity-rejection fixtures already existed; a cross-account delegation-**consent** fixture gap was found and closed (2026-12-15, `orpheusMcpTools.test.ts`). `delegate_task` and the dynamic `delegate_to_agent` tool call the identical `Orchestration.delegate()`, so "comparison with dynamic tools" is satisfied by shared code, not a separate test. Live, model-initiated acceptance remains open — fixtures cannot close it. Authentication reload/reauthentication/removal and account isolation acceptance remain under T026/T035/T045; successful refresh logging alone does not close them.

## Account quota monitoring (FR-012)

- [x] T070 Verify the pinned quota schema, native read authentication requirements, sparse update notifications and actual SIWC diagnostics without inference. The current authorized connection has no numeric quota data; the old primary-only parser also discarded otherwise usable snapshots.
- [x] T071 Implement account-shared quota state, coalesced reads, notification merging and explicit refresh on the existing Accounts page. Preserve reported rolling/spend windows, credits, percentages and resets; distinguish unavailable, stale and exhausted limits without polling, scheduling, switching or inference. Automated regression and visual verification are recorded in DEVELOPMENT.md.
- [ ] T072 Complete F5 quota acceptance: actual native Accounts-card values/reset times, explicit refresh/reload, real quota notifications and unavailable/stale/exhausted presentation. The approved native integration returns real windows/resets in a production-code harness, and recent F5 logs include successful reads; full UI/notification acceptance remains open. SIWC numeric quotas remain unavailable until a documented source is verified.

## Optional native Codex authentication (FR-013)

- [x] T073 Add explicit SIWC/native account selection without migrating existing accounts. Reuse the pinned adapter and Codex-managed native persistence/refresh; isolate and protect homes, validate user/workspace before reauthentication, distinguish provider stop/sign-out/removal and require the approved credential-exposure confirmation for Full access. Regression and local sandbox/browser checks are recorded in DEVELOPMENT.md.
- [x] T074 Superseded by T079 (2026-12-15): live acceptance surfaced that native execution itself is broken (see T078/T079), not merely unverified across two accounts. Native F5 lifecycle acceptance stays closed, not merely open, until native authentication is re-enabled per T079's criteria.

## Explicit context compaction (FR-010)

- [x] T075 Implement `/compact` for the currently selected agent: `Orchestration.compact()` (atomic lock, ownership validation, lazy-connect reuse via a new `ensureConnected` hook, bidirectional conflict prevention with active turns via the same lock checked from `runTurn`), a real-schema-verified `codexAdapter`/fixture correction (the fixture's `{status:'completed'}` response did not match the pinned binary's actual empty-ack schema), and chat-UI progress/completion/error display reusing existing `busy`/`activeAlias`/`warning`/`error` state. No new model calls, no fabricated values, no quota claim. 11 new regression tests (`tests/unit/orchestration/compact.test.ts`, `tests/unit/ui/chatViewProvider.test.ts`, `tests/integration/providers-codex/codexAdapter.test.ts`).
- [ ] T076 Complete live F5 acceptance: a real `/compact` call against the pinned binary, specifically resolving whether `thread/compact/start`'s response settles before or after the real `contextCompaction` item (open question, logged but not yet relied on); confirm other agents' threads and full visible history are untouched and an active-task conflict is correctly refused.
- [x] T077 Investigated automatic-compaction feasibility against the pinned `0.177.4` generated protocol schema (2026-12-15): real context-usage telemetry (`thread/tokenUsage/updated`), a non-deprecated compaction-event item (`contextCompaction`), and real configurable-threshold fields (`model_auto_compact_token_limit[_scope]`, writable via `config/value/write`/`config/batchWrite`) all exist and are schema-confirmed, not prose-only as previously documented. Findings reported in DEVELOPMENT.md; no automatic-compaction capability implemented this pass, per explicit instruction.

## MCP delegation across mixed authentication methods

- [x] T078 Investigated live bug: `delegate_task` fails with "failed to load workspace requirements: invalid input parameter" when delegating to a native agent. First pass (2026-12-15) ruled out cwd/workspace plumbing, permission-profile/`protectedPaths` construction, accountId cross-talk and `config.toml` write ordering between auth methods. Live reproduction then surfaced that **direct, non-delegated native execution is also broken** (no response, no error). `modelProvider: 'openai'` (sent unconditionally for native, never registered via `-c` flags, no documented justification) was fixed to be omitted entirely — confirmed empirically correct (see T079) but **not the root cause**. An isolated standalone investigation (T079) against the real pinned binary and a real native-authenticated account conclusively reproduced the exact error using Orpheus's custom permission-profile construction alone, independent of all other Orpheus code and independent of `modelProvider`. Root cause confirmed: see T079.
- [x] T079 Standalone isolated investigation (2026-12-15, per explicit approval) confirmed the root cause and resulted in temporarily disabling native authentication. Using a **copy** of the maintainer's real native credentials (never the original; removed after use — see "explicitly not approved" below) in an isolated temp `CODEX_HOME`, the real pinned `0.177.4` binary was driven directly, bypassing Orpheus entirely: (1) bare `thread/start`/`turn/start` with no permission profile — succeeded, real assistant reply, real quota consumed; (2) a built-in colon-prefixed permission profile (`permissions: ':read-only'`) — succeeded; (3) Orpheus's exact custom permission-profile config (`permissions: 'orpheus-account-read-offline'` + a `config.config` map extending a built-in profile with a filesystem deny-map) — reproduced the exact reported error verbatim, regardless of which path was in the deny-map (ruling out a self-referential-path theory formed mid-investigation). **Confirmed root cause**: Orpheus's custom permission-profile mechanism — the one that enforces native credential isolation (denying the native-account-storage subtree) — is incompatible with native (ChatGPT-session) thread execution on the pinned runtime. This is not fixable as a small, targeted change without weakening that isolation, so native authentication is temporarily disabled rather than redesigned under this task.
  - **Disabled** (smallest reversible change, not a removal): `performSignIn`/`performReauthentication` refuse `'native'` (`signInFlow.ts`); `CodexAdapterRegistry.ensureConnected` refuses a native account before any connection attempt (`NATIVE_AUTH_DISABLED_REASON`, blocking direct chat, delegation, and `/compact` for native agents through the one shared entry point); the "Native Codex" choice is removed from the sign-in QuickPick (SIWC is the only option); `listAvailableTeammates` (`extension.ts`) excludes native-bound agents from delegation eligibility; the Delegation tab's agent dropdowns exclude them too (`media/management.js`).
  - **Preserved, unmodified**: native account records, credentials, and the native sign-in/credential-isolation implementation itself (only its entry points are gated, not deleted); SIWC authentication and execution; the quota-monitoring infrastructure (`quotaFor`/`refreshQuota`/notification merging); cross-account consent, permission ceilings, and MCP discovery/delegation for non-native agents.
  - **Displayed**: the Accounts tab shows a native account's card with an explicit "Temporarily unsupported" note and disabled Reconnect/Reauthenticate buttons (Sign out/Remove remain available); the Agents tab shows a native-bound agent's status as "Native sign-in temporarily unsupported" (new `AgentStatus` value `accountUnsupported`), making reassignment to a SIWC account (via the existing agent-edit account dropdown — no new UI needed) discoverable.
  - **Explicitly not approved and not done**: the real native credential file was never read for its contents, only copied to run the real binary against it, and was deleted afterward along with the probe scripts (verified: no credential content appears in this repository, in any log, or in a commit). Per the maintainer's explicit instruction, no future investigation will reuse real external Codex credentials without separate approval — an independent sign-in flow is required instead.
  - **Regression coverage**: `signInFlow.test.ts` (native sign-in/reauthentication refused, no account created, existing credentials untouched), `codexAdapterRegistry.test.ts` (`ensureConnected` refuses native without connecting), `managementPanelProvider.test.ts` (agent status tagging), two full existing native-specific tests marked `skip` with a clear reason (not deleted — `nativeAccounts.test.ts`, `managementPanelProvider.test.ts`'s native sign-in test) since their entry points are now guarded.
  - **Criteria for re-enabling native authentication**: a way to enforce the native-credential-subtree filesystem deny-map (or an equivalent isolation mechanism) that does not break native ChatGPT-session thread execution on the pinned runtime, re-verified against the real binary before removing the guards above.

## Context usage telemetry, composer indicator, automatic-compaction visibility (FR-010, FR-014)

- [x] T080 Implemented real per-agent context usage telemetry, reusing T077's schema findings. `codexAdapter.ts` listens for `thread/tokenUsage/updated` unconditionally (not gated on an active stream, so it fires during ordinary turns, during/after `/compact`, and for any notification with no turn in progress) and uses `tokenUsage.last.totalTokens` — the active context size — never `.total` (cumulative, monotonic, would never decrease after compaction). `CodexAdapterRegistry` subscribes per account (mirroring the existing `onQuotaUpdated` pattern) and reports `(accountId, threadId, usage)` via a new `onContextUsageChange` hook; `extension.ts` resolves `threadId` to session/agent via the existing `resolveThreadIdentity` (already used by MCP) and persists per agent in `Session.contextUsage`, stamped with the thread ref and model identity at the time of the report. A read-time validity check (`src/sessions/contextUsage.ts`) excludes telemetry whose stored thread ref or model no longer matches the agent's current one — covering account reassignment, thread replacement, and model changes uniformly, without a separate explicit-invalidation call at each trigger site. No account-level aggregation; no fabricated capacity, overhead, or utilization — a percentage is shown only when the provider reports `modelContextWindow`, uncapped.
- [x] T081 Composer indicator: a compact, accessible row (`#context-bar`) above the prompt textarea — outside `#composer-controls`'s existing hand-placed multi-breakpoint grid, avoiding new per-breakpoint column placement. Selecting the indicator shows full detail (tokens, capacity and percentage where known, recency) via a native info message, without compacting; a separate explicit "Compact" button invokes the existing `/compact` mechanism (T075) and is disabled while busy. Neither touches the composer's own unsent draft text.
- [x] T082 Automatic-compaction visibility: added one title-map entry (`contextCompaction` → "Context compaction") to the existing `codexActivity()` pipeline — already reused unconditionally by `codexAdapter.ts`'s shared `item/started`/`item/completed` handler (wired in T075), and its existing `completedAt`-gated status logic already reports completion only once the provider's own `item/completed` has fired. No manual-vs-automatic classification: `ThreadCompactStartParams` has no client-correlation field (unlike `TurnStartParams`'s `clientTurnId`), so no deterministic signal exists; every `contextCompaction` activity shows the same neutral title regardless of trigger, per explicit instruction not to introduce a timing-based heuristic.
- [x] T083 Investigated automatic-compaction threshold configuration scope (not implemented, per instruction): `ThreadStartParams` has no `model_auto_compact_token_limit`-shaped field, and the only confirmed per-thread use of its generic `config` map is `permissions.*` profile entries. `model_auto_compact_token_limit[_scope]` exist only in the top-level `Config`, set via `config.toml`/`config/value/write` (account/process-scoped tools). This is the schema-visible API surface only — **not conclusively established as the only possible architectural scope**; the runtime could maintain per-thread behavior not exposed this way, which was not verified either way. Configurable thresholds remain deferred to the next increment.
- [ ] T084 Complete live F5 acceptance: confirm the composer indicator appears/updates for a real agent across a real turn, a real `/compact`, and real automatic compaction if/when it occurs; confirm detail view never triggers compaction and the "Compact" button does; confirm telemetry is correctly invalidated after reassigning an agent to a different account or model; confirm an unsent draft survives both actions.

## Persistent prompt queue and native steering (FR-015, FR-016)

- [x] T085 Persist queue tasks, independent ordering and pause state; atomic conflicting-task exclusion, shared execution reservations and restart recovery without automatic dispatch.
- [x] T086 Execute claimed tasks under their original IDs through existing validation, permissions and streaming. Preserve failed/uncertain prompts and explicit retry/resume semantics; keep dispatch serial per session/agent and identity-pinned across navigation; explicit submissions to different agents execute independently.
- [x] T087 Add genuine expected-turn steering, success-only history, Queue/Steer settings, busy composer/draft acknowledgements and queue preview/edit/remove/reorder/pause/resume controls. Preserve manual compaction, telemetry, MCP and account isolation.
- [ ] T088 Complete the precise queue/steering F5 checklist in DEVELOPMENT.md. Fixture tests do not establish live steering effects, real approval/cancellation behavior or crash recovery under a real provider.

## Queued prompt promotion

- [x] T089 Add per-item Steer now through existing native steering, immutable active-turn binding, persistent reservation, atomic success/history and explicit uncertain-outcome recovery. Cover non-head promotion, rejection, concurrent claims and restart recovery with regressions.
- [ ] T090 Verify queued promotion in F5 with a real active SIWC turn, including provider rejection and interrupted acknowledgement. No live model inference was used for implementation verification.

## Independent agent execution and composer corrections

- [x] T091 Replace the global queue worker with per-session/immutable-agent workers. Retain atomic claims, original task IDs, provider threads, permissions and account quotas. Verify concurrent execution, same-agent queuing, independent cancellation and per-task streams.
- [x] T092 Refresh steering identity on composer selection and native turn readiness; retain promotion reservations and actionable rejection without duplicate execution/history.
- [x] T093 Place the queue outside the composer, grow multiline input, group configuration controls and keep context/Compact and Send/Stop accessible. Cover layout and draft preservation.
- [x] T094 Exclude overlapping unrelated writers before provider submission, including unrestricted writers. Retain reservations until confirmed interruption; test cancellation acknowledgement.
- [ ] T095 Complete the independent-agent, steering and composer F5 checks in DEVELOPMENT.md. Live steering, approvals, writer conflicts, delegation and recovery remain unverified in this increment.

## F5 dispatch eligibility corrections

- [x] T096 Fix recovery pausing idle agents for completed/acknowledged historical tasks. Preserve existing explicit pauses and explain blocked submissions. Avoid empty workers for paused submissions.
- [x] T097 Add atomic per-item Run now and pending-only Move to front. Reuse normal turn execution and preserve pause, identity, security and rejection/recovery behavior.
- [x] T098 Route composer follow-ups by the intended agent's execution snapshot, hide idle Queue/Steer controls and retain independent Stop controls. Capture redacted correlated steering RPCs and host identity diagnostics.
- [ ] T099 Complete the live F5 correction checklist in DEVELOPMENT.md, including queued Run now/promotion, rejection and uncertain recovery. A composer steering request/response and simultaneous distinct-agent execution were captured in F5; meaningful model compliance is now verified in T102.

## Streaming interaction corrections

- [x] T100 Preserve picker option identity, focus, selection, menu state and composer size during streaming. Anchor configuration popover to the toolbar; verify bounds and hit targets at narrow widths.
- [x] T101 Expose distinct Queue/Steer actions with the existing default/shortcut. Reject explicit idle/stale steering without queue fallback. Persist and label accepted steering in history; preserve running-turn configuration guards.
- [x] T102 Verify meaningful read-only architecture-plus-security task extension in F5: RPC 10 accepted the existing turn, one labelled steering history entry was persisted under the original task, and the completed response contains architecture and security sections.
- [ ] T103 Verify picker/menu interaction during streaming in the real F5 shell at narrow and wide widths. Automated browser checks retain selection/focus/menu state but do not establish native-shell acceptance.

## Dependencies & Execution Order

Phase 1 → Phase 2 (blocking) → Phase 3 (US1) → Phase 4 (US2, depends on US1's orchestration plumbing) → Phase 5 (US3, depends on US1+US2: deferred past MVP per resolved FR-008 only insofar as it was originally cross-provider; rescoped to same-provider, so not blocked by FR-008 anymore) → Phase 6. **The real Codex transport (T014b) blocks T025/T026/T020 specifically, not the rest of Phases 2 to 5**, which proceed against the fake adapter.

## Parallel Opportunities

Within Phase 2: T010 to T012 (storage, accounts, agents) have no cross-dependency and can proceed in parallel; T014a (provider contract) has no dependency at all and can proceed immediately; T014b (real adapter) waits on the user's integration-mechanism decision. Within each story phase, test tasks marked `[P]` can proceed alongside their corresponding implementation task once that task's interface is stable.

## Implementation Strategy

MVP-first, strictly in story-priority order (US1 → US2 → US3), each with its own checkpoint: consistent with `spec.md`'s requirement that each story be independently testable and independently demoable. The entire MVP (US1 to US3) is Codex-only; the Phase 2 preview above starts only after this MVP ships.
