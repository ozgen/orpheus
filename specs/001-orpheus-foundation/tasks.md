# Tasks: Orpheus Foundation

Written by hand in GitHub Spec Kit's tasks-template shape. Task ID format: `[ID] [P?] [Story] Description`, where `[P]` = parallelizable (different files, no dependency) and `[Story]` = `US1`/`US2`/`US3` for traceability to `spec.md`. Tests are included because `spec.md`'s acceptance scenarios amount to an explicit test request (Spec Kit's own rule: tests are optional unless the spec requests them — these scenarios do).

Implementation is approved and underway. Checkboxes below reflect true completion state, updated as work lands — see `DEVELOPMENT.md` for the current narrative status.

## Current handover — 2026-12-14

Only stabilization and outstanding verification are authorized for the current
pass. No major implementation, MCP migration, new provider integration, commit
or push. Start with DEVELOPMENT.md's handover; earlier milestone prose there is
historical and must not override this task status.

- Implemented: Codex app-server integration pinned to 0.177.4; isolated account
  runtimes; independent logical-agent threads; manual/dynamic-tool delegation;
  persistent tasks/history; linked cancellation, partial recovery and cycle checks;
  configurable timeouts with no execution deadline by default; native approvals;
  per-agent conversation permissions; safe Markdown, copy icons and file summaries.
- The user confirmed basic Codex chat, repository context, file modification, agent
  switching and approval requests in F5. That does not complete all story E2E cases.
- Stabilization verification: 192 automated tests passed, 1 live-provider placeholder
  skipped; compile, typecheck and lint passed. No runtime regression reproduced.
  Native-runtime tests use isolated no-inference checks; mocks do not prove live
  delegation, cancellation, reload or visual behavior.
- Open: T026/T035/T045 story acceptance, T062/T065/T067 UI checks, T042 complete
  authorization policy and T059 retries/decisions/checkpoints. T050–T052 remain
  partial reviews, not claims that three provider adapters are implemented.
- Latest icon correction removes the placeholder SVG and uses
  `media/orpheus-icon_v0.png` for the sidebar container and chat view.

## Phase 1: Setup

- [x] T001 Technical stack accepted (TypeScript/VS Code Extension API, `child_process` supervision, JSON/JSONL storage, webview UI) per `plan.md` Technical Context.
- [x] T002 [P] Initialize the VS Code extension project skeleton (`package.json`, `tsconfig.json`, extension manifest, `esbuild.js`, `eslint.config.js`, `.prettierrc.json`, `.vscodeignore`). `npm run compile` produces `dist/extension.js`.
- [x] T003 [P] Set up the `tests/` tree (`tests/unit/{agents,sessions,orchestration}`) — Node's built-in `node:test` via `--experimental-strip-types`, no added framework.

## Phase 2: Foundational (blocking — no user story work until complete)

- [x] T010 `storage`: leaf persistence boundary — `FileStorage` (read/write JSON for whatever shape is handed to it; no entity knowledge).
- [x] T011 `accounts`: account/credential-handle CRUD via storage; actual Codex authentication and credential isolation are implemented under T014b. Live lifecycle verification remains separate.
- [x] T012 `agents`: `AgentStore` — CRUD for agent config (alias, bound account id, provider id, instructions, model/reasoning); validates the bound account exists; rejects duplicate aliases; persists via `storage`.
- [x] T013 `sessions`: persistent history, per-agent thread references, workspace selection, agent permission overrides and basic task state/parentage/partial results. Restart recovery marks abandoned running tasks interrupted; checkpoints/retries remain T059.
- [x] T014a `providers/provider.contract.ts`: the capability-discovery contract (`connect`, `submitPrompt`, `streamResponse`, capability map for `cancel`/`resumeSession`/`requestCompaction`/`readQuota`/`resolvePermissionRequest`) — provider-agnostic, no real transport.
- [x] T014b `providers/codex`: pinned `@openai/codex@0.177.4` executable plus NDJSON app-server adapter, SIWC OAuth, isolated runtimes, refresh wiring, native approvals, dynamic tools and capability discovery. Generated-schema, process-fixture and real no-inference tests cover protocol shapes. The user confirmed basic real chat/edit/approval behavior; complete authentication lifecycle, cancellation/resume and delegation acceptance remain open. No live inference was run in this stabilization pass.
- [x] T015 `extension.ts`: **composition root wired** — constructs `storage → accounts/agents/sessions → CodexAdapterRegistry → orchestration`, registers the `orpheus.chatView` webview and the `orpheus.signIn`/`orpheus.disconnectAccount`/`orpheus.configureAgent` commands. New `src/providers/codex/codexAdapterRegistry.ts` (account→live-adapter cache) and `src/providers/codex/signInFlow.ts` (`performSignIn`, with rollback) support this; both unit-tested without a real `vscode` module.

**Foundation checkpoint**: implementation exists and automated checks pass. See the current handover for verification limits; do not infer full story acceptance from fixtures.

## Phase 3: User Story 1 - Configure one agent on one account and talk to it (Priority: P1)

**Goal**: end-to-end single-agent chat turn, streaming, cancellation, resume across restart (spec.md Story 1).

- [x] T020 [US1] Chat webview, streaming/history/cancel/error UI, management and native theme controls are implemented. Host/DOM tests exist; actual F5 layout/clipboard/editor behavior remains T062/T065/T067.
- [x] T021 [US1] `orchestration.handlePrompt`: agent/account resolution, independent thread selection, durable submission, streamed response parts and task outcome persistence. Automated coverage passes; user confirmed basic real chat. Remaining story acceptance is T026.
- [x] T022 [US1] `orchestration.cancel(sessionId, agentAlias)`: capability-checks `cancel` on the adapter before calling it; throws a clear error when unsupported. **Wired to the chat stop control; fixture-tested, live cancellation still pending T026.**
- [x] T023 [US1] Session resume: unit-tested via a fresh `SessionStore` instance over the same storage dir, confirming thread-ref/history integrity — simulates the restart case without a running extension host.
- [x] T024 [P] [US1] Agent, session and orchestration unit regressions cover identity/bindings, persistence, execution, cancellation, configured timeouts and partial results. Current suite totals are in the handover, not frozen per-file counts.
- [x] T025 [P] [US1] Process-fixture integration covers submit/stream/interrupt/resume/compaction/quota/native approvals, concurrent threads and nested dynamic calls. Real isolated runtime checks make no inference requests. `liveCodex.test.ts` is a gated, unimplemented placeholder: enabling its flag does not create an E2E test.
- [ ] T026 [US1] Complete Story 1 E2E acceptance. Basic chat/repository context/edit/approval behavior was reported working by the user. Still verify cancellation, follow-up, reload/resume and account lifecycle; do not describe basic chat as blocked on first sign-in.

**Target checkpoint (pending T026)**: Story 1 is independently demoable — one provider, one account, one agent, streaming, cancellation, persistence.

## Phase 4: User Story 2 - Two logical agents, one account, one session (Priority: P2)

**Goal**: two aliases bound to one account, addressed within one session, each with distinct instructions (spec.md Story 2).

- [x] T030 [US2] `agents`: support a second alias bound to the same account id; validate no provider-level conflict. Already worked with no production-code change needed — `AgentStore.create` only enforces global alias uniqueness, not per-account exclusivity. Unit-tested: "multiple agents can share one account and model with independent identities/instructions" (`tests/unit/agents/agents.test.ts`).
- [x] T031 [US2] `orchestration`: open and track two distinct provider threads on one adapter instance, both recorded on the one `sessions` entity's participating-agents/thread-reference list. Already worked structurally (`Session.providerThreadRefs` is keyed by `agentId`, not global) — confirmed and unit-tested: "two agents on the same account get independent provider threads within one session" (`tests/unit/orchestration/handlePrompt.test.ts`).
- [x] T032 [US2] Server-side `@alias` routing and client-side mention autocomplete are implemented. The user confirmed agent switching; autocomplete-specific and full isolation acceptance are not implied by that report.
- [x] T033 [US2] Evaluate whether independent-thread context leakage between the two aliases constitutes the concrete trigger for founding `context` (per `docs/architecture.md`) — if so, found it here with exactly the scope needed, not speculatively broader. **Founded `src/context/context.ts`**, scoped to exactly two concrete needs hit this pass: team-awareness introduction text (`buildAgentIntroduction`) and delegation's task-relevant summary (`buildTaskRelevantSummary`, Phase 5). See DEVELOPMENT.md's current section for the full rationale.
- [x] T034 [P] [US2] Unit + integration tests for two-thread isolation (no state bleed between aliases sharing one account). "two agents on the same account get independent provider threads within one session" and "switching agents does not overwrite or reuse another agent's thread" (`tests/unit/orchestration/handlePrompt.test.ts`).
- [ ] T035 [US2] Complete two-aliases/one-account E2E: distinct instructions and thread context, no transcript leakage, follow-up and reload. Basic agent switching was user-verified; automated isolation tests alone do not complete this task.

**Target checkpoint (pending T035)**: verified two-agent identity and thread isolation on top of Story 1.

## Phase 5: User Story 3 - Basic delegation between two agents (Priority: P3)

**Goal**: manual delegation between the two Codex-bound agent aliases from Story 2, with multi-layered, non-escalating permission re-evaluation (spec.md Story 3, rescoped — no longer blocked on a second provider, since Claude is deferred past MVP per the resolved FR-008).

- [x] T041 [US3] Found `context` (if not already founded in Phase 4) scoped to task-relevant summary construction for delegation handoff — same-provider scope for Phase 1; cross-provider is Phase 2's concrete trigger to extend it, not a speculative surface built now. `context.buildTaskRelevantSummary(fromAgent, taskDescription)` — deliberately minimal: task description + one-line attribution, never the delegating agent's transcript.
- [ ] T042 [US3] Full multi-layer delegation authorization remains incomplete. The receiving agent's independent `delegationAuthorization`, workspace trust, account/provider bindings, session workspace, active-task boundaries and native sandbox checks are enforced. Configurable global/account/session/task policy inputs have no defined rules or schema yet. Do not equate an approval dialog with these authorization checks or mark the seven-layer requirement complete.
- [x] T043 [US3] Manual and `delegate_to_agent` delegation use receiving-agent authorization, task summary, session workspace and independent provider thread. Active children link to their parent task for cancellation; task/history provenance and partial results persist. Full policy remains T042; live acceptance remains T045.
- [x] T044 [P] [US3] Unit tests: `evaluateDelegatedAction`'s stricter-policy-never-escalates case (`tests/unit/permissions/permissions.test.ts`), plus `orchestration.delegate`'s self-delegation/deny/ask/approve paths (`tests/unit/orchestration/delegate.test.ts`) — this is `spec.md`'s SC-004.
- [ ] T045 [US3] Complete real manual and agent-initiated delegation acceptance: actual tool call/result, ask/deny behavior, parent cancellation during a child/approval, persisted outcomes and no circular calls. Existing orchestration/process fixtures do not complete F5 acceptance.

**Target checkpoint (pending T042/T045)**: authorized, verified delegation within the Codex-only MVP.

## Phase 2 (post-MVP) preview — not scheduled in this task file

- `providers/claude`: adapter implementing the core contract plus declared capabilities (`cancel`, `resumeSession`, `requestCompaction`, `resolvePermissionRequest`; `readQuota` explicitly declared **unsupported**, never a placeholder) — API-key auth only, per resolved FR-008/`docs/security.md`. Unlocks a Phase 2 cross-provider delegation story, re-using the same `permissions`/`context` machinery built in Phase 5 above.
- `providers/copilot`: adapter via the Copilot SDK, pending the GitHub ToS text review noted in `docs/security.md`.

## Phase 6: Polish & Cross-Cutting

- [ ] T050 [P] Provider-unavailable surfacing review. Codex process exit, request rejection, connect failure and UI error paths are implemented/tested; complete the remaining runtime/host review before closing. Claude/Copilot portions are deferred with those integrations, not current implementations.
- [ ] T051 [P] Capability/documentation drift review remains open. Codex is the only implemented provider; its pinned-runtime checks pass. No fresh external capability/terms research was done during stabilization; Claude/Copilot review stays deferred.
- [ ] T052 Documentation reconciliation is partial: task status and authoritative handover are updated. `docs/architecture.md` contains design-level module boundaries and future-provider request traces as well as implemented increments; a complete module-table/trace audit remains open.
- [x] T053 [P] `.vscode/launch.json` + `.vscode/tasks.json`: F5 launches an Extension Development Host via `--extensionDevelopmentPath`, `preLaunchTask` runs `npm run compile`. Verified the underlying compile step succeeds; `.vscode/` excluded from the packaged `.vsix`.
- [x] T054 [P] Restored activation/disposal wiring coverage by bundling the real composition root with esbuild and supplying mocked VS Code APIs through a Node VM harness. This is a host-level unit test, not a real Extension Host activation test; actual F5 acceptance remains in T026.
- [x] T055 [P] Packaging was previously built and inspected on darwin-arm64 (~139.6 MB, native executable present with executable permissions). The latest icon correction has manifest-path checks and a successful compile; repackage before distributing it. Other platforms remain unverified.

- [x] T056 Correct experimental initialization, dynamic-tool result schemas and strict fake capability enforcement. Add pinned-runtime no-inference capability/native-filesystem smoke tests.
- [x] T057 Persist automatic and explicit workspace selection; enforce workspace-free native restrictions. Persist submissions before connection and retain partial output on interruption. Host/fixture/native-runtime tested; visual/live acceptance remains T026/T035/T045.
- [x] T058 Basic persistent task outcomes/parentage/partial results, restart recovery, active-ancestor cycle rejection, parent cancellation and configurable timeout policies. Defaults impose no execution deadline. This does not implement a general delegation-chain budget or the remaining T042/T059 policies.
- [ ] T059 Define and implement remaining task retry, decision and checkpoint requirements. No retry behavior or policy schema is assumed.

- [x] T060 [US1] Safe token-based Markdown DOM rendering, local bundle/CSP, code copying/highlighting and host-validated file/line references; renderer and host regression tests.
- [x] T061 [US1] Inline independently identified native v2 approvals with numbered schema-derived choices, context and expandable commands; persisted native execution/response segments and streaming-boundary regressions.
- [ ] T062 [US1] Run the presentation F5 checklist in DEVELOPMENT.md, including real offered approval choices, narrow layouts, scrolling, code copy and file links. DOM fixtures do not complete visual/live acceptance.

- [x] T063 [US1] Compact per-agent shield, persisted conversation overrides and reset, explicit full-access consent, concise inspectable approvals and grouped activity; regression tests preserve default/session isolation and native semantics.
- [x] T064 [US1] Raw-code and original-Markdown clipboard actions with VS Code acknowledgement, temporary feedback, hover/focus accessibility and regression tests; never execute copied content.
- [ ] T065 [US1] Run the new refinement F5 checklist: independent session permissions, full-access warning/cancellation, compact approvals, real OS clipboard, keyboard/selection, streaming and narrow layouts.

- [x] T066 [US1] Compact acknowledged copy icons, reusable language headers, inert proposed diff colors and persisted provider file summaries/counts; workspace-scoped native Git comparisons and regression tests without repository mutation.
- [ ] T067 [US1] Run the content-presentation F5 checklist: narrow headers, real clipboard, selection/keyboard/streaming, proposed/applied provenance and native Git add/update/delete/rename comparisons with existing staged and unstaged changes.

## Dependencies & Execution Order

Phase 1 → Phase 2 (blocking) → Phase 3 (US1) → Phase 4 (US2, depends on US1's orchestration plumbing) → Phase 5 (US3, depends on US1+US2 — deferred past MVP per resolved FR-008 only insofar as it was originally cross-provider; rescoped to same-provider, so not blocked by FR-008 anymore) → Phase 6. **The real Codex transport (T014b) blocks T025/T026/T020 specifically, not the rest of Phases 2–5**, which proceed against the fake adapter.

## Parallel Opportunities

Within Phase 2: T010–T012 (storage, accounts, agents) have no cross-dependency and can proceed in parallel; T014a (provider contract) has no dependency at all and can proceed immediately; T014b (real adapter) waits on the user's integration-mechanism decision. Within each story phase, test tasks marked `[P]` can proceed alongside their corresponding implementation task once that task's interface is stable.

## Implementation Strategy

MVP-first, strictly in story-priority order (US1 → US2 → US3), each with its own checkpoint — consistent with `spec.md`'s requirement that each story be independently testable and independently demoable. The entire MVP (US1–US3) is Codex-only; the Phase 2 preview above starts only after this MVP ships.
