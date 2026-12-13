# Tasks: Orpheus Foundation

Written by hand in GitHub Spec Kit's tasks-template shape. Task ID format: `[ID] [P?] [Story] Description`, where `[P]` = parallelizable (different files, no dependency) and `[Story]` = `US1`/`US2`/`US3` for traceability to `spec.md`. Tests are included because `spec.md`'s acceptance scenarios amount to an explicit test request (Spec Kit's own rule: tests are optional unless the spec requests them — these scenarios do).

Implementation is approved and underway. Checkboxes below reflect true completion state, updated as work lands — see `DEVELOPMENT.md` for the current narrative status.

## Composer permission and reusable-content refinement (current)

The shield control derives effective settings per agent and edits conversation
settings separately from persistent defaults. Full access requires explicit risk
confirmation and uses pinned native shapes. Approval text is shorter while exact
responses and inspectable operations remain intact. Clipboard actions copy raw
code or original response Markdown, with success acknowledged by VS Code. No new
dependency or architecture is introduced. Automated checks pass; new visual/live
acceptance remains in DEVELOPMENT.md and T065.

## Chat presentation increment (current)

The maintainer confirmed the previous build's basic chat, repository context,
file modification, agent switching and approval requests via F5. The current
increment adds safe Markdown, inline provider-scoped approval options, persisted
execution activity/response segments, file-and-line links and a compact composer.
The only new runtime dependency, marked 18.4.1, was explicitly approved. This
increment's visual/live acceptance remains open and is listed in DEVELOPMENT.md.

## Codex runtime-regression correction (current)

The pinned runtime now negotiates experimental capabilities before dynamic-tool
registration. Real no-inference tests cover the original rejection and native
workspace-free filesystem restrictions; fixture tests cover callback/result routing
and nested same-client dispatch. User messages persist before connection. Basic
persistent task lifecycle, linked cancellation, cycle rejection, restart recovery,
and configurable execution/connection/protocol/inactivity timeouts are implemented.
Execution timeouts default to disabled globally and per-agent overrides are optional.
Bundled mocked-host tests restore activation and UI host-flow coverage. Live-provider
and actual F5 UI acceptance remain open. See DEVELOPMENT.md for exact test evidence.

## Takeover milestone — 2026-12-13

Native wire shapes were corrected against schemas from pinned 0.177.4. SIWC now
has an explicit Responses provider, isolated homes and validated OAuth identity.
Native approval handling is implemented with read-only/on-request security selected
by the user; live sandbox and approval verification remains pending. UI now has a
bottom composer, persistent conversations, catalog pickers and native title actions.
Minimum VS Code 1.106 and Secondary Side Bar placement were explicitly approved.
See DEVELOPMENT.md's current section for verification evidence and remaining gaps.
No story E2E checkbox is completed based on fixture results alone.

## Claude takeover milestone (current)

Added an editor-toolbar icon (`editor/title` menu, real logo), a dedicated
agent/account management editor-tab panel replacing the InputBox/QuickPick
wizard, per-agent permission mode/approval policy/network access wired through
to `codexAdapter.ts` (schemas verified against `codex app-server generate-ts`
on the pinned binary, not pattern-guessed — caught a real mistake: no
`on-failure` approval value exists), and inline chat approvals supporting
simultaneous requests with native-modal fallback and fail-closed behavior.
T030/T032 below flipped on the strength of this pass's new tests. See
DEVELOPMENT.md's "Claude takeover" section for full detail and what remains
fixture/unit-tested only vs. live-verified.

## Claude takeover — workspace/cwd fix, chat-rendering fix, broken-dialog fix, delegation UX (current)

Manual F5 testing found real bugs, fixed here: cwd resolving to "/" (two
causes — a dropped RPC `cwd` field on `turn/start`, and an unset spawn-level
`cwd`), the user's own message not appearing until streaming started,
inconsistent message indentation, and Rename/Delete silently not working
(root cause: VS Code webviews disable `window.prompt()`/`confirm()` — moved
to native host-side dialogs). Removed the composer's dedicated Delegate
button (internal capability + tests unchanged; reachable via a new
`orpheus.delegateTask` command). Fixed a real conflation bug: delegation
authorization was reading Codex's native `approvalPolicy` instead of its own
dedicated field — added `Agent.delegationAuthorization`, fail-closed when
unset. Verified (via `codex app-server generate-ts`, not guessed) and wired
a genuine agent-initiated delegation path: a `delegate_to_agent` dynamic
tool the model can call directly, plus a verified `additionalContext`
mechanism for refreshing team awareness on existing threads. See
DEVELOPMENT.md's current section for the full breakdown and the manual F5
acceptance checklist — nothing here is claimed live-provider-verified.

## Claude takeover — conversation history, team awareness, delegation

Replaced the QuickPick conversation-history picker with an in-webview list
(back/search/rename/delete, relative timestamps, participant badges) reusing
`SessionStore` exclusively. Founded `src/context/context.ts` and
`src/permissions/permissions.ts` (both previously reserved, never built) for
two concrete needs: automatic team-awareness introductions (injected once per
new Codex thread via `developerInstructions`, never per turn — not a prior
design decision anywhere in docs, net-new scope) and manual agent-to-agent
delegation (`orchestration.delegate`, exactly the signature and request trace
`docs/architecture.md` already specified). Confirmed and tested that
independent per-agent provider threads within one session already worked
structurally (T031/T034). `permissions.evaluateDelegatedAction` is honestly
scoped to the one permission layer with a real config source today — see
T042's note; this is a deliberate reduction from the originally-specified
7-layer check, not an oversight. See DEVELOPMENT.md's current section for the
full breakdown and what still needs a live F5 walkthrough.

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
- [x] T015 `extension.ts`: **composition root wired** — constructs `storage → accounts/agents/sessions → CodexAdapterRegistry → orchestration`, registers the `orpheus.chatView` webview and the `orpheus.signIn`/`orpheus.disconnectAccount`/`orpheus.configureAgent` commands. New `src/providers/codex/codexAdapterRegistry.ts` (account→live-adapter cache) and `src/providers/codex/signInFlow.ts` (`performSignIn`, with rollback) support this; both unit-tested without a real `vscode` module.

**Foundation checkpoint (historical fixture-only results)**: `npm run typecheck && npm run lint && npm test` all pass (41/42; 1 explicitly skipped — the gated real-provider test). The real Codex adapter exists and is exercised against a fake fixture server; no live account has been touched beyond read-only handshake probes run with the user's explicit sign-off (see `DEVELOPMENT.md`).

## Phase 3: User Story 1 - Configure one agent on one account and talk to it (Priority: P1)

**Goal**: end-to-end single-agent chat turn, streaming, cancellation, resume across restart (spec.md Story 1).

- [x] T020 [US1] `ui`: minimal chat view (webview) — `src/ui/{chatProtocol,chatState,chatWebviewHtml,chatViewProvider}.ts` + `media/{chat.js,chat.css}`. Agent picker, streamed output, cancel button, conversation history, connected-accounts list with disconnect, error banner. Native VS Code theme variables throughout, no UI framework. `chatState.ts`'s reducer is unit-tested; the webview glue still requires manual F5 verification (no `vscode`-module-free way to test a real webview).
- [x] T021 [US1] `orchestration.handlePrompt(sessionId, agentAlias, text)`: resolves agent via `agents`, resolves/opens thread via `sessions` + the injected adapter. **Built and unit-tested against the fake adapter only** — real streaming to a real `ui` waits on T014b/T020.
- [x] T022 [US1] `orchestration.cancel(sessionId, agentAlias)`: capability-checks `cancel` on the adapter before calling it; throws a clear error when unsupported. **Wired to the chat stop control; fixture-tested, live cancellation still pending T026.**
- [x] T023 [US1] Session resume: unit-tested via a fresh `SessionStore` instance over the same storage dir, confirming thread-ref/history integrity — simulates the restart case without a running extension host.
- [x] T024 [P] [US1] Unit tests: `agents` resolution (incl. duplicate-alias and unknown-account rejection), `sessions` append/persist round-trip, `orchestration.handlePrompt`/`cancel` against `fakeCodexAdapter.ts` — 9 tests, all passing.
- [x] T025 [P] [US1] Integration test: `providers/codex` against `tests/fixtures/codex/fakeAppServer.ts` (prompt submit, stream, cancel, resume, compaction, quota, permission-response, concurrent threads) — no live account. 10 tests, all passing. Real-provider tier (`tests/integration/providers-codex/liveCodex.test.ts`) exists, gated behind `ORPHEUS_LIVE_CODEX=1`, reported as a visible skip in this environment.
- [ ] T026 [US1] E2E: `story-1-single-agent-chat` — acceptance scenarios 1–3 from `spec.md`. **Requires native protocol/security corrections plus live validation. No longer blocked on T020** (built); now blocked on the user's own interactive SIWC sign-in to run the real F5 walkthrough (sign in → configure agent → prompt → stream → cancel) — see `DEVELOPMENT.md` "Recommended next task."

**Target checkpoint (pending T026)**: Story 1 is independently demoable — one provider, one account, one agent, streaming, cancellation, persistence.

## Phase 4: User Story 2 - Two logical agents, one account, one session (Priority: P2)

**Goal**: two aliases bound to one account, addressed within one session, each with distinct instructions (spec.md Story 2).

- [x] T030 [US2] `agents`: support a second alias bound to the same account id; validate no provider-level conflict. Already worked with no production-code change needed — `AgentStore.create` only enforces global alias uniqueness, not per-account exclusivity. Unit-tested: "multiple agents can share one account and model with independent identities/instructions" (`tests/unit/agents/agents.test.ts`).
- [x] T031 [US2] `orchestration`: open and track two distinct provider threads on one adapter instance, both recorded on the one `sessions` entity's participating-agents/thread-reference list. Already worked structurally (`Session.providerThreadRefs` is keyed by `agentId`, not global) — confirmed and unit-tested: "two agents on the same account get independent provider threads within one session" (`tests/unit/orchestration/handlePrompt.test.ts`).
- [x] T032 [US2] `ui`: `@alias` addressing — route a prompt to the correct agent/thread based on the mentioned alias. Server-side parsing already existed in `chatViewProvider.submitPrompt`; this pass added client-side `@mention` autocomplete in `media/chat.js` (no protocol change — matches the existing `@alias ` prefix convention). Manual-F5-verified only, same as the rest of the webview layer.
- [x] T033 [US2] Evaluate whether independent-thread context leakage between the two aliases constitutes the concrete trigger for founding `context` (per `docs/architecture.md`) — if so, found it here with exactly the scope needed, not speculatively broader. **Founded `src/context/context.ts`**, scoped to exactly two concrete needs hit this pass: team-awareness introduction text (`buildAgentIntroduction`) and delegation's task-relevant summary (`buildTaskRelevantSummary`, Phase 5). See DEVELOPMENT.md's current section for the full rationale.
- [x] T034 [P] [US2] Unit + integration tests for two-thread isolation (no state bleed between aliases sharing one account). "two agents on the same account get independent provider threads within one session" and "switching agents does not overwrite or reuse another agent's thread" (`tests/unit/orchestration/handlePrompt.test.ts`).
- [ ] T035 [US2] E2E: `story-2-two-aliases-one-account` — acceptance scenarios 1–2 from `spec.md`. Fixture/unit-tested only — not satisfied by T031/T034 alone; needs a real F5 walkthrough.

**Checkpoint**: Story 2 is independently demoable on top of Story 1's infrastructure.

## Phase 5: User Story 3 - Basic delegation between two agents (Priority: P3)

**Goal**: manual delegation between the two Codex-bound agent aliases from Story 2, with multi-layered, non-escalating permission re-evaluation (spec.md Story 3, rescoped — no longer blocked on a second provider, since Claude is deferred past MVP per the resolved FR-008).

- [x] T041 [US3] Found `context` (if not already founded in Phase 4) scoped to task-relevant summary construction for delegation handoff — same-provider scope for Phase 1; cross-provider is Phase 2's concrete trigger to extend it, not a speculative surface built now. `context.buildTaskRelevantSummary(fromAgent, taskDescription)` — deliberately minimal: task description + one-line attribution, never the delegating agent's transcript.
- [ ] T042 [US3] Full multi-layer delegation authorization remains incomplete. The receiving agent's independent `delegationAuthorization`, workspace trust, account/provider bindings, session workspace, active-task boundaries and native sandbox checks are enforced. Configurable global/account/session/task policy inputs have no defined rules or schema yet. Do not equate an approval dialog with these authorization checks or mark the seven-layer requirement complete.
- [x] T043 [US3] `orchestration.delegate(sessionId, fromAgent, toAgent, taskDescription)`: implemented exactly per the request trace in `docs/architecture.md` — `context.buildTaskRelevantSummary` → `permissions.evaluateDelegatedAction` → (on "ask") `ui` via the existing `pendingApprovals` inline-approval mechanism (no second approval UI) → `providers/codex` (second thread, same adapter instance, via the shared `runTurn` helper `handlePrompt` also uses) → `sessions` recording (`SessionHistoryEntry.delegatedBy`).
- [x] T044 [P] [US3] Unit tests: `evaluateDelegatedAction`'s stricter-policy-never-escalates case (`tests/unit/permissions/permissions.test.ts`), plus `orchestration.delegate`'s self-delegation/deny/ask/approve paths (`tests/unit/orchestration/delegate.test.ts`) — this is `spec.md`'s SC-004.
- [ ] T045 [US3] E2E: `story-3-manual-delegation` — acceptance scenarios 1–2 from `spec.md`. Fixture/unit-tested only — needs a real F5 walkthrough with the user, including the inline delegation-approval banner.

**Checkpoint**: Story 3 is independently demoable on top of Stories 1–2's infrastructure, entirely within the Codex-only MVP.

## Phase 2 (post-MVP) preview — not scheduled in this task file

- `providers/claude`: adapter implementing the core contract plus declared capabilities (`cancel`, `resumeSession`, `requestCompaction`, `resolvePermissionRequest`; `readQuota` explicitly declared **unsupported**, never a placeholder) — API-key auth only, per resolved FR-008/`docs/security.md`. Unlocks a Phase 2 cross-provider delegation story, re-using the same `permissions`/`context` machinery built in Phase 5 above.
- `providers/copilot`: adapter via the Copilot SDK, pending the GitHub ToS text review noted in `docs/security.md`.

## Phase 6: Polish & Cross-Cutting

- [ ] T050 [P] Non-silent error surfacing when a bound provider process is unavailable (FR-009) — all three adapters.
- [ ] T051 [P] Review all three adapters' capability declarations against `docs/provider-capabilities.md` for drift since the discovery phase (provider docs are known to churn).
- [ ] T052 Documentation pass: confirm `docs/architecture.md`'s module table and request traces still match what was actually built; update if implementation surfaced a deviation (per the plan's "if a different structure is necessary, explain the reason" rule).
- [x] T053 [P] `.vscode/launch.json` + `.vscode/tasks.json`: F5 launches an Extension Development Host via `--extensionDevelopmentPath`, `preLaunchTask` runs `npm run compile`. Verified the underlying compile step succeeds; `.vscode/` excluded from the packaged `.vsix`.
- [x] T054 [P] Restored activation/disposal wiring coverage by bundling the real composition root with esbuild and supplying mocked VS Code APIs through a Node VM harness. This is a host-level unit test, not a real Extension Host activation test; actual F5 acceptance remains in T026.
- [x] T055 [P] Packaging verification: `npm run package` succeeds; `.vsix` contents inspected directly (extracted, not assumed) to confirm the native `codex` binary and its executable bit survive at the path `binaryResolver.ts` resolves. Flagged: package size ~139 MB (driven by `@openai/codex-darwin-arm64`'s bundled voice/ripgrep/code-mode-host assets beyond the `codex` binary itself) — worth a future look, not solved in this pass. `@openai/codex`'s own license notice: no separate `LICENSE` file ships in its npm tarball (confirmed by extracting it) — its `package.json` `"license": "Apache-2.0"` field is what's preserved; nothing was stripped by `.vscodeignore`.

- [x] T056 Correct experimental initialization, dynamic-tool result schemas and strict fake capability enforcement. Add pinned-runtime no-inference capability/native-filesystem smoke tests.
- [x] T057 Persist automatic and explicit workspace selection; enforce workspace-free native restrictions. Persist submissions before connection and retain partial output on interruption. Host/fixture/native-runtime tested; visual/live acceptance remains T026/T035/T045.
- [x] T058 Basic persistent task outcomes/parentage/partial results, restart recovery, cycle rejection, parent cancellation and configurable timeout policies. Defaults impose no execution deadline.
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
