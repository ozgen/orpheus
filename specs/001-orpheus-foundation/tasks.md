# Tasks: Orpheus Foundation

Written by hand in GitHub Spec Kit's tasks-template shape. Task ID format: `[ID] [P?] [Story] Description`, where `[P]` = parallelizable (different files, no dependency) and `[Story]` = `US1`/`US2`/`US3` for traceability to `spec.md`. Tests are included because `spec.md`'s acceptance scenarios amount to an explicit test request (Spec Kit's own rule: tests are optional unless the spec requests them — these scenarios do).

This is a task breakdown for planning purposes. **No implementation starts from this file without separate approval** — it documents what Phase 1 would consist of, consistent with the discovery phase's standing restriction on production code.

## Phase 1: Setup

- [x] T001 Technical stack accepted (TypeScript/VS Code Extension API, `child_process` supervision, JSON/JSONL storage, webview UI) per `plan.md` Technical Context.
- [ ] T002 [P] Initialize the VS Code extension project skeleton (`package.json`, `tsconfig.json`, extension manifest).
- [ ] T003 [P] Set up the `tests/` tree shape from `docs/architecture.md` (empty `unit/`, `integration/`, `e2e/`, `fixtures/` directories) once a testing framework is chosen.

## Phase 2: Foundational (blocking — no user story work until complete)

- [ ] T010 `storage`: leaf persistence boundary — read/write JSON(L) for whatever shape is handed to it; no entity knowledge.
- [ ] T011 `accounts`: model one Codex credential; drive Codex's sanctioned auth flow (ChatGPT sign-in or SIWC `ACCESS_TOKEN`); persist the opaque handle via `storage`.
- [ ] T012 `agents`: CRUD for agent config (alias, bound account id, provider id, instructions, model/reasoning, permission policy); persist via `storage`.
- [ ] T013 `sessions`: Session entity (history, participating agents, provider thread references, task state, delegation records, checkpoints); persist via `storage`.
- [ ] T014 `providers/codex`: adapter implementing the core contract (`connect`, `submitPrompt`, `streamResponse`) plus required capability `cancel` (`turn/interrupt`) and declared capabilities `resumeSession`, `requestCompaction`, `readQuota` (`account/rateLimits/read`, flagging the SIWC-scoping caveat from `docs/provider-capabilities.md`), `resolvePermissionRequest`.
- [ ] T015 `extension.ts`: activation/deactivation lifecycle, composition root wiring the modules above — no business logic.

**Checkpoint**: a Codex-bound account and one agent config can be created and persisted; the adapter can connect and report its declared capabilities. No chat UI yet.

## Phase 3: User Story 1 - Configure one agent on one account and talk to it (Priority: P1)

**Goal**: end-to-end single-agent chat turn, streaming, cancellation, resume across restart (spec.md Story 1).

- [ ] T020 [US1] `ui`: minimal chat view (webview) — input box, streamed output rendering, cancel control.
- [ ] T021 [US1] `orchestration.handlePrompt(sessionId, text)`: resolve agent via `agents`, resolve/open thread via `sessions` + `providers/codex`, stream response back to `ui`, append history via `sessions`.
- [ ] T022 [US1] `orchestration.cancel(sessionId)`: capability-check `cancel` on the adapter before calling it; wire to `ui`'s cancel control.
- [ ] T023 [US1] Session resume: reopen a persisted session after a simulated VS Code restart and confirm history/thread reference integrity.
- [ ] T024 [P] [US1] Unit tests: `agents` resolution, `sessions` append/persist round-trip, `orchestration.handlePrompt` against a faked Codex adapter.
- [ ] T025 [P] [US1] Integration test: `providers/codex` against recorded app-server fixtures (prompt submit, stream, cancel, resume) — no live account.
- [ ] T026 [US1] E2E: `story-1-single-agent-chat` — acceptance scenarios 1–3 from `spec.md`.

**Checkpoint**: Story 1 is independently demoable — one provider, one account, one agent, streaming, cancellation, persistence.

## Phase 4: User Story 2 - Two logical agents, one account, one session (Priority: P2)

**Goal**: two aliases bound to one account, addressed within one session, each with distinct instructions (spec.md Story 2).

- [ ] T030 [US2] `agents`: support a second alias bound to the same account id; validate no provider-level conflict.
- [ ] T031 [US2] `orchestration`: open and track two distinct provider threads on one adapter instance, both recorded on the one `sessions` entity's participating-agents/thread-reference list.
- [ ] T032 [US2] `ui`: `@alias` addressing — route a prompt to the correct agent/thread based on the mentioned alias.
- [ ] T033 [US2] Evaluate whether independent-thread context leakage between the two aliases constitutes the concrete trigger for founding `context` (per `docs/architecture.md`) — if so, found it here with exactly the scope needed, not speculatively broader.
- [ ] T034 [P] [US2] Unit + integration tests for two-thread isolation (no state bleed between aliases sharing one account).
- [ ] T035 [US2] E2E: `story-2-two-aliases-one-account` — acceptance scenarios 1–2 from `spec.md`.

**Checkpoint**: Story 2 is independently demoable on top of Story 1's infrastructure.

## Phase 5: User Story 3 - Basic delegation between two agents (Priority: P3)

**Goal**: manual delegation between the two Codex-bound agent aliases from Story 2, with multi-layered, non-escalating permission re-evaluation (spec.md Story 3, rescoped — no longer blocked on a second provider, since Claude is deferred past MVP per the resolved FR-008).

- [ ] T041 [US3] Found `context` (if not already founded in Phase 4) scoped to task-relevant summary construction for delegation handoff — same-provider scope for Phase 1; cross-provider is Phase 2's concrete trigger to extend it, not a speculative surface built now.
- [ ] T042 [US3] `permissions.evaluateDelegatedAction`: multi-layered check (global, workspace, account, session, provider, task, receiving-agent policy), most-restrictive-wins, never escalating relative to the receiving agent's own baseline.
- [ ] T043 [US3] `orchestration.delegate(sessionId, fromAgent, toAgent, taskDescription)`: wire `context` → `permissions` → `ui` (for "ask" decisions) → `providers/codex` (second thread, same adapter instance) → `sessions` recording, per the request trace in `docs/architecture.md`.
- [ ] T044 [P] [US3] Unit tests: `permissions.evaluateDelegatedAction` with at least one case where the receiving agent's mode is stricter than the delegating agent's (must block/prompt, never auto-approve) — this is `spec.md`'s SC-004.
- [ ] T045 [US3] E2E: `story-3-manual-delegation` — acceptance scenarios 1–2 from `spec.md`.

**Checkpoint**: Story 3 is independently demoable on top of Stories 1–2's infrastructure, entirely within the Codex-only MVP.

## Phase 2 (post-MVP) preview — not scheduled in this task file

- `providers/claude`: adapter implementing the core contract plus declared capabilities (`cancel`, `resumeSession`, `requestCompaction`, `resolvePermissionRequest`; `readQuota` explicitly declared **unsupported**, never a placeholder) — API-key auth only, per resolved FR-008/`docs/security.md`. Unlocks a Phase 2 cross-provider delegation story, re-using the same `permissions`/`context` machinery built in Phase 5 above.
- `providers/copilot`: adapter via the Copilot SDK, pending the GitHub ToS text review noted in `docs/security.md`.

## Phase 6: Polish & Cross-Cutting

- [ ] T050 [P] Non-silent error surfacing when a bound provider process is unavailable (FR-009) — all three adapters.
- [ ] T051 [P] Review all three adapters' capability declarations against `docs/provider-capabilities.md` for drift since the discovery phase (provider docs are known to churn).
- [ ] T052 Documentation pass: confirm `docs/architecture.md`'s module table and request traces still match what was actually built; update if implementation surfaced a deviation (per the plan's "if a different structure is necessary, explain the reason" rule).

## Dependencies & Execution Order

Phase 1 → Phase 2 (blocking) → Phase 3 (US1) → Phase 4 (US2, depends on US1's chat/orchestration plumbing) → Phase 5 (US3, depends on US1+US2, blocked on FR-008) → Phase 6.

## Parallel Opportunities

Within Phase 2: T010–T012 (storage, accounts, agents) have no cross-dependency and can proceed in parallel; T014 (provider adapter) can proceed in parallel with those once T010 (storage) exists. Within each story phase, test tasks marked `[P]` can proceed alongside their corresponding implementation task once that task's interface is stable.

## Implementation Strategy

MVP-first, strictly in story-priority order (US1 → US2 → US3), each with its own checkpoint — consistent with `spec.md`'s requirement that each story be independently testable and independently demoable. The entire MVP (US1–US3) is Codex-only; the Phase 2 preview above starts only after this MVP ships.
