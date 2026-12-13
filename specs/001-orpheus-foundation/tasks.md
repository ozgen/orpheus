# Tasks: Orpheus Foundation

Written by hand in GitHub Spec Kit's tasks-template shape. Task ID format: `[ID] [P?] [Story] Description`, where `[P]` = parallelizable (different files, no dependency) and `[Story]` = `US1`/`US2`/`US3` for traceability to `spec.md`. Tests are included because `spec.md`'s acceptance scenarios amount to an explicit test request (Spec Kit's own rule: tests are optional unless the spec requests them — these scenarios do).

Implementation is approved and underway. Checkboxes below reflect true completion state, updated as work lands — see `DEVELOPMENT.md` for the current narrative status.

## Phase 1: Setup

- [x] T001 Technical stack accepted (TypeScript/VS Code Extension API, `child_process` supervision, JSON/JSONL storage, webview UI) per `plan.md` Technical Context.
- [x] T002 [P] Initialize the VS Code extension project skeleton (`package.json`, `tsconfig.json`, extension manifest, `esbuild.js`, `eslint.config.js`, `.prettierrc.json`, `.vscodeignore`). `npm run compile` produces `dist/extension.js`.
- [x] T003 [P] Set up the `tests/` tree (`tests/unit/{agents,sessions,orchestration}`) — Node's built-in `node:test` via `--experimental-strip-types`, no added framework.

## Phase 2: Foundational (blocking — no user story work until complete)

- [x] T010 `storage`: leaf persistence boundary — `FileStorage` (read/write JSON for whatever shape is handed to it; no entity knowledge).
- [x] T011 `accounts`: `AccountStore` — models one credential per provider, persists the opaque handle via `storage`. **Scope note**: only storage/CRUD; driving Codex's actual sanctioned auth flow is part of T014b (blocked).
- [x] T012 `agents`: `AgentStore` — CRUD for agent config (alias, bound account id, provider id, instructions, model/reasoning); validates the bound account exists; rejects duplicate aliases; persists via `storage`.
- [x] T013 `sessions`: `SessionStore` — Session entity (history, participating agents, provider thread references); persist via `storage`. **Scope note**: task state/delegation records/checkpoints fields will be added when Phase 5 needs them, not spoken for speculatively now.
- [x] T014a `providers/provider.contract.ts`: the capability-discovery contract (`connect`, `submitPrompt`, `streamResponse`, capability map for `cancel`/`resumeSession`/`requestCompaction`/`readQuota`/`resolvePermissionRequest`) — provider-agnostic, no real transport.
- [x] T014b `providers/codex` **real adapter** — Option A selected and implemented: `@openai/codex` npm package (pinned `0.177.4`) for platform-binary distribution + `binaryResolver.ts`/`jsonRpcClient.ts`/`codexAdapter.ts` talking directly to `codex app-server` over NDJSON JSON-RPC. `cancel` (`turn/interrupt`) required and implemented. `connect`/`account/read`/`account/rateLimits/read`/`model/list` shapes **live-verified** (read-only handshake probes against the real installed binary — see `docs/provider-capabilities.md` §2b). `thread/start`/`turn/start`/`turn/interrupt`/`thread/resume`/`thread/compact/start`/approval-response remain **documented-only**, exercised against the fake fixture server, not yet against a real account (deliberately not probed live — would invoke the agent). SIWC OAuth/PKCE sign-in flow built in `codexAuth.ts`, not yet exercised (requires the user's own interactive browser step).
- [x] T015 `extension.ts`: activation/deactivation lifecycle stub — no business logic. Composition-root wiring to the real adapter deferred to when `ui`/ wiring work begins.

**Checkpoint reached**: `npm run typecheck && npm run lint && npm test` all pass (31/32; 1 explicitly skipped — the gated real-provider test). The real Codex adapter exists and is exercised against a fake fixture server; no live account has been touched beyond read-only handshake probes run with the user's explicit sign-off (see `DEVELOPMENT.md`).

## Phase 3: User Story 1 - Configure one agent on one account and talk to it (Priority: P1)

**Goal**: end-to-end single-agent chat turn, streaming, cancellation, resume across restart (spec.md Story 1).

- [ ] T020 [US1] `ui`: minimal chat view (webview) — input box, streamed output rendering, cancel control. **Deferred** — the user's priority order puts the chat webview near the end of this effort; not part of the current increment.
- [x] T021 [US1] `orchestration.handlePrompt(sessionId, agentAlias, text)`: resolves agent via `agents`, resolves/opens thread via `sessions` + the injected adapter. **Built and unit-tested against the fake adapter only** — real streaming to a real `ui` waits on T014b/T020.
- [x] T022 [US1] `orchestration.cancel(sessionId, agentAlias)`: capability-checks `cancel` on the adapter before calling it; throws a clear error when unsupported. **Unit-tested against the fake; not wired to a real `ui` yet.**
- [x] T023 [US1] Session resume: unit-tested via a fresh `SessionStore` instance over the same storage dir, confirming thread-ref/history integrity — simulates the restart case without a running extension host.
- [x] T024 [P] [US1] Unit tests: `agents` resolution (incl. duplicate-alias and unknown-account rejection), `sessions` append/persist round-trip, `orchestration.handlePrompt`/`cancel` against `fakeCodexAdapter.ts` — 9 tests, all passing.
- [x] T025 [P] [US1] Integration test: `providers/codex` against `tests/fixtures/codex/fakeAppServer.ts` (prompt submit, stream, cancel, resume, compaction, quota, permission-response, concurrent threads) — no live account. 10 tests, all passing. Real-provider tier (`tests/integration/providers-codex/liveCodex.test.ts`) exists, gated behind `ORPHEUS_LIVE_CODEX=1`, reported as a visible skip in this environment.
- [ ] T026 [US1] E2E: `story-1-single-agent-chat` — acceptance scenarios 1–3 from `spec.md`. **Blocked on T020** (no `ui` yet).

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
- [x] T053 [P] `.vscode/launch.json` + `.vscode/tasks.json`: F5 launches an Extension Development Host via `--extensionDevelopmentPath`, `preLaunchTask` runs `npm run compile`. Verified the underlying compile step succeeds; `.vscode/` excluded from the packaged `.vsix`.
- [x] T054 [P] Unit test of `activate()`/`deactivate()` (`tests/unit/extension/activation.test.ts`) — explicitly labeled as a unit test of the functions, not a VS Code Extension Host activation test; requires `type { } from 'vscode'` (type-only import) in `extension.ts` so the test runs without a real `vscode` module.
- [x] T055 [P] Packaging verification: `npm run package` succeeds; `.vsix` contents inspected directly (extracted, not assumed) to confirm the native `codex` binary and its executable bit survive at the path `binaryResolver.ts` resolves. Flagged: package size ~139 MB (driven by `@openai/codex-darwin-arm64`'s bundled voice/ripgrep/code-mode-host assets beyond the `codex` binary itself) — worth a future look, not solved in this pass. `@openai/codex`'s own license notice: no separate `LICENSE` file ships in its npm tarball (confirmed by extracting it) — its `package.json` `"license": "Apache-2.0"` field is what's preserved; nothing was stripped by `.vscodeignore`.

## Dependencies & Execution Order

Phase 1 → Phase 2 (blocking) → Phase 3 (US1) → Phase 4 (US2, depends on US1's orchestration plumbing) → Phase 5 (US3, depends on US1+US2 — deferred past MVP per resolved FR-008 only insofar as it was originally cross-provider; rescoped to same-provider, so not blocked by FR-008 anymore) → Phase 6. **The real Codex transport (T014b) blocks T025/T026/T020 specifically, not the rest of Phases 2–5**, which proceed against the fake adapter.

## Parallel Opportunities

Within Phase 2: T010–T012 (storage, accounts, agents) have no cross-dependency and can proceed in parallel; T014a (provider contract) has no dependency at all and can proceed immediately; T014b (real adapter) waits on the user's integration-mechanism decision. Within each story phase, test tasks marked `[P]` can proceed alongside their corresponding implementation task once that task's interface is stable.

## Implementation Strategy

MVP-first, strictly in story-priority order (US1 → US2 → US3), each with its own checkpoint — consistent with `spec.md`'s requirement that each story be independently testable and independently demoable. The entire MVP (US1–US3) is Codex-only; the Phase 2 preview above starts only after this MVP ships.
