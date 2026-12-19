# Orpheus: Development Status

This file is the handoff point for any agent or developer picking up this work without prior conversation context. Updated after every significant milestone.

## F5 development restored; global ownership removed — 2026-12-20

Compared the working tree with `e39e8cb`. Restored its activation and provider
lifecycle paths, removing global ownership acquisition, inactive UI, storage/secret
fences, lifecycle wrappers and ownership-bound shutdown. The production bundle no
longer imports the experimental ownership/process-cleanup modules. Kept Codex,
Claude and Copilot credential filtering, strict native Claude terminal environment,
the Add account label, diagnostic tests and feasibility findings.

Obsolete `execution-ownership` records are ignored, not removed or unlocked. No
conversations, accounts, credentials or agent configurations were deleted. No OS
restart or lock cleanup is required to activate the restored development build.
The retained ownership modules/tests are diagnostics, not active safeguards.

Verification: installed VS Code 1.150.0 on macOS, one disposable profile, three
sequential development-host start/stop cycles and three real window reloads. All
six activations exercised Chat, Accounts Management and New Chat; previous fixture
conversations survived. An unfinished legacy marker did not block activation.
This used the installed application's extension-development launch mode, not a
literal automated F5 keypress. No provider authentication/inference or existing
user-profile changes occurred. Offline suite: 537 passed, 3 existing skips.
Compile, typecheck, lint, formatting and diff checks passed.

**Unresolved:** startup recovery can interrupt another host's tasks; concurrent
conversation writes/queue claims and global account/agent/grant updates are not
cross-process safe. Revocation and repository-writer protection remain local;
shared native runtime state is not coordinated across windows. These are known
risks, not solved by removing the rejected gate. Use a single development host for
the verification workflow; no global inactive-window restriction is enforced.

Further coordination research, architectural implementation and P1 are stopped.
Earlier ownership/coordination entries below are historical and do not describe
current activation behavior. No dependencies, migration, commit or push.

## Coordination feasibility spike — 2026-12-19

The [comparison and spike report](docs/coordination-feasibility-spike.md) evaluates
P0 reservations, native OS locks, transient loopback exclusion and local transactional
storage. Eight isolated two-process tests passed on macOS. Existing P0 conversation
fencing was reused; real orchestration with fake adapters preserved two concurrent
agents per conversation in each host. No provider authentication/inference occurred.

Recommended candidate: scoped P0 execution reservations plus a short, kernel-held
socket mutex for metadata read/update/replace. This is not a transaction engine or
production approval. Stable endpoint agreement, Windows/Ubuntu exclusion, actual
extension-host compatibility and cross-host SecretStorage/revocation proof remain
open. SQLite was evaluated from documentation only; no database, dependency,
service, migration or production integration was introduced. Full correction and
P1 remain unapproved. The production global activation gate remains unchanged.

## Conversation ownership correction proposed — 2026-12-19

The owner rejected extension-wide inactive windows. The current implementation
still uses that global policy; it has not been removed. The [correction plan](docs/conversation-ownership-correction-plan.md)
proposes conversation writer/executor leases with read-only foreign viewing,
shared metadata/auth transactions, durable revocation barriers and acknowledgements,
cross-host repository reservations and native runtime-state leases. P0 generation,
crash, credential and verified-cleanup safeguards are retained.

Multiple windows must remain active. Shared native runtime concurrency is a
separate verification boundary; the plan makes the initial runtime-busy tradeoff
explicit. Recoverable short metadata/admission gates are a prerequisite spike,
not a capability of the existing lifetime lock. No implementation or P1 work began.
Documentation-only checks are reported with the plan; existing uncommitted source
and documentation changes remain intact.

## P0 review: graceful provider cleanup and reload corrected — 2026-12-19

Root cause: the irreversible ownership flag conflated executable selection and
short-lived native checks/login with unverified long-lived runtime cleanup. Normal
account management could therefore require an OS restart despite completed work.
Deactivation also launched disposal without awaiting it.

Ownership now tracks admitted operations, stops new work, cancels pending auth/tasks,
awaits native terminal closure and registry/adapter/MCP shutdown, then drains writes.
Successful status/quota/login, failed initialization without residual resources and
verified runtime shutdown permit same-boot reload. Cleanup failures remain sticky;
crash recovery, stale-generation fencing and contention protection are unchanged.
Adapter cleanup remains reachable after disconnection. Existing Antigravity process
cleanup is reused for Codex/Claude POSIX groups and Windows tree termination; SDK
Copilot shutdown is awaited. Windows exited-parent cleanup remains fail-closed when
its descendant tree cannot be established. No general process supervisor was added.

Regression: 537 passed, 3 existing skips in the complete offline suite. After the
final shutdown-order correction, 93 focused provider/activation/ownership tests passed.
Composition-root fixture tests prove graceful reacquisition after Claude login/status
and Gemini login/status/quota checks. Real F5 reloads, native authenticated inference,
OS reboot and Windows/Ubuntu live acceptance remain unverified in this review.
See [revised P0 F5 acceptance](docs/public-preview-p0.md). P1 remains deferred.

The earlier blanket OS-restart limitation below is historical and superseded.

## Public preview P0 ownership and credential filtering: 2026-12-19

Implemented the approved single-owner boundary before recovery, stores, providers
and refresh callbacks. Inactive hosts show an explanation and register no provider
or state services. File/secret mutations are fenced at shutdown and pending writes
drain before a clean release. Append-only ownership generations use native boot
identity; no PID, heartbeat or timeout grants takeover.

The owner approved conservative crash recovery after OS restart. Existing provider
APIs do not prove descendant cleanup. Once a runtime may have started, ownership
therefore remains reserved even after ordinary deactivation; native status/login
checks can trigger this rule. Reloading after that point requires an OS restart.
This cost is deliberate, visible and must not be described as automatic cleanup.
See [P0 results and F5 scenarios](docs/public-preview-p0.md).

Codex, Claude and Copilot now remove mixed-case ambient credentials and directory
overrides. Windows environments keep one key per case-insensitive name. Copilot
login and inference share the same provider-local filter. Claude native login uses
strict terminal environment inheritance. Existing permissions/billing gates remain.

P0 diagnostics were replaced by positive ownership, inactive activation, queue,
history, revocation and environment regressions. The P1 tool-name diagnostic remains.
Full offline regression: 531 passed, 3 skipped. All nine ownership regressions
passed after the final graceful process-release case was added. Compile, typecheck,
lint, changed-file formatting and diff checks passed. Actual reboot and Windows/Ubuntu
native acceptance remain open. P1 instructions, discovery, CI, packaging and provider
capability changes were not started. No dependency change, commit, stash, reset or push.

## Public preview stabilization investigation: 2026-12-19

The [stabilization plan](docs/public-preview-stabilization-plan.md) records eight
isolated defect reproductions, provider/package acceptance gates, a proposed
three-OS CI matrix and documentation/Node metadata corrections. The first blocker
is cross-host ownership: recovery, session mutations, queue claims, grant writes
and repository writer reservations do not coordinate across extension hosts.

Recommended for review: one active host per shared storage for the preview;
metadata visibility needs a separate decision before broader discovery. No
production code or active workflow changed. The diagnostic probes assert current
defects, not acceptance. Offline regressions: 518 passed, 3 skipped; compile,
typecheck and lint passed. Existing feasibility-document formatting warning remains.
Windows/Ubuntu, packaging and native live acceptance remain open. No commit.

## README and MCP discovery documentation clarified: 2026-12-17

Updated the README with Gemini (Antigravity)'s implemented scope and verification limits, native authentication ownership, MCP transport settings and current `list_teammates` filtering. Enabling MCP does not expose every configured agent or authorize handoffs; no agent recreation is required. Broader authorized discovery with availability/exclusion reasons remains proposed, not implemented. The [F5 report](docs/antigravity-f5-diagnostics.md) also records misleading agent/authentication and collaboration labels as separate unresolved UI issues.

Documentation-only update. Formatting, README/report link targets and diff checks passed; runtime tests were not repeated. A full handoff scan also found two pre-existing references to missing `specs/001-orpheus-foundation/prompt-queue-steering-plan.md`; historical references were left unchanged. Existing source changes and feasibility findings are preserved. No commit.

## Directional discovery and generated-roster consistency: 2026-12-17

Additional F5 results (`@coder` → only `@test`; `@rev` → `@coder`, `@test`) were reproduced. Both callers supply a read-only/no-network inherited ceiling. Codex receivers support it; Copilot and Claude receivers do not. `@gem` remains excluded from production delegation. Directional grants do not imply reverse/transitive permission, and even an explicit grant cannot override provider enforcement. Provider connection status is only a hint, not a discovery gate.

Confirmed defect: generated teammate context advertised the broader configured candidates, while MCP applied a stricter per-caller preview. Both now share the existing eligibility filter; context uses the computed active ceiling. User-authored instructions and existing conversation history are preserved. No additional agent metadata is disclosed and no delegation gate is relaxed. The [report](docs/antigravity-f5-diagnostics.md) evaluates separate authorized discovery with cached availability and sanitized exclusion reasons; unauthorized agents must remain undisclosed.

Saved Gemini sessions were checked again: no newer unfinished task was found. The prior 3m38s turn is completed and its four native HTTP 503/backoff failures remain the established cause. Existing safe progress and cancellation diagnostics are retained; no new authentication or inference was performed.

Tests reproduce both caller rosters, the context/MCP discrepancy, instruction preservation, one-way grants, denial and permission enforcement. **518 passed, three existing skips** in the full suite; **40 targeted discovery/MCP/context tests passed**. Typecheck, lint, compile, changed-file formatting and diff checks passed. No live authentication or inference was performed. No commit.

## F5 teammate filtering and Gemini capacity-delay investigation: 2026-12-17

Root causes were established before source changes. The five-agent roster is filtered by delegation compatibility: `@coder` excludes itself, `@gem` has no production delegation, and `@rev`/`@cla` cannot enforce the inherited read-only/no-network ceiling. `@test` remains a candidate; discovery does not grant execution. Filters and authorization are unchanged. A separate authorized metadata-discovery operation with availability/exclusion reasons is evaluated in the [diagnostic report](docs/antigravity-f5-diagnostics.md); its visibility policy is not invented or implemented.

Saved metadata confirms Gemini's long turn completed in 3m38s. The original runtime log records four HTTP 503 capacity failures and native backoff waits of about 18, 59, 60 and 70 seconds, followed by successful streaming/completion. Orpheus discarded these stderr diagnostics, causing silent Working time. The adapter now surfaces narrowly recognized capacity-retry activity, generic processing progress and safe lifecycle diagnostics, and settles activity on completion/failure/cancellation. Native retry, model selection, permissions, billing and timeout policy remain unchanged. No new live inference or authentication was used.

Verification: **515 passed, three existing skips** in the full regression suite; **21 targeted MCP/ACP tests and nine UI tests passed**. Typecheck, lint, compile, changed-file formatting and diff checks passed. No live overload/cancellation test or new subscription inference was run. See the report for the per-agent explanation, evidence, discovery proposal and F5 steps. No commit.

## Gemini steering controls corrected: 2026-12-17

The Antigravity adapter still reports `steer: false`; native steering has not been verified. The UI nevertheless showed the queued **Steer now** action and could select a global Steer preference for Gemini. Gemini now hides steering controls and labels its active-turn Send action as Queue. Explicit steering shortcuts/host messages are rejected with an explanation and retain the draft; they do not start native inference or silently convert a steering request. Follow-ups still queue normally. Other providers keep their existing steering behavior.

Verification: 65 targeted UI/host tests passed, including Gemini queue/shortcut coverage and existing Codex steering tests. Typecheck, lint, compile, changed-file formatting and diff checks passed. No live authentication/inference, billing or permission change. F5: while Gemini is working, send a follow-up and confirm it queues; no **Steer now** action or Queue/Steer selector should be offered. Actual Gemini steering remains a separate capability verification task. No commit.

## Gemini composer readiness redraw fixed: 2026-12-17

F5 confirmed authentication succeeds and Gemini becomes available, but Send remains disabled until switching agents. The composer render cache included agent identity and execution state but omitted availability. Added availability to its cache key. Readiness changes now update Send and agent status without changing selection or losing the draft; unavailable/unsupported configurations still disable Send. The textarea itself was not disabled.

A DOM regression reproduced the failure before the fix and now covers unavailable → ready, submission, permission blocking, recovery and renewed unavailability with one unchanged selection. Nine targeted UI/extension tests passed. Typecheck, lint, compile, changed-file formatting and diff checks passed; the full suite was not repeated for this one-line UI change. No live authentication or inference was performed. The screenshot's unchecked-Claude warning is separate and does not control Gemini's composer eligibility.

F5: reload the host, keep `@gem` selected, then check its existing authentication if needed. Send must enable as soon as Gemini becomes ready, without switching agents. Model, reasoning, permissions and compaction controls remain disabled for the restricted profile. No commit.

## Antigravity authentication/binding lifecycle fixed: 2026-12-17

Preserved Claude's executable-configuration fix. Reproduced two remaining registry failures with controlled pending metadata checks: successful native sign-in reused a passive check's `mismatch` result instead of performing its binding review; executable-change revalidation could reuse a check invalidated by `shutdown()` and fail with the concurrent-reset error.

Refresh coalescing now accounts for operation generation and review intent. Explicit reviews wait for passive/invalidated work and then read fresh native metadata. Same-generation compatible checks still share work. Invalidated checks cannot publish new quota or link a stale identity. Stop cancels queued reviews; changed identities still require confirmation. Native authentication in progress blocks execution. Account changes now refresh both Management and chat, including quota-driven eligibility changes, without another agent selection.

Targeted regression coverage includes both reproduced failures, persisted binding/reload, declined identity changes, cancelled queued reviews and the actual extension configuration/authentication/quota UI lifecycle. The extension test verifies one configuration revalidation and no inference launch. Tests use disposable fixture profiles; no real Google authentication, credentials or subscription inference was accessed for this fix. Security, native permissions, single-account restrictions and billing gates remain unchanged.

### F5 verification for this fix (pending)

1. Run `npm run compile`, then reload the F5 Extension Development Host. Keep the existing Gemini (Antigravity) account and `@gem`; no account deletion or repeated login is needed.
2. In Management → Accounts, confirm the configured native executable. Set its path through **Set executable path** if needed. Expect one revalidation, the detected version and no concurrent-reset error.
3. Click **Check authentication**. This reviews the existing successful native Google sign-in. Expect authenticated identity, model catalog and structured quota. If a genuine identity change is shown, decline it unless you intend to change the Orpheus binding.
4. Return to the already-selected `@gem`. With the verified runtime/entitlement, positive quota and unchanged policy, it must become available without switching agents or restarting again. A separate permission/version/quota gate must retain its specific blocking reason.
5. Click **Refresh usage** and confirm both views update without opening a login terminal. Reload F5 and check authentication again; the persisted account binding must remain valid.
6. Only if status says authentication is required, use **Authenticate** and complete native sign-in. After **Check native sign-in**, expect the same metadata/eligibility update. Keep authorization codes in the native terminal.
7. Send a short conversation prompt only after readiness is confirmed. File/terminal/web/MCP/delegation tools and model tuning must remain disabled. Do not exhaust quota or enable credits to test this fix.

Verification: **509 passed, three existing skips** in the full regression suite; **14 targeted Antigravity/extension tests passed**. Typecheck, lint, compile, changed-file formatting and diff checks passed. The three skips remain live Codex inference and two disabled native Codex authentication tests. No real F5 walkthrough was run by this agent; use the steps above. The preserved feasibility report retains its pre-existing formatting warnings. No commit, stash, reset or push.

## Antigravity account-operation cancellation fixed: 2026-12-17

Live F5 testing found account/agent creation worked, but every subsequent account operation reported "account operation was cancelled," with runtime/authentication stuck unchecked, models/quota unavailable and chat execution blocked.

**Root cause, confirmed by tracing the lifecycle, not assumed**: setting `orpheus.antigravityExecutablePath` (`configureAntigravityExecutable` in `src/extension.ts`) triggered two uncoordinated flows against the same account at once. Its own code re-checked the account with `refreshAccount(accountId)` right after persisting the setting. Independently, the pre-existing `onDidChangeConfiguration` listener for that same setting reacted to the identical update by calling `antigravityAdapters.shutdown(accountId)` to invalidate stale bindings — which bumps `AntigravityAdapterRegistry`'s generation counter and deletes the account's cached state/quota. `shutdown()`'s work (bump + delete, no native process involved) finishes far faster than `refreshAccount()`'s real `--version`/`login --status`/`models`/`usage --json` subprocess calls, so the re-check's generation check in `refreshAccount`/`ensureConnected` almost always lost the race, threw the generic cancellation error, and left the account's state wiped back to its unchecked default — deterministically, not as a rare flake. The listener itself never re-checked the account after invalidating it, so nothing would recover without this fix. Confirmed against the existing regression (`tests/unit/providers-antigravity/antigravityAdapterRegistry.test.ts`'s "stopping an account invalidates an in-flight metadata connection" case), which already demonstrates `shutdown()` mid-check resets status to `unchecked` — exactly the reported symptom.

Compared against the successful PoC (`experiments/antigravity-acp/poc.mjs`): the PoC never introduced a second automatic revalidation path alongside its own explicit `inspect`/`initialize` commands, so this double-trigger is specific to the permanent adapter's UI wiring, not a difference in detection/authentication logic itself (those are unchanged and still correct).

**Fix** (`src/extension.ts`): removed the redundant, racing `refreshAccount` loop from `configureAntigravityExecutable`; the `onDidChangeConfiguration` listener is now the single authoritative place that invalidates _and_ re-checks each Antigravity account (shutdown → clear thread refs → `refreshAccount(accountId, true)`, sequentially, under the existing authorization lock). No security or billing safeguard was relaxed: the generation-check mechanism, native deny rules, quota/entitlement verification and the single-account/binding-change confirmation are all unchanged — this only removes the self-inflicted race, it does not weaken any gate.

Also reworded the two generic "Gemini (Antigravity) account operation was cancelled" messages (`antigravityAdapterRegistry.ts`'s `refreshAccount`/`ensureConnected`) to name the actual cause and the next action — e.g. "...was reset by a concurrent change (executable path update, stop or reauthentication); check authentication again." — so a legitimate concurrent invalidation (e.g. clicking Stop mid-check, which is expected behavior and still covered by the same regression test) reports something actionable instead of a bare "cancelled". Updated that regression's assertion to match the new wording; no test behavior was weakened.

Verification: full regression suite **504 passed, 3 existing skips** (unchanged baseline); typecheck, lint and changed-file formatting passed (only the pre-existing, deliberately-unreformatted `docs/antigravity-feasibility.md` flags under `format:check`, as before). Not added: a new extension.ts-level fixture test simulating the exact config-change race end-to-end — the existing registry-level test already covers the invalidation invariant the fix depends on, and building a full fake-executable harness for this wiring-only bug was judged not worth the added test surface; flagged here rather than silently skipped. Live F5 re-verification (set the executable path, confirm the account becomes checked/authenticated without a cancellation error, then run the restricted-chat acceptance checklist below) is the next step, left to the maintainer. No commit.

## Antigravity review pass and F5 acceptance checklist: 2026-12-17

Reviewed the Antigravity adapter, runtime helpers, registry and UI wiring below for correctness, security and architectural consistency against the integration plan and PoC report; no defect found. The two identical "await the cached profile promise, then call `prepareAntigravityProfile` again" sequences (`antigravityAdapter.ts`'s `profile()` and `antigravityAdapterRegistry.ts`'s `checkAccount()`) are intentional: the cache only de-duplicates concurrent callers, and the second call re-verifies the owned profile file's on-disk contents at point of use, consistent with this codebase's existing TOCTOU-conscious style (`realpath`/containment checks elsewhere in the same files). Left unchanged.

Production MCP collaboration and delegated execution remain deliberately disabled (`canEnforceDelegation()` returns `false`; chat shows "Gemini (Antigravity) delegation is disabled until permission ceilings are verified."). This is unchanged by this pass: no new live verification of broader permission ceilings, OS sandbox enforcement, or Windows/Ubuntu authenticated operation was performed or claimed. Enabling MCP or delegation requires that live verification first; nothing was enabled speculatively. The isolated experiment (`experiments/antigravity-acp/mcp.mjs`) still reuses an existing `codex` account/agent discriminator as fixture metadata rather than a real Antigravity binding — tracked as a prerequisite for any future production MCP wiring, not something to fix in the fixture itself.

Verification: full regression suite **504 passed, 3 existing skips** (live Codex inference and two pre-existing disabled native Codex authentication cases) — unchanged baseline. Typecheck, lint and changed-file formatting passed; `docs/antigravity-feasibility.md` still flags under `format:check` as before (preserved original report, not reformatted). No source change was made in this pass.

### F5 acceptance: account management (open)

1. Reload F5. Open Management and add a Gemini (Antigravity) account. Confirm the label reads **Gemini (Antigravity)** and the description names one native Google account with multiple agents, no API key.
2. With no native `agy`/`agy.exe` on PATH and no configured path, confirm the account shows unavailable runtime with a reason, and that `Orpheus: Check Antigravity Runtime`-style detection does not silently fall back to another binary.
3. Set `orpheus.antigravityExecutablePath` to the real native executable. Confirm the account's runtime check reports its version and that an invalid configured path fails with no PATH fallback.
4. Trigger native sign-in. Confirm Orpheus shows the explicit "uses your normal OS account... do not select API-key or Cloud project billing" confirmation before opening the native terminal, and that authentication state shows in-progress, then authenticated with the signed-in identity.
5. Confirm quota renders as structured buckets (not a raw percentage guess) and a refresh re-reads quota without re-running sign-in.
6. Try adding a second Gemini (Antigravity) account. Confirm Orpheus refuses with the single-account explanation and does not create a second entry.
7. Change `orpheus.antigravityExecutablePath` to a different real executable/account after one is already linked. Confirm the binding-change confirmation names the old/new identity and warns that existing thread bindings and delegation grants are invalidated; declining must leave the original binding intact.
8. Remove the Orpheus account. Confirm Google sign-out is not triggered (re-adding should not require native re-authentication).
9. Open a workspace without Workspace Trust. Confirm Gemini (Antigravity) refuses with the workspace-trust reason rather than silently degrading.

### F5 acceptance: restricted conversation-only chat (open)

1. With an authenticated, inference-ready account, start a chat with a Gemini (Antigravity) agent. Confirm no model/reasoning-effort/permission-mode selector is exposed beyond native defaults, and the UI states model tuning is not verified.
2. Send a normal prompt. Confirm it streams a real reply, and that only the chat UI (no file/terminal/web/MCP tool activity) appears during the turn.
3. Send a prompt starting with `/`. Confirm Orpheus refuses it client-side as a disabled native slash command, with no native process spawned for it.
4. Start a long-running prompt and cancel it. Confirm the native cancellation acknowledgement is observed (not a forced process kill) and the turn ends cleanly.
5. Reload F5 mid-conversation and resume the same session. Confirm `session/load` recovers prior history and a new prompt still recalls earlier context.
6. While authenticated, exhaust or otherwise reduce native quota to zero (or simulate via the account's quota display) and confirm a new prompt is refused with the unavailable/exhausted-quota reason, not silently queued or retried on API billing.
7. Attempt to use any Orpheus delegation control (discovery, direct delegation, propose/accept a plan task) targeting or from a Gemini (Antigravity) agent. Confirm it is absent or explicitly refused with the "delegation is disabled until permission ceilings are verified" reason — no partial execution.
8. With the native runtime stopped or an unreachable executable, start a new prompt. Confirm failure is reported as unavailable runtime, not a hang or a crash of the chat view.
9. Confirm closing/removing the account or changing the executable path mid-session invalidates the open thread (per item 7 of the account checklist) rather than silently continuing with a stale binding.

## Gemini (Antigravity) integration: 2026-12-17

User authorized permanent account management, multiple agents and chat for verified configurations. Internal provider ID is `antigravity`; the UI label is **Gemini (Antigravity)**. Add account uses the installed native runtime and normal OS authentication. One native Google account is enforced; multiple agents have independent ACP sessions. Executable discovery and the user-level `orpheus.antigravityExecutablePath` setting support macOS, Windows and Ubuntu. Native login requires a separate explicit confirmation. Removing an Orpheus account does not sign out Google.

The official ACP SDK 2.15.0 now implements `ProviderAdapter`/`AdapterRegistry`. Authentication status, native model catalog, structured quota and context, streaming, cancellation and lazy `session/load` recovery are wired through Management and chat. Native credential contents are never read, copied or stored by Orpheus. Existing authentication/settings are preserved.

Security verification found that process-only strict settings before `acp` did not enforce file-read approval. Native deny rules blocked files/commands but did not block `search_web`. Production therefore uses an Orpheus-owned native settings directory and a native custom main agent with default components and external tools removed. This is execution configuration, not account credential isolation. File, terminal, web, MCP and delegation tools are disabled; native internal `manage_task` bookkeeping remains. All permission requests are denied. Unsupported permission tuples, tuning, steering, compaction and delegation stay unavailable. Existing global hooks/MCP/agent/plugin configuration blocks this restricted profile without changing it.

Every prompt checks native Google OAuth identity, runtime version, fresh positive structured quota and the exact owned policy. Credit overages are disabled with the documented `useG1Credits: false`; API model-provider selection and ambient API/ADC/project variables are excluded. ACP must report the live-verified Starter (`free-tier`) entitlement before inference. Unknown versions/tiers, expired authentication, malformed/exhausted quota, changed policy or unexpected tools stop execution. Actual quota exhaustion was not forced; no exhaustive OS sandbox or billing guarantee is claimed.

Production adapter live macOS test with the original 1.5.32 runtime passed: two independent streamed sessions, unavailable file/terminal/web/MCP tools, native cancellation, restart recovery, marker isolation and eight context updates. Weekly quota changed from 92.76319742202759% to 91.56799912452698%. No paid credits, API billing, account switch or authentication modification was enabled. The earlier explicitly approved read-only MCP PoC remains compatibility evidence; production collaboration remains disabled.

Final verification: full regression suite **504 passed, three skipped** (live Codex inference and two pre-existing disabled native Codex authentication cases). Typecheck, lint, compile, changed-file formatting and diff checks passed. Eight isolated PoC regressions also passed. The initial sandboxed suite could not bind local sockets/start restricted native processes; the permitted rerun passed. Repository-wide formatting still flags the preserved original feasibility report; that document was not reformatted. A real VS Code visual/authentication walkthrough was not run. Native Windows/Ubuntu authentication, runtime enforcement, cancellation/cleanup and billing behavior remain unverified. See [PoC report](docs/antigravity-acp-poc.md), [implementation scope](docs/antigravity-integration-plan.md) and [portability](docs/antigravity-portability.md). Original feasibility findings and earlier uncommitted documentation are preserved. No commit.

## Antigravity scoped macOS PoC finalized; integration plan ready for review: 2026-12-17

User authorized exactly one prepared read-only Orpheus MCP invocation. Retried with original `1.5.32`, native Google OAuth/Starter Quota and the same portable environment/billing overrides. Matched the native request to `orpheus.list_teammates({})` on the expected ACP session and selected only `allow_once`. Existing host logged receipt/success; ACP delivered `completed` plus `[]` on the same tool/session IDs, and the model streamed the empty-roster result. Probe exited 0. Positive session identity resolved exactly one fixture account/agent/local-session binding; wrong-account and wrong-thread lookups returned none. This is native read-only MCP compatibility evidence, not actual cross-provider task execution. No other tool request was approved; test workspace remains empty.

Final native status/models/quota checks exit 0. Weekly quota fraction after the approved retry is 0.9556800127029419 (about 95.57% remaining). Authentication, saved settings and credential contents were not edited/extracted; no credits/API billing or unrestricted grants were enabled. Earlier core live streaming/session/cancel/recovery/denied-write tests passed. Eight PoC and 47 existing MCP regression results remain valid preceding runs; executable code was unchanged for this retry, so no additional production regression run was needed. Targeted documentation formatting and diff checks passed. Original feasibility/capability changes preserved; no permanent provider code or commit.

Final [PoC report](docs/antigravity-acp-poc.md) and [minimal integration plan](docs/antigravity-integration-plan.md) are ready for review. Plan reuses the official ACP SDK and `ProviderAdapter`/`AdapterRegistry`, one native account with independent agents/sessions, existing approvals/delegation/MCP and cross-platform native storage. Exact permission-profile mapping, native billing fallback/worker override validation, model-setting verification and Windows/Ubuntu live checks remain explicit release gates. Do not start permanent integration or claim verified sandbox/offline ceilings from this PoC alone.

## Antigravity authenticated macOS core PoC passed; MCP permission retry pending: 2026-12-17

User completed native sign-in in normal HOME and authorized the resulting session. Reused the exact portable launcher, original CLI `1.5.32`, executable and `native-single-account` workspace: native Google OAuth status, plain model discovery and `usage --json` all exit 0. ACP identifies **Antigravity Starter Quota** (`free-tier`), not a paid Google One plan. No additional login, account switch, saved-settings edit or credential contents were accessed/copied by the PoC.

Real core suite passed: concurrent streamed inference in two native ACP sessions; independent random-marker recall; `session/cancel` after the first text delta with native `cancelled` acknowledgement; a denied `write_file` request with absent filesystem canary; ACP process restart, history replay via `session/load` and a new reply recalling the original marker. Native authentication persisted across independent CLI/ACP processes. ACP exposes model/effort/mode config options and structured context `used`/`size`, turn usage metadata and prompt usage. Quota JSON schema is now live-confirmed at `command.data.groups[].buckets[]`, including `remaining_fraction` and `reset_time`; weekly quota went from 1 to 0.9774479866027832 after the core suite and 0.9692000150680542 after the timed-out MCP attempt. Final native status/model/quota checks still exit 0.

MCP probe loaded the session with the existing stdio bridge and bound host; connection and tool discovery succeeded. Native permission for `orpheus.list_teammates({})` expired after two minutes without a user decision, so it was denied and the invocation assertion failed. No MCP tool was executed. A one-time user decision is pending for an identical retry; do not mark live MCP invocation passed yet.

Process-only credit/API-provider overrides and the cross-platform environment allowlist remain. Admission now validates observed Google OAuth and structured quota payloads, rejecting unavailable/malformed/exhausted quota instead of trusting an exit code alone. Eight PoC regressions passed, including quota rejection cases. Earlier 47 MCP regressions remain infrastructure evidence. Credit-exhaustion/expired-auth fallback, OS sandbox enforcement and Windows/Ubuntu live behavior remain unverified. Permanent integration is deferred to PoC review. See [live results](docs/antigravity-acp-poc.md#live-results). No commit.

## Antigravity cross-platform PoC launcher and acceptance plan: 2026-12-17

PoC now targets macOS, Windows and Ubuntu without production registration or new dependencies. Removed Keychain-specific execution gates, fixed Unix-only PATH/temp/process assumptions, retained native Windows profile/system paths and Ubuntu D-Bus/XDG metadata, and normalized Windows environment casing while excluding API credentials. Executable selection supports explicit native paths or PATH/documented install locations, with no fallback from invalid configuration. ACP cancellation remains protocol-driven; forced cleanup uses POSIX groups or Windows PID-tree termination. Existing MCP host/bridge/socket-or-named-pipe transport is reused unchanged. Single native Google account only; no credential relocation or separate-OS-user requirement.

Official authentication/install/troubleshooting docs, Google's Windows installer source (read, not executed), Node process semantics and Microsoft's taskkill reference support the platform plan. Installed macOS `1.5.32` preflight through the portable launcher still reports version exit 0 and native status/models/quota exit 1 (sign-in required); no inference ran. A native sign-in in normal HOME was separately requested under the existing auth-change restriction; it has not been performed by the agent. Windows/Ubuntu live verification is outstanding, not inferred from simulated branches. Permanent implementation must add/run native platform regression coverage after PoC review.

Verification: 7 PoC portability regressions passed and all 47 existing MCP tests passed on macOS. Source cases cover native environment retention, mixed-case Windows credential exclusion, platform paths including spaces/non-ASCII, invalid configured paths without fallback, Windows cleanup arguments and real POSIX process teardown. Detailed plan/results and separate existing-provider casing/cleanup risks: [Antigravity portability](docs/antigravity-portability.md). No unrelated provider refactor, credential contents, native auth modification, saved-settings edit, paid credits or commit. Original feasibility/capability changes preserved.

## Antigravity authorized native preflight: stopped before inference: 2026-12-17

Owner explicitly authorized use of existing native Antigravity authentication for status/model/quota checks and subscription-only ACP tests, preserving saved settings and prohibiting account changes, credential access, paid credits and API billing. Ran the prepared launcher in normal HOME/Keychain context, with an isolated workspace, API credential environment variables excluded and process-only `useG1Credits: false`/empty `modelProvider` overrides.

Actual native results: `--version` exit 0 (`1.5.32`); `login --status` exit 1 (`not signed in`); plain `models` exit 1 (sign-in required); `usage --json` exit 1 (sign-in required). Subscription-only billing could not be established, so stopped before any inference prompt or authenticated ACP test. No login/logout, account switch, credential inspection, Keychain modification, saved-settings edit or credit enablement. This does not claim Google authentication is absent on every other surface.

Streaming, independent sessions, cancellation, recovery, native permissions and Antigravity MCP execution remain blocked, not passed. Earlier MCP smoke was local infrastructure only. Both inference entry points (`suite` and `mcp`) check native status/quota before opening prompt-capable sessions. Native subscription/tier and credit-fallback enforcement remain unverified. Syntax, targeted formatting and diff checks passed; production tests were not run because production code is unchanged, and authenticated suites were not run because preflight failed. See the [actual result table](docs/antigravity-acp-poc.md). Existing research changes preserved. No commit.

## Antigravity v1 scope accepted: one native account, isolated ACP sessions: 2026-12-17

Owner accepted one Google account with multiple independent agents/sessions. Separate macOS users and unsupported credential-directory isolation are out of scope. PoC launcher now retains normal HOME, identity and TMPDIR with an API-credential environment allowlist. It requires explicit user authorization before native auth use and a separate authorization for login/account changes. Existing authentication authorization is pending; no native auth use in this revision yet. Workspace remains under `/private/tmp`; no root provider/dependency changes.

Runtime invocations pass process-only `--settings` before the subcommand to disable credit fallback/direct API model selection and request strict permissions plus sandboxing. The installed `1.5.32` accepts that flag position and rejects it after `acp`. No native settings or credential files are read or rewritten. Next: authorized native status/model/quota discovery, authenticated ACP sessions and small subscription prompts, cancellation/recovery, permissions and existing MCP. Findings remain in the [PoC report](docs/antigravity-acp-poc.md). Earlier separate-user recommendations are superseded. No commit.

Prepared deterministic session checks for concurrent streaming, independent markers, native cancellation acknowledgement, denied writes and restart recovery; not run pending native-auth authorization. Prepared an ACP MCP check using the existing host/bridge and explicit per-request user permission decisions, with other provider execution disabled. Local-only infrastructure smoke passed: four collaboration tools discovered, `list_teammates` returned an empty roster, bound identity resisted forged metadata. This did not launch Antigravity or use Google auth. Syntax, targeted formatting and diff checks passed; production tests were not run because production code is unchanged.

## Antigravity authentication investigation: disposable HOME has no Keychain: 2026-12-17

Same-terminal status also returns unauthenticated, ruling out a tool-sandbox-only explanation. Read-only macOS metadata checks confirm the disposable HOME has an empty Keychain search list and no default keychain, while normal HOME has its native login keychain. Results are unchanged outside the tool sandbox. Restoring USER/LOGNAME/SHELL, Core Foundation encoding metadata or the original TMPDIR does not restore a default keychain. Native login and status receive the same environment from the launcher. Google's authentication documentation identifies OS-keyring persistence and shared local sign-in; static symbols in the unchanged `1.5.32` binary identify the native Keychain store. Missing secure-store configuration is verified; the exact credential-save failure behind the reported login success remains unknown. No credential contents, credential-bearing logs or Keychain items were read, and no existing Google authentication or Keychain configuration was changed.

The installed runtime rejects `login --status --app-data-dir` and `--gemini-dir`; those are ACP data flags, not established independent credential-directory controls. `models --help` lists no JSON option; `usage --help` confirms JSON. The PoC launcher now uses plain `models`, adds read-only `diagnose`, and refuses login before OAuth when its environment has no default Keychain. No repeat authentication requested. Detailed evidence and command results are in the [PoC report](docs/antigravity-acp-poc.md#environment-and-sdk).

No supported independent account-directory mechanism was established. Proposed provider scope: one native Google account with multiple independent agents/ACP sessions, pending actual session-isolation tests. To continue without changing existing Google authentication, propose a separate macOS test user with its initialized native login Keychain and real HOME; revise the launcher for that reviewed environment first. No OS user, keychain, credential bridge or production integration was created. Original feasibility/capability changes remain preserved. No inference, paid credits, commit, stash, reset or push.

## Antigravity ACP PoC started; native authentication visibility blocked: 2026-12-17

Separate [PoC report](docs/antigravity-acp-poc.md) and [experiment](experiments/antigravity-acp/README.md). Preserved the existing feasibility report and capability-table changes. Installed Google's original CLI `1.5.32` only under `/private/tmp`, with the official installer's checksum verification. Evaluated the official ACP TypeScript SDK `2.15.0` and used its stable v1 client for a successful real-runtime initialization; no custom JSON-RPC client or production integration. Root dependencies are unchanged.

User reports successful native terminal Google sign-in and process exit in the disposable test environment. Tool-launched native status and ACP session creation still report unauthenticated. Compare the same checks in the authenticating terminal before diagnosing credential persistence or keychain visibility; no inference has run. Two empty homes reject authentication, but independent account/keychain isolation is not yet established. Live help exposes relative `--app-data-dir`/`--gemini-dir`; do not infer a production account-isolation contract. `agy models --json` is rejected by this binary. Quota JSON requires authentication. Streaming, cancellation, recovery, model/effort values, context usage, permissions, actual sandbox enforcement and existing MCP compatibility remain pending, with explicit acceptance checks in the report.

Launcher uses an environment allowlist, empty workspace and private temporary HOME. New test settings disable AI credits and direct API model selection; every launch checks for billing-setting drift. No host credentials were read, paid credits enabled, API key supplied, or permanent provider code changed. No commit, stash, reset or push. Verification so far: live version/help/status/quota checks, real SDK initialization and authentication rejection, Node syntax check, targeted formatting and diff checks. Production regression tests were not run because production code is unchanged. The PoC is not complete or ready for integration review.

## Google Antigravity: fourth-provider feasibility reviewed, nothing built: 2026-12-17

Documentation-only report: [Antigravity feasibility](docs/antigravity-feasibility.md), capability table in [`provider-capabilities.md` §6](docs/provider-capabilities.md#6-google-antigravity-cli--acp). Evaluated Google Antigravity as a candidate fourth provider via its official ACP (Agent Client Protocol) interface rather than a direct Gemini API integration, per the user's request.

Verdict: viable, with fewer open questions than Claude's feasibility pass, and none of them legal. Antigravity's own Terms explicitly permit wrapping the unmodified harness in a third-party ACP UI and calling it as a subagent from another harness — the exact classification question that remains open for Claude's SDK restriction is already resolved here. `ProviderAdapter`/`AdapterRegistry` (`src/providers/provider.contract.ts`) accommodate a fourth provider without a core redesign; no ACP client exists in the repo yet, but `codex/jsonRpcClient.ts` is a direct model for one.

Remaining, narrower, and none requiring Google's permission: (1) no documented per-account config/credentials-directory override was found for `agy` (no `CLAUDE_CONFIG_DIR`/`CODEX_HOME` equivalent) — independent multi-account isolation is unconfirmed; (2) the `GEMINI_API_KEY`/`modelProvider: "gemini"` path bypasses subscription login and quota visibility, needing an `AMBIENT_CREDENTIAL_ENV_VARS`-style strip list, not yet fully enumerated; (3) `agy`'s install method and license weren't stated on the fetched reference page; (4) exact ACP JSON-RPC method names and (5) `agy usage --json`'s field names need live confirmation once installed, the same caution Codex's quota shape needed before a live check corrected it. No install, authentication, inference, or code changes were made. No commit.

## Native execution confirmation no longer repeats once authorized: 2026-12-17

Live F5 testing confirmed real inference works but the native-mode confirmation dialog interrupted every single prompt. Added scoped, persistable authorization rather than a workaround that weakens the dialog itself.

New `NativeExecutionAuthorization` (`src/providers/claude/nativeExecutionAuthorization.ts`) mirrors `DelegationAuthorization`'s existing storage idiom (a version+array JSON blob in the same `SecretStore`) rather than introducing a new framework: in-memory per-(session, account) grants for "Allow for This Conversation" (never persisted, gone on reload by design), and `SecretStore`-backed per-(account, workspace) grants for "Allow Once" / "Always Allow in This Workspace", each tagged with a `nativeExecutionConfiguration` hash of the account's executable/version/authMethod/configDirectory. A hash mismatch at check time auto-revokes the stale grant instead of silently reusing consent against a changed runtime; `invalidateAccount` is wired into both `reauthenticateClaude` and the existing `accounts.beforeSecurityChange` hook (which already drove `DelegationAuthorization`'s own invalidation on account removal). `confirmNativeExecution`'s signature grew an `accountId` and `{sessionId, cwd}` context — threaded from `PromptOptions.sessionId` (new, optional, Claude-only) through `ClaudeAdapter.submitPrompt` and the registry's existing per-account closure — so the grant check can actually scope by account/session/workspace; the adapter still asks on every turn, it's the callback's own decision, not a weakened contract, that now may already know the answer.

Deliberately unchanged: workspace trust and the inference/billing gate are checked before and after exactly as before; `ClaudeAdapter.submitPrompt`'s exact-permission-tuple fail-closed check and `DelegationAuthorization` are untouched and never consulted by the new class — a grant here only ever skips the one confirmation dialog. Management gained a "Native execution: trusted in \<workspace\> since \<date\> [Revoke]" line per Claude account, reusing the exact `delegationGrants`/`revokeDelegation` list-and-revoke pattern already in the protocol and webview.

Verification: typecheck, lint, formatting, `npm run compile` passed. Full regression suite: 491 passed, 3 existing skips, 494 total. New coverage: the authorization class in isolation (session/workspace scoping, cross-account/session isolation, configuration-drift auto-revoke, revoke, fail-open-on-corrupt-storage), the adapter receiving the exact `{sessionId, cwd}` context, and a real end-to-end submitted turn through the registry confirming the exact `accountId` reaches the callback. No credentials copied from the official extension, no new mocked adapter — all new tests spawn real fixture subprocesses. No commit.

## Fixed: stale authentication cache spuriously blocked a genuinely authenticated Claude account: 2026-12-17

Live F5 testing reported Orpheus still showing "Native Claude Code authentication is required" even though the real CLI was authenticated. Root-caused rather than worked around.

`claudeAdapterRegistry.ts`'s `ensureConnected` always compared the fresh `auth status` reading's `authMethod` against `statusFor(accountId).authMethod` — but that cache starts **empty** on every extension-host restart and for any account never yet checked this session. `undefined !== 'claude.ai'` tripped the comparison, so the very first live connection attempt after a reload (or any first-ever check from chat without first clicking "Check authentication" in Management) threw "Native Claude authentication method changed; review the account before execution" — a real, reproducible bug, confirmed with a regression test that restarts a registry instance against a genuinely-authenticated fixture directory and calls `ensureConnected` directly. Fixed by only enforcing the comparison when a prior method was actually recorded; an empty cache has nothing to drift from and is now treated as the first authoritative reading instead of a conflict. The safeguard itself — refusing when the CLI silently reports a **different** method than previously recorded, e.g. if a subscription login's own expiry made it fall back to a different stored credential — is unchanged and covered by its own regression test, preserving the existing billing/isolation protections.

Verified the rest of the lifecycle while root-causing this:

- **Same `CLAUDE_CONFIG_DIR` throughout.** Login (terminal), `auth status` (account checks and `ensureConnected`) and inference (the adapter's own spawn) all resolve the directory from the single `homeFor(accountId)`/stored `credentialHandle.configDirectory`, validated for equality on every read. No divergence found.
- **Persistence across restarts.** The isolated directory lives under `context.globalStorageUri`, stable across reloads; nothing in account creation/connection re-creates or clears it. The only gap was the in-memory status cache above, now fixed.
- **Distinguishing states.** Added a real `'expired'` authentication state, using the CLI's documented `loginExpiresAt` field (confirmed via Anthropic's docs to be an ISO-8601 upper-bound estimate, not a hard cutoff) — surfaced as a specific reason without blocking execution, since the CLI's own exit code 0 remains the authoritative "still honored" signal. Also handles `authMethod: 'none'` (a documented value this code previously didn't recognize) as not-authenticated rather than a generic validation error.
- **Automatic check on selection.** `composerAgentSelected` now revalidates a selected Claude agent's native authentication in the background before posting state, instead of relying solely on whatever was last checked.
- **Refresh after success.** Already wired (`ManagementPanelProvider.afterChange` → `onChange` → `chatViewProvider.refresh()`); `ensureConnected`'s fix additionally means a successful connection itself now updates the cache, so readiness reflects reality immediately rather than waiting for a separate check.
- **Chat warnings** now surface the specific per-account reason (`authenticationReason`/`inferenceReason`) via `claudeAdapters.statusFor`, instead of only the blanket dev-host flag.

No credentials were copied from the official extension, no new mocked adapter was added — all new regressions spawn real fixture subprocesses. Verification: typecheck, lint, formatting passed. Full regression suite (`ORPHEUS_LIVE_CODEX=0 npm test -- --test-concurrency=1`): 484 passed, 3 existing skips, 487 total (+4 new: restart-reconnect repro, genuine-method-change safeguard preserved, expired-login distinct-but-not-blocking, and selection-triggers-recheck). No commit.

## Claude native execution enabled in the development host: 2026-12-17

Live F5 testing confirmed Claude account creation, executable detection, native authentication and agent configuration all work. This entry simplifies readiness handling and resolves the blanket execution gate rather than leaving it more restrictive than necessary.

Re-inspected Anthropic's published hosting provision (`code.claude.com/docs/en/legal-and-compliance`) and the Agent SDK overview's restriction. The hosting provision explicitly carves out an end user signing in to the unmodified Claude Code binary with their own subscription when a platform hosts it as agent infrastructure, conditioned on: the binary isn't modified; no built-in authentication method is removed/disabled/restricted; usage isn't paid for, resold or intermediated on the end user's behalf; and claude.ai credentials/session tokens are never collected, stored or intermediated. Orpheus satisfies all four by construction — single local user, isolated per-account `CLAUDE_CONFIG_DIR`, sign-in only through the real native terminal, no backend. The SDK restriction targets products offering their own claude.ai login surface or pooling subscription credentials across users ("including agents built on the Claude Agent SDK" is one named example, not the restriction's boundary) — neither applies here. Full reasoning and exact quotes are in `docs/claude-native-f5.md`'s authorization boundary.

`claudeAccess.ts`'s `authorizationReference` (previously hardcoded `undefined`, waiting on a bespoke Anthropic reply) is replaced with `authorizationBasis`, a citation of this published text — not a claim Anthropic reviewed Orpheus by name, and not a placeholder. `claudeAdapterRegistry.ts`'s `statusFor` now derives `inferenceReady`/`inferenceReason` from actual runtime + authentication + development-host state and names the specific remaining restriction (development-host-only) instead of a generic unavailable reason. Authenticated Claude agents are now selectable in chat (`chat.js`'s `providerAvailable`), while model/reasoning/permission controls stay disabled (native mode doesn't support per-turn tuning) and `ClaudeAdapter.submitPrompt` still fails closed on anything but the exact unrestricted permission tuple — unchanged from the existing design. Dead/stale UI text referencing "pending authorization review" was cleaned up (`managementPanelProvider.ts`'s logout-unsupported message, `management.js`'s mechanism-unavailable label). The clarification request (`docs/claude-anthropic-clarification-request.md`) remains send-ready as an optional confirmatory record, no longer a precondition.

Remaining, narrower and explicitly not a precondition: whether the native CLI's own within-`CLAUDE_CONFIG_DIR` behavior on subscription-login expiration silently falls back to a different saved credential in the same directory. This is live-only to verify; `ensureConnected`'s existing authMethod-drift check already refuses connection if it's ever observed. No credential extraction, disabled authentication method or automatic paid-API fallback was added anywhere.

Verification: typecheck, lint, formatting passed. Full regression suite (`ORPHEUS_LIVE_CODEX=0 npm test -- --test-concurrency=1`): 481 passed, 3 existing skips, 484 total (+1 new: Claude composer becomes selectable while native-only controls stay disabled). Updated seven tests that asserted the old permanently-blocked behavior (account registry, execution gate, chat provider, management panel, activation) to assert the new authenticated-and-ready behavior instead — not weakened, the underlying intended behavior changed by this explicit decision. No commit.

## Native Claude authentication confirmed live; remaining gate documented: 2026-12-17

Live F5 testing confirms the native Claude account authenticates successfully while execution stays unavailable — the intended separation between authentication and inference authorization, working as designed.

Documentation only, no behavior change: `claudeAccess.ts`'s gating comment now points at `docs/claude-native-f5.md`'s "Native completion criteria", rewritten as exactly two required items — (1) Anthropic's written scope reply plus any named agreement acceptance, (2) live verification that the native CLI's own within-`CLAUDE_CONFIG_DIR` credential-expiration fallback doesn't silently select a different saved payer (distinct from the ambient host-environment leak already closed). Extracted the existing clarification-request text into a standalone, send-ready [docs/claude-anthropic-clarification-request.md](docs/claude-anthropic-clarification-request.md) covering the unmodified CLI, native subscription authentication, and the unified chat/MCP integration, so the owner can send it as-is. `authorizationReference` remains unset; no placeholder, inferred approval or automatic paid-API fallback was added.

Verification: typecheck, lint, formatting passed. Regression suite unchanged at 480 passed, 3 existing skips, 483 total (no production logic touched this entry).

## Claude native launcher strips ambient credential env vars: 2026-12-17

Live F5 testing confirmed account creation, executable detection, native authentication and agent configuration work. This entry closes the ambient-credential gap the native guide already flagged (`docs/claude-native-f5.md`'s "Inherited authentication environment variables can override directory-backed sign-in") rather than leaving it unverified.

Per [Claude Code's authentication precedence](https://code.claude.com/docs/en/authentication#authentication-precedence), `ANTHROPIC_API_KEY`/`ANTHROPIC_AUTH_TOKEN`/the Bedrock/Vertex/Foundry switches/`CLAUDE_CODE_OAUTH_TOKEN`/profile-federation vars all outrank directory-backed subscription login, and `ANTHROPIC_API_KEY` specifically is **always** used in `-p` print mode — the mode this adapter exclusively uses — whenever it's present in the process environment. `claudeEnvironment()` (`src/providers/claude/claudeRuntime.ts`) previously spread `...process.env` unmodified into every spawn, so any of those vars set in the extension host's environment (common for developers who already use the Anthropic API elsewhere) would have silently billed through that ambient credential instead of the connected account's own isolated `CLAUDE_CONFIG_DIR` subscription, on every single turn, not just at the one-time `auth status` check.

Fixed by stripping a named `AMBIENT_CREDENTIAL_ENV_VARS` list (same pattern as Copilot's/Codex's existing ambient-token stripping) before every spawn, and by explicitly nulling the same vars on the native `auth login` terminal's `env` (VS Code terminals merge with the inherited environment by default; only the spawn launcher was isolated). Deliberately unchanged: `readClaudeAuthStatus`'s acceptance of `api_key`/`api_key_helper` as valid native authMethods — those remain the user's own explicit in-directory login choice (`/login`'s Console API-key option), which the guide requires preserving, not an ambient leak. No new mock runtime; the regression spawns a real fake-Node subprocess and reads back its actual `process.env`.

Also reviewed and found already correct (no change needed): native permission-mode handling. `effectiveAgentPermissions`'s Claude branch could in principle be handed a stale non-`dangerFullAccess` override, but `ClaudeAdapter.submitPrompt` independently re-checks `supportsDelegationCeiling` against the exact unrestricted tuple before every launch and throws otherwise — traced through direct turns, retries and delegation; it fails closed, never open. Quota: `renderQuota`/the "Refresh usage" button are now hidden (not just disabled) for Claude accounts, since quota monitoring there is unsupported by design, not a transient failure — the prior "Quota refresh failed" wording was misleading.

**What remains before live inference can be enabled** (unchanged blockers, now narrower): (1) Anthropic's written integration-scope clarification (T139, external, unsent); (2) the native CLI's own within-directory credential fallback on subscription-login expiration ("an expired native login can fall back to another saved credential" per `docs/claude-platform-oauth-feasibility.md`) is a live-only behavior that can't be verified without a real expiring token, and must not be simulated; (3) flipping `authorizationReference` in `claudeAccess.ts` once (1) and (2) are satisfied. The ambient-environment vector — previously the broadest, most easily-triggered gap — is now closed independent of those three.

Verification: complete regression suite (`ORPHEUS_LIVE_CODEX=0 npm test -- --test-concurrency=1`): 480 passed, 3 existing skips, 483 total. Typecheck, lint, formatting passed. New regressions: a real subprocess asserting the full `AMBIENT_CREDENTIAL_ENV_VARS` list never reaches the child env while `CLAUDE_CONFIG_DIR` does; the bundled-activation test now asserts the login terminal nulls the same vars; the quota UI test asserts the Claude "Refresh usage" button is hidden and no "Quota refresh failed" text renders. No credentials accessed, no live inference, no commit.

## Claude account management enabled for F5: 2026-12-17

Fixed the actual creation path: it previously called native sign-in and `ensureConnected()` before retaining an account, so the inference gate prevented creation or rolled the record back. Claude now creates a local record and independent directory, detects/validates the native executable and version, and retains the editable record with a specific runtime error if validation fails. No authentication or inference runs during creation. Management offers native Authenticate/Reauthenticate and Check authentication separately. The original executable runs `auth login` in a confirmed, trusted native terminal; `auth status` checks only method/directory metadata. Reauthentication invalidates delegation authority and provider thread references before native authentication changes. Rename works normally; removal deletes the Orpheus record and cancels pending authentication, while explicitly retaining runtime-owned authentication state.

Accounts show runtime, native authentication, inference readiness and delegation as separate states. Agents can be configured against Claude accounts while execution remains blocked; unsupported model/permission controls stay disabled. Subscription-backed inference, MCP execution and delegation admission retain the existing gate and permission checks. Native account operations use a separate development-host check, not that inference gate. Platform OAuth and API fallback remain absent.

Verification: complete serial regression suite **479 passed, 3 existing skips, 482 total**; typecheck, lint, formatting, compilation and diff checks passed. The bundled extension regression now exercises creation, agent configuration, native-authentication terminal arguments/status and removal through the actual management message handlers. Production account-manager tests cover independent directories, reload, missing runtime, cancelled/failed authentication, removal and inference refusal. Tests use Node fixture executables and a simulated VS Code terminal; no additional adapter was added. Interactive F5 authentication and real subscription inference were not run; no credentials accessed or commit. See [F5 account steps](docs/claude-native-f5.md#f5-account-management-available-now).

This implementation supersedes earlier entries that blocked local account creation or native authentication behind the inference gate.

## Platform OAuth assessment accepted; native CLI is the active track: 2026-12-17

The owner accepted the [OAuth feasibility assessment](docs/claude-platform-oauth-feasibility.md) and deferred all Platform OAuth implementation, including identity-only sign-in. Preserve the research for a future inference-capable proposal. Do not start app registration, account-method refactoring, linked billing, WIF/backend infrastructure, another mocked adapter or a non-functional authentication option. Native CLI authentication and Platform OAuth remain independent potential methods; no automatic method or paid API fallback.

Current work stays on the existing original-runtime CLI adapter. Three boundaries are separate: native runtime sign-in establishes authentication; provider terms, effective billing/entitlement and Workspace Trust govern admission to inference; Orpheus grants, host-bound MCP identity and inherited ceilings govern delegation. None implies another. The original-runtime hosting provision permits native sign-in under its conditions, but Orpheus's integration-scope clarification remains unanswered. Subscription-only billing also remains unverified against native credential precedence and expiration fallback. Keep the existing execution/authentication gate until those blockers are resolved; do not enable a sign-in-only CLI surface as a substitute for functional integration. The [native guide](docs/claude-native-f5.md) identifies completion criteria and open F5 acceptance.

This follow-up updates scope and handoff documents only. No executable code, credentials, runtime, inference, dependency or commit was touched. Formatting/diff checks passed; runtime tests were not rerun because executable code is unchanged. Earlier regression results remain historical.

## Independent Claude authentication methods: feasibility/design, 2026-12-17

Prepared the [Platform OAuth assessment and minimal plan](docs/claude-platform-oauth-feasibility.md). Official public desktop OAuth supports backend-free identity sign-in with PKCE and loopback callbacks; it grants no inference or subscription entitlement. Linked billing is separate: confidential-client infrastructure, eligible directly billed API organizations and separate approval/terms. It cannot consume subscription allowances. The docs describe CLI credential profiles, but Linked Billing Terms §4.1(b) require authorization to power Claude Code that way; Orpheus's general-purpose UI also needs scope review under §4.1(a)/(c). Do not use the profile mechanism as an unapproved shortcut.

Proposed minimum: independent account-method identities/secrets/sessions; preserve the gated native adapter; optionally implement public identity sign-in after registration/readiness and implementation approval. Identity success must not mark a provider connected or enable Agents/chat inference. Defer paid API execution and any backend/WIF architecture. No cross-method fallback, token sharing or silent payer change. The existing native launcher inherits authentication options; subscription-only billing still needs verification against native credential precedence and expiration fallback before live use.

Documentation only. No application registration, code/dependency change, backend, authentication, credential access, runtime invocation, inference or commit in this follow-up. Formatting and diff checks cover the changed documents; runtime/regression tests were not rerun because executable code is unchanged. Earlier regression results below describe the preceding implementation, not a new test run.

## Claude native CLI prepared; executable detection verified: 2026-12-17

Approved [native CLI preparation and F5 guide](docs/claude-native-f5.md) now extends the offline adapter. It includes a real piped subprocess launcher, native terminal sign-in, authentication-method/directory validation, independent account directories, persisted UUID resume, streaming/cancellation and existing Accounts/Agents/chat/MCP wiring. Native mode requires explicit confirmation before opening the interactive runtime and before every direct, resumed or delegated turn. It has no filesystem/network confinement; restrictive policies and workspace-free execution are refused. Existing delegation consent, bound MCP identities and unrestricted writer reservations remain authoritative. Unsupported approval resolution, quota/model discovery, standalone attach, steering and manual compaction stay disabled. Codex/Copilot paths retain their existing restrictions. Native reauthentication/logout management is not added; runtime-owned state is retained when account metadata is removed.

Authentication and subscription execution **remain blocked** by the unset source-controlled authorization reference, plus development-host checks. Neither the executable setting nor native confirmation can bypass it. Rechecked Anthropic's official hosting conditions: unmodified runtime, all native authentication methods, users' own agreements/billing and Commercial Terms acceptance. The SDK docs still discuss CLI print mode and restrict third-party subscription offerings. CLI-only does not settle Orpheus's classification. The guide contains the exact clarification request; it has not been sent and no written confirmation has been received. All seven live F5 acceptance items remain open. No SDK, runtime bundle, custom OAuth, credential extraction or required API key was added.

Detection now reports host PATH/candidate errors, checks standard native locations independently of PATH, supports user-level `orpheus.claudeExecutablePath` (absolute or `~/`), ignores workspace overrides and preserves installation symlinks for updates. Invalid explicit paths never fall back. `Orpheus: Check Claude Runtime` runs only `--version`, available before compliance clearance; native connections also verify a recognizable version >=2.1.268. The installed `~/.local/bin/claude` symlink resolved successfully and **2.1.351 (Claude Code)** was verified with `--version` only. The inspected command environment omits `~/.local/bin` from PATH; the earlier failed detection is no longer reproducible, so no definitive prior cause is claimed. Actual F5 host diagnostics are available through the command and Orpheus output. No reinstall, personal path hardcoding, shell-profile execution or macOS filesystem permission request.

Verification: complete offline regression suite passed initially and in the final serial run (`ORPHEUS_LIVE_CODEX=0 npm test -- --test-concurrency=1`): **476 passed, 3 existing skips, 479 total**, no failures. One intervening parallel rerun stalled after cross-provider tests; its owned processes were stopped, and the unchanged full suite passed serially. Typecheck, lint, formatting, compilation and diff checks passed. Added regressions for missing GUI PATH entries, native symlinks, custom-path failure, version validation, user-only configuration, subprocess/status handling, native consent/denial/cancellation and policy preservation. Tests use fake Node runtimes; only the separate installed-runtime version check ran locally. MCP socket tests required test-process sandbox elevation, not macOS privacy permissions. No actual sign-in, credential access, subscription inference, installation or commit. Native authentication, billing, process-tree cancellation and live MCP interoperability remain unverified.

The entries below describe earlier milestones; this entry supersedes their offline-only composition boundary.

## Offline Claude CLI adapter implemented; production remains unavailable: 2026-12-17

Implemented the approved [offline plan](specs/001-orpheus-foundation/claude-adapter-plan.md), FR-008 and T135–T139. `ClaudeAdapter` has a mandatory injected launcher; there is no real Claude launcher, binary resolver, SDK dependency or authentication flow. Production imports only `ClaudeAdapterRegistry`, which always refuses connection/execution and reports unavailable quota. No setting or environment variable enables it. Native Pro/Max through the original user-installed runtime remains the future target, behind compliance and permission-enforcement gates.

The scaffold builds documented CLI arguments, binds new/resumed UUIDs before submission, parses chunked NDJSON, deduplicates main-answer text, maps tool activity, drains stderr, rejects malformed/mismatched/error/missing results and waits for clean process closure before success. Cancellation targets only its owned fixture child with SIGINT, preserves partial output and rejects unconfirmed interruption. MCP uses the existing host-bound thread/rotating-token bridge; interactive approvals, quota/model discovery, standalone attach, steering and manual compaction remain unsupported. All inherited permission tuples are refused.

Replaced implicit Codex/Copilot fallback branches in host lookup, authentication/cleanup and delegation eligibility. Stored Claude records display unavailable without Codex sandbox/authentication claims; execution, model, approval and account connection controls stay blocked, including forged messages. Codex reauthentication now explicitly requires a Codex account before credential access. Existing provider execution and authorization logic is otherwise retained.

Verification: `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run compile` and diff checks passed. Complete regression suite (`ORPHEUS_LIVE_CODEX=0 npm test`): **467 passed, 3 existing skips, 470 total**, no failures (+33 passing regressions). The existing skips are live Codex inference and two temporarily disabled native-authentication cases. Local MCP socket tests required sandbox elevation; they ran only fake Claude processes and the existing offline provider tests. A build-input regression confirms production includes the blocked registry and excludes `ClaudeAdapter` and the Anthropic SDK. One older management fixture now explicitly identifies its Codex provider, replacing its implicit-provider assumption without weakening assertions. No actual Claude runtime, external credentials, inference or commit. Native authentication, subscription behavior, process-tree cancellation and sandbox enforcement remain unverified and unavailable.

## Experimental Claude CLI adapter: plan for review, 2026-12-17

Prepared the [focused offline implementation plan](specs/001-orpheus-foundation/claude-adapter-plan.md). It identifies explicit provider lookup/authentication branches, a production registry that always refuses Claude execution, and an adapter exercised only through an injected fake runtime. It covers native session IDs, streamed CLI output, confirmed cancellation, the existing MCP identity/authorization paths and conservative capabilities. Interactive approvals, standalone session attach, quota/model discovery, steering and manual compaction remain outside the first slice.

Plan only: no production/test code, dependency, authentication, credential access, Claude process, inference or commit. Actual user execution stays blocked; implementation approval would cover only offline scaffolding. The native Pro/Max target and authorization question are unchanged.

## Claude Code third-provider feasibility reassessed: 2026-12-16

Documentation-only report: [Claude Code feasibility](docs/claude-code-feasibility.md). The earlier blanket subscription blocker needs qualification against Anthropic's current original-runtime hosting conditions. The SDK restriction remains; classification of Orpheus's unified chat and MCP delegation needs Anthropic clarification before implementation. Proposed minimum: user-installed unmodified CLI, native authentication, isolated account directories and sessions, existing adapter/MCP patterns, with unsupported permission ceilings refused. Current rate-limit events also expose more than the earlier retry-only finding.

Extended on 2026-12-17 with [third-party comparison](docs/claude-code-feasibility.md#third-party-comparison-2026-12-17): Feima's SDK/native-runtime approach, Universal Chat Provider's independent OAuth proxy, and Claude Commit 2's published 1.0.3 JavaScript (both linked fork repositories returned 404). No public Anthropic authorization or explicit hosting-clause reliance was found in the reviewed materials. Official `claude mcp serve` is an additional tools-only interface, not a replacement agent adapter. Recommendation and implementation gate remain unchanged.

No implementation, dependency, constitution/spec change, installation, sign-in, credential access, inference or commit. No runtime tests ran. FR-008 remains in place pending review of the report and resolution of its integration-scope question; mandatory API billing is not proposed.

## Sequential execution of approved collaboration plans: 2026-12-19

Approved plans can now actually run. `Orchestration.startPlanExecution` walks `PlanTask`s in dependency order, one at a time: a task assigned to the plan's own proposer runs as a direct turn (`enqueue`+`drainQueue`); any other assignee goes through the unmodified `delegate()` (one new optional `plannedTaskId` parameter lets the id be reserved before dispatch). Completed prerequisite results and the plan's objective are folded into each task's prompt (`context.ts`'s `buildPlanTaskPrompt`). First failure stops the run; nothing auto-retries.

Ownership is established and persisted (`SessionStore.recordPlanTaskDispatch`) before any provider call, not discovered afterward from `activeTaskId`. Cancellation verifies that exact ownership before touching anything, and only ever calls the existing per-agent `cancel()` β€” unrelated agents/sessions are untouched. Pause/cancel go through explicit `pausing`/`cancelling` intermediate states; only the run loop itself commits the final `paused`/`cancelled` write, closing the race where a resume could start before the in-flight task actually stopped. Restart recovery (extending the existing `recoverInterruptedTasks`) marks any mid-flight task `interrupted` and the run `paused`; resuming past an `interrupted` task requires an explicit `retryInterruptedTaskId` (a native-confirmed UI action), never automatic. `completed`/`cancelled` runs refuse to restart. Editing an approved-but-not-yet-run plan reverts it to `pending` for re-approval (the fix for a bad/missing assignment found at start time).

No change to delegation authorization, permission enforcement, or task persistence β€” every dispatch reuses them unchanged.

Verification: compile/typecheck/lint/format and the full suite pass (434 tests, 3 existing skips; +15 new). F5 acceptance (a real multi-task plan, pause/resume, a real restart mid-run, cancellation) is open.

## Collaboration plan cancellation: 2026-12-18

Added `cancelled` as a fourth plan status, reachable only from `approved`. `SessionStore.cancelPlan` is user-only (no `Orchestration`/MCP/agent path) and preserves the original approval (`decidedAt`/`decisionReason`) by recording `cancelledAt`/`cancellationReason` separately. The chat webview requires a native confirmation modal (same pattern as session delete) before sending `cancelPlan`; a cancelled plan auto-collapses and can be dismissed/reopened like any other decided plan. `get_plan` reports `cancelled` with its reason. Cancellation never touches delegation grants or unrelated agent executions, and does not cancel any running/queued task — no plan-to-task linkage exists yet, so this is the noted extension point, not implemented.

Verification: compilation, typecheck, lint and formatting passed. Full suite: 419 passed, 3 existing skips (7 new tests across `sessions.test.ts`, `plans.test.ts`, `orpheusMcpTools.test.ts`, `chatViewProvider.test.ts`, `planPresentation.test.ts`).

F5 acceptance (open): cancel an approved plan with confirmation; decline and verify nothing changes; confirm auto-collapse and that `get_plan` reflects the cancellation; confirm no unrelated grant or task is affected.

## Collaboration plan panel: compact presentation refinement: 2026-12-17

Live F5 testing confirmed plan proposal and approval work end-to-end, but found the plan panel consumed too much vertical space once a plan was decided (the full task list, the long explanatory status sentence, and the Approve/Reject/Edit controls stayed visible indefinitely). This is a presentation-only refinement of `media/chat.js`/`media/chat.css` plus one small, deliberately narrow host addition (`CollaborationPlan.dismissed`); it does not touch `Orchestration`, `DelegationAuthorization`, or any delegation/authorization code path.

Each plan card is now a native `<details>` element: a compact `<summary>` (status badge, objective, task count, distinct suggested assignees) is always visible; the full task list and action buttons render inside the native disclosure body. A pending plan defaults to expanded; approving or rejecting it automatically collapses the card exactly once, after which the user's own manual expand/collapse is never overridden by a later re-render (the cached `<details>` DOM node's own `.open` property is the only source of truth — no parallel JS state to drift out of sync). A decided, collapsed plan can be **dismissed** (a new `SessionStore.setPlanDismissed(sessionId, planId, dismissed)`, gated to decided plans only, mutating only a UI-visibility flag — no revision bump, no status change) to drop it out of the active panel without deleting it; a compact "N dismissed plans" disclosure at the bottom of the panel lists each with a **Reopen** button. Task rows now show description, acceptance criteria, assignee/eligibility, and dependencies as their own wrapping lines instead of packing everything into one line plus a hover-only `title` tooltip, which does not work well in a narrow VS Code sidebar. The per-task meta line is where a future execution-progress indicator would be appended; none is added this pass. Inline editing drafts are preserved across unrelated streaming re-renders exactly as before (the live editor DOM node is cached and reused, never rebuilt from the committed task data while open).

New message: `dismissPlan` (`chatProtocol.ts`'s `WebviewMessage`), handled in `chatViewProvider.ts` by calling `sessions.setPlanDismissed` directly — not through `Orchestration`, mirroring the existing convention that pure UI-visibility state (e.g. `setQueuePaused`) bypasses the orchestration layer entirely, since no cross-entity validation or authorization is involved.

Verification: compilation, typecheck, lint and formatting all passed. The full serial suite passed: 412 tests passed, 3 existing skips (8 new tests: a `SessionStore.setPlanDismissed` persistence/validation test, a `chatViewProvider` `dismissPlan` message test, and six `media/chat.js` DOM-presentation tests covering default-expanded pending/auto-collapse-on-decision, manual-expansion survives an unrelated re-render, editing-draft survives an unrelated re-render, dismiss/reopen, narrow-width-safe task-line rendering, and panel visibility).

F5 acceptance (open):

1. Propose a plan, confirm it renders expanded with the compact header (badge/objective/count/assignees); approve or reject it and confirm it collapses automatically to just the header.
2. Manually re-expand a decided, collapsed plan and confirm later unrelated chat activity (streaming, a new message) does not collapse it again.
3. Open Edit on a pending plan, type a change, and confirm an unrelated streaming update does not reset the draft.
4. Dismiss a decided plan and confirm it leaves the main panel; open the "N dismissed plans" disclosure and Reopen it; confirm its objective/tasks/decision are unchanged.
5. Propose a plan with a long objective and a long task description/acceptance criteria in a narrowed sidebar; confirm text wraps legibly without relying on hover tooltips, and that the plan panel never visibly compresses the composer or the conversation history above it.

## Agent-led collaboration planning implemented: 2026-12-16

Implements the approved [collaboration-planning plan](specs/001-orpheus-foundation/plan.md#agent-led-collaboration-planning--approved-and-implemented-2026-12-16) (FR-018). Any eligible agent (same eligibility bar as existing delegation — no fixed "coordinator" role) can propose a structured, multi-task plan via a new `propose_plan` MCP tool: an objective plus tasks (description, acceptance criteria, a suggested-assignee alias as a preference, dependencies on other tasks in the same plan). Plans persist on the Orpheus session itself (`Session.plans`), independent of any provider's own thread/conversation, and survive a restart.

Plans appear as cards in the chat view for the user to inspect, edit inline (while pending), approve, or reject — all three decisions are exclusively a user action; no MCP tool, dynamic tool call, or agent-facing surface can approve, reject, or edit a plan. A suggested assignee alias is resolved to an immutable agent id at proposal/edit time and kept only as a display convenience afterward, so renaming an agent never retroactively changes what was assigned. Plan structure is validated, never silently corrected: duplicate task ids, empty required fields, self-dependencies, dependencies on an unknown task id, and dependency cycles are all rejected with a clear error. Every edit or decision must match the plan's current revision (optimistic concurrency) or is refused, never silently overwritten.

Approving a plan is deliberately inert: it only flips `CollaborationPlan.status`, creating no `SessionTask`, acquiring no delegation grant, and starting no provider turn. Each plan task is still delegated individually, afterward, through the completely unchanged `delegate_task`/manual Delegation-tab path — so existing delegation authorization (including grant-matching that avoids repeated consent), permission-ceiling narrowing, and repository-write-conflict protection apply automatically and unchanged the moment that happens. Approval revalidates plan structure and every assignment against current configuration first, refusing (not silently dropping) an assignment whose agent record was removed since proposal; rejection skips that revalidation and remains available even with delegation globally disabled, so a stale pending plan is never stuck. A read-only, session-scoped `get_plan` MCP tool lets the proposing (or any same-session) agent read back the plan's current objective, tasks, and status, since decisions are never pushed to it.

Reused rather than duplicated: `Orchestration.previewDelegation` (called per suggested assignee to classify it as `unassigned`/`self`/`unknownAgent`/`eligible`/`requiresAuthorization`/`unavailable` for the chat view, never a second authorization code path), the existing per-session `SessionStore.mutate()` lock (no new storage class), the management panel's token-echo preview pattern (mirrored for the chat view's on-demand `planPreview`, so a superseded preview request is discarded client-side), and the queued-prompt inline-editor's signature-gated DOM-reuse pattern (so an open plan edit form survives unrelated streaming re-renders without losing the draft). `propose_plan`/`get_plan` were added to Copilot's exact permission allowlist and registered MCP tool list (bare and `orpheus`-prefixed names only — never a broadened "allow unknown tool" rule); Codex needed no equivalent change, since its MCP roster is discovered generically from `ORPHEUS_MCP_TOOLS`.

Explicitly not built this pass, per instruction: automatic/dependency-driven dispatch, parallel task execution, replanning, bounded correction loops, intelligent agent selection, and coordinator handover. The data model (`dependsOn`, `suggestedAssigneeAgentId`) is structural/informational only — no execution path reads it yet.

Verification: compilation, typecheck, lint, and formatting all passed. The full serial suite passed: 404 tests passed, 3 existing skips (unchanged baseline skips; 17 new tests added). New coverage spans plan persistence/restart-survival, structural validation (all five rejection cases), delegation-disabled gating (propose/edit/approve blocked, reject always available), approval revalidation (blocking on a removed assignee, never mutating the plan on failure), approval creating no task/turn/active-agent state, `previewPlan`'s six-way assignee classification, stale-revision rejection on edit and decide, the two new MCP tools' annotations/session-scoping/malformed-input handling, and the chat-view message handlers' session-identity checks.

F5 acceptance (open):

1. From a real connected agent, call `propose_plan` with a multi-task objective naming a valid teammate alias. Verify the plan renders as a pending card with accurate per-task assignee status (not a flat "assigned").
2. Edit the objective and a task's description/assignee/dependencies inline; verify the save succeeds and the agent's `get_plan` call reflects the edit. Attempt a decision against the pre-edit revision and verify it is refused with a clear message, not silently applied.
3. Approve the plan and verify no task/thread/grant was created; then separately delegate one of its tasks by hand through the existing Delegation tab/`delegate_task` and verify existing authorization/ceiling/write-protection behavior is unaffected.
4. Reject a different pending plan and verify `get_plan` reflects the rejection and reason to the proposing agent. Remove a suggested assignee's agent after proposal and verify approval is refused while rejection still succeeds.
5. Confirm Copilot can call `propose_plan`/`get_plan` without a managed-approval prompt (same allowlist as the existing two tools), and that an unrelated/unknown tool name remains denied.

## Directed delegation authorization: 2026-12-16

Implemented the approved [authorization plan](specs/001-orpheus-foundation/plan.md#configurable-delegation-authorization--approved-2026-12-16). The existing Delegation page now supports selecting several teammates, conversation or exact-workspace scope, an explicit both-directions option, inspection and revocation. Selecting B and C for origin A creates A→B/A→C, optionally B→A/C→A; it never creates B↔C or transitive authority. Confirmation names the accounts and scope of future task-content sharing.

Manual approval remains the default. Participation and legacy receiver-wide Allow no longer authorize handoffs automatically; existing records are not migrated. Grants bind immutable agent/account/provider identities, canonical workspace, reviewed security configuration and applicable session policy. SecretStorage holds authority; persisted task grant IDs are provenance only. Session grants survive reload of that conversation; workspace grants apply only in the same workspace. SecretStorage does not provide complete protection against unrestricted local execution as the same OS user.

Shared admission covers manual, MCP/dynamic, queued and retried delegation, with revalidation immediately before provider submission. Revocation cancels dependent delegated tasks and descendants, invalidates pending consent, and blocks future automatic admission. Independent work continues; partial history, task identity, uncertain interruption and writer reservations retain their existing recovery behavior. Security changes invalidate affected grants before mutation and block admission during the change. Cosmetic changes, ordinary provider restart and token refresh do not grant or revoke authority. Discovery, native tool permissions, workspace trust, account availability and inherited ceilings remain separate gates.

Verification: compilation, typecheck, lint, formatting and diff checks passed. The full serial suite passed: 387 tests passed, 3 existing skips (one live SIWC test and two temporarily disabled native-authentication tests). Live F5 acceptance remains open. The regression suite covers directed/batch scope, non-transitivity, reload persistence, invalidation, stale confirmation, SecretStorage read/write failure, revoked queued work, pending/startup/streaming revocation, writer protection and partial-result preservation. Existing Copilot receiver ceiling restrictions, native-authentication restrictions, security/packaging blockers and deferred planning/routing remain open.

F5 acceptance (open):

1. In a trusted scratch workspace, use two available SIWC Codex agents A/B and optional C. With no grant, delegate twice: approve once, then deny. Verify there is no remembered authorization and native tool approvals remain independent.
2. In Management → Delegation, choose A as origin, select B/C, conversation scope and one direction. Review account identities, authorize, then repeat A→B without another Orpheus delegation prompt. B→A, B→C and another conversation must still ask. Enable both directions explicitly and verify only the selected reverse edges become authorized.
3. Create workspace authorization, reload F5 and start another conversation in the same workspace. Verify authorization persists without replaying tasks. Another workspace must not match. Alias/display changes must retain trust; changing instructions/model/permissions/account binding must show inactive grants, including after reverting the change.
4. Revoke during pending consent, child startup and a streaming delegated task. Verify affected consent closes, children/descendants stop, unrelated turns continue and partial output remains. A queued delegated task or explicit retry must reauthorize. If native interruption cannot be confirmed, verify further writes remain blocked until explicit recovery.
5. Test Copilot→Codex with a directed grant. Restricted Codex→Copilot must remain refused even with a grant. Do not broaden permissions to force acceptance. Recheck same-provider MCP discovery/delegation, native approvals and overlapping unrelated writer rejection.

## Copilot MCP end-to-end corrections: 2026-12-16

The F5 permission event confirmed `serverName: orpheus`, `toolName: orpheus-list_teammates`, `readOnly: true`. The callback previously accepted only unprefixed names. It now accepts the exact bare/prefixed Orpheus discovery and delegation identities, only on the configured Orpheus server and without overriding managed approval. Unknown tools, other servers and non-MCP permissions remain denied. Discovery is read-only; executing delegate_task still crosses Orpheus consent and inherited-ceiling checks.

Settings previously filtered accounts to Codex only. It now enumerates all accounts and reports Copilot's configured MCP mechanism, pending native-session bridge, authenticated bridge connection or disconnected state. Copilot never claims a dynamic-tools fallback. Authenticated socket connection/closure refreshes Settings. Registry shutdown now awaits the adapter's bridge/runtime cleanup instead of disposing before shutdown could await it.

Copilot's composer now says Tool approvals and explicitly disclaims Codex-equivalent OS/network sandbox guarantees. Its unsupported permission control is disabled; the Management form also hides unsupported network controls. Codex presentation and collaboration choice remain unchanged. The experimental MCP setting is labelled as the Codex mechanism choice; Copilot uses MCP independently of that choice. No tool annotations, consent or inherited permission restrictions were relaxed.

F5 recheck:

1. Reload F5. Settings must show configured Codex and Copilot accounts, including disconnected accounts. A connected Copilot account without a native session shows MCP pending; after a session establishes an authenticated bridge, it shows active MCP. Stopping the provider shows disconnected. No Copilot row may claim dynamic tools as fallback.
2. Ask Copilot to invoke Orpheus list_teammates. Confirm `[permission] authorized Orpheus MCP ... orpheus-list_teammates`, a successful MCP host call and the actual eligible roster. Unknown/foreign MCP tools and managed approval requests must still be denied. Logs omit tool arguments and tokens.
3. Ask Copilot to delegate to Codex. Deny cross-account consent first, then retry and approve. Verify no execution on denial, correct child attribution and returned result on approval. Restricted Codex→Copilot must remain fail-closed under the existing security limitation.
4. Verify Copilot says Tool approvals with no sandbox promise, and Codex retains its real Read-only/Workspace permission presentation. Recheck Codex MCP discovery/delegation, then stop/restart Copilot and confirm fresh bridge readiness without losing native session identity.

Verification: 373 tests passed, with 3 existing skips, in the full serial suite. Compilation, typecheck, lint, formatting and diff checks passed. Regression coverage includes the real prefixed permission shape, foreign/unknown/managed tool denials, account enumeration, authenticated readiness/reset, awaited provider cleanup and Copilot permission labels.

Live re-verification of these fixes is open; automated payload tests do not establish another successful real model tool call.

## Phase 2 cross-provider MCP collaboration: 2026-12-16

Phase 1 Copilot execution is confirmed by the user's latest F5 testing. Phase 2 reuses the existing Orpheus MCP host, bridge, thread resolution, delegation consent, parent cancellation, persistent tasks and write reservations. Copilot create/resume now supplies a per-native-session MCP bridge with a host-bound thread identity. Missing or forged Copilot metadata cannot select another agent. Session permissions and MCP configuration are reapplied on resume; duplicate active-thread submission is rejected before resume. Shutdown closes bridges and subscriptions. Discovery filters current authorization and security eligibility; the same-provider rejection has been removed. Bindings, workspace and authorization are rechecked after consent.

Security limitation: Copilot approvals are not Codex-equivalent OS/network sandboxes. Copilot receivers therefore fail closed for read-only, workspace-write, offline or stronger-approval ceilings. Only the unrestricted, network-enabled, approval-never tuple passes the adapter gate. No existing settings are relaxed. The ordinary Copilot configuration UI currently hides Codex-specific permission controls, so successful Codex→Copilot acceptance under this tuple is not generally available through that UI; the unrestricted path is covered with explicit session overrides in fixtures, not claimed as live-ready. Do not edit persisted records or weaken the caller to force acceptance. Restricted Codex→Copilot remains blocked pending supported equivalent enforcement or a separately approved explicit unrestricted configuration UX. Copilot→Codex retains Codex's inherited ceiling and can use existing defaults.

Only Orpheus list_teammates/delegate_task receive one-shot MCP execution permission; actual delegation still crosses the existing consent/security gates. Managed approval requests and unrelated tool requests are not auto-approved. Copilot steering and manual compaction remain deferred. Existing unresolved credential/security and SDK platform-package redistribution tasks remain open.

Focused coverage exercises both directions through the MCP handler with separate account adapters, consent, attribution, cancellation, denied ceilings, discovery filtering, create/resume payloads, managed/unrelated permission denials, socket-bound identity and spoofed metadata. These tests use SDK session doubles and real local MCP transport, not live provider inference.

Verification: the full serial suite passed: 371 tests passed, 3 existing skips. Compilation, typecheck, lint, formatting and diff checks passed. No live cross-provider model calls were made; positive live acceptance in both directions remains open. No dependencies or SDK versions changed.

F5 acceptance (open):

1. Use existing signed-in SIWC Codex and Copilot accounts in a trusted scratch repository. Enable Codex's existing MCP setting when testing the real MCP path. From Copilot, request list_teammates and delegate a read-only review to Codex. Approve the named cross-account transfer. Verify distinct persisted threads, delegated activity attributed to Codex and the result returned to Copilot. Repeat with consent denied and receiver authorization denied: no child execution.
2. From a restricted Codex agent, request discovery and direct delegation to Copilot. Copilot must be absent from eligible discovery and direct delegation must explain the unsupported ceiling without inference. Positive Codex→Copilot live acceptance remains blocked by the security/configuration limitation above; no manual credential or session edits.
3. Where explicitly supported unrestricted receiver configuration becomes available, test Codex→Copilot with the unchanged full inherited tuple, cross-account approval and a read-only task description. That description is not a security boundary. Do not mark this positive case passed until real tool discovery, execution and returned results are observed.
4. Stop a parent while its cross-provider child runs or awaits consent. Verify the child stops, unrelated agents continue, pending approvals close, and partial/interrupted work remains recoverable without automatic replay. Reload and verify distinct resumed threads and fresh MCP connections. Recheck Codex→Codex delegation and overlapping unrelated writer rejection.

## Fix: Copilot integration never reached the management webview: 2026-12-16 (later same day)

Live F5 testing of the Phase 1 Copilot work (below) found the Accounts tab still said "Add Codex account" with no way to add a Copilot account. **Root cause, confirmed by investigation, not assumed**: Phase 1 updated the host-side TypeScript (`extension.ts`'s `chooseProvider()`/`signInCopilot()`, `managementPanelProvider.ts`, `managementProtocol.ts`, the new `providers/copilot/*`) but never touched the two webview-layer files that render the actual UI — `src/ui/management/managementWebviewHtml.ts` and `media/management.js`. Confirmed **not** a stale-build issue (`dist/extension.js`'s mtime was newer than the sources and faithfully contained the still-unfixed string) and **not** a routing issue (exactly one `ManagementPanelProvider`/`orpheus.manageAgents` registration exists) — the webview half of the change was simply never written.

- `managementWebviewHtml.ts`: "Add Codex account" → "Add account"; the Permission mode/Approval policy `<label>`s got ids so JS can hide them for non-Codex agents (those remain Codex-only capabilities, already enforced host-side by `chatViewProvider.ts`'s `configurePermissions` guard — showing them unconditionally would misrepresent what a Copilot agent actually supports). `chatWebviewHtml.ts`'s chat-sidebar welcome button: "Sign in with ChatGPT" → "Sign in" (it already routed through `requestSignIn` → `orpheus.signIn` → the provider picker; label-only fix).
- `media/management.js`: account cards now show "· GitHub Copilot" instead of defaulting to "· SIWC" for non-Codex accounts; the agent-form's account dropdown shows each account's provider so Codex/Copilot accounts are distinguishable; the agent-form submit handler derives `provider` from the selected account (`providerOf(accountId)`) instead of hardcoding `'codex'`; a new `updateCapabilityFieldsVisibility` hides the permission fields for non-Codex agents. Also disabled "Reauthenticate" for non-Codex accounts (no such flow exists for Copilot yet; it was previously enabled by omission, since the check was `authenticationMethod === 'native'` only, which is never true for a Copilot account — clicking it would have run Codex's reauthentication flow against a Copilot account).
- **Second, independent bug found and fixed in the same pass**: `populateModelOptions` in `media/management.js` still read the old Codex-only field names (`model.model`, `model.supportedReasoningEfforts`, `option.reasoningEffort`) against the current shared `ModelInfo`/`ModelReasoningEffort` contract (`id`, `reasoningEfforts`, `effort`) — this silently broke the agent form's model/reasoning dropdowns for **every** account, Codex included, not just Copilot. Fixed to the current field names.

No host-side TypeScript, contract, or persistence changes — existing Codex accounts/agents/sessions are unaffected. `npm run typecheck/lint/format:check/compile` all pass; `npm test`: 366 passed, 3 skipped, 0 failures (same baseline as Phase 1 — no test exercises `media/management.js` directly, noted rather than claimed otherwise). `grep` against the rebuilt `dist/extension.js` confirms the old string is gone and the new one is present. Live F5 re-verification is the next step, left to the maintainer. No commit made.

## GitHub Copilot: Phase 1 adapter implemented (chat execution + account management): 2026-12-16 (later same day)

Implements the approved v2-SDK integration plan's Phase 1 scope: the provider-independent refactor, the new `src/providers/copilot/` adapter module, and account/chat UI wiring. Codex is untouched behaviorally (its own tests all still pass unmodified). Steering, `requestCompaction`, and cross-provider delegation remain deferred exactly as planned — not started.

### What was built

- **Provider-independent refactor** (the minimum identified by the earlier codebase audit, nothing speculative): `ProviderId` widened to `'codex' | 'copilot'` (`accounts.types.ts`); a new shared `AdapterRegistry` interface and `ModelInfo`/`ModelReasoningEffort` shape added to `provider.contract.ts`; `hasQuotaData` promoted from `codexQuota.ts` into the shared contract (it was already fully generic — Codex's own imports updated, nothing duplicated for Copilot); `CodexAdapter.listModels()` split into a private `fetchModelCatalog()` (full native shape, used internally by `submitPrompt`) and a public `listModels()` that maps down to the shared `ModelInfo[]`; `AgentDetail`/`AccountDetail`/`AgentSummary`'s hardcoded `provider: 'codex'` widened to `ProviderId`; `modelsByAccount` widened to `ModelInfo[]`. `extension.ts` gained a `registryFor(provider)`/`resolveConnectedAdapter(accountId)` pair of plain dispatch functions — not a new class — used everywhere a single `codexAdapters` reference was previously assumed; `Orchestration`'s own `AdapterResolver` type (synchronous) didn't need to change: `resolveConnectedAdapter` checks both registries' already-synchronous `isConnected` before resolving, since an account is only ever live in one of them.
- **`src/providers/copilot/`** (mirrors `src/providers/codex/`'s file shape):
  - `copilotAdapter.ts`: `CopilotClient`/`RuntimeConnection.forSpawnedStdio({baseDirectory, env})` per account (one isolated subprocess + home, never `account.setActive`). Maps real SDK events (`assistant.message_delta`/`assistant.message`/`tool.execution_start`/`tool.execution_complete`/`session.error`/`session.idle`) to Orpheus's `StreamEvent` union, mirroring Codex's `TurnStream` push/pull pattern exactly. `cancel` → `session.abort()`; `resumeSession`/`submitPrompt` handle both "known sessionId not yet attached in this process" (resume) and "no sessionId" (create) cases — the in-memory `sessions` map alone isn't enough to avoid silently starting a duplicate session after a restart. `readQuota`/`listModels` map the real `account.getQuota`/`models.list` RPC responses (field names and shapes confirmed against the installed `dist/generated/rpc.d.ts`, not guessed) to the shared contract types. `capabilities.steer` and `.requestCompaction` are `false` — deferred, not forced.
  - `copilotActivity.ts`: small mapper from the real `ToolExecutionStartData`/`ToolExecutionCompleteData` shapes to `ExecutionActivity`, the Copilot-side equivalent of `codexActivity.ts`.
  - `copilotAuth.ts`: spawns the official `copilot login --device-code` subprocess (resolved via `require.resolve('@github/copilot/npm-loader.js')`, same pattern as `binaryResolver.ts`), strips the same ambient-token env vars the adapter does, parses the device-code/URL and final identity from its own stdout. No custom OAuth client — matches the feasibility finding that none exists for Copilot.
  - `copilotAdapterRegistry.ts`: one isolated home (`globalStorageUri/copilot/<accountId>`) and one adapter per account; `signIn()` creates a fresh home, deletes it on any failure (wrong/incomplete sign-in leaves nothing behind).
  - `signInFlow.ts`: mirrors `providers/codex/signInFlow.ts`'s `performSignIn` shape; unlike Codex, there's no Orpheus-managed credential to save — the isolated home itself, written entirely by the CLI's own login, is the credential.
- **UI wiring**: a new provider picker (`chooseProvider`, a plain `QuickPick`) precedes the existing Codex-specific auth-method picker in both the command-palette `orpheus.signIn` command and the management panel's "Add account"; a `signInCopilot` flow surfaces the device code via `vscode.window.withProgress` + an info message + clipboard copy + auto-opened browser. The chat composer's model/reasoning pickers (`configureModel`) and the management panel's account/agent rendering now go through `registryFor(agent.provider)`/`ModelInfo` generically; Codex-only surfaces (the permission-mode picker, the MCP-vs-dynamicTools mechanism display) stay explicitly Codex-gated, not stretched to pretend Copilot has an equivalent yet.
- **Deliberate simplification from the original plan sketch**: no separate `CopilotCredentialStore`/`SecretStorage` entry — the isolated home directory path isn't itself a secret (the CLI's own credential store, inside that home, is), so it's unnecessary ceremony; dropped in favor of the registry resolving the path directly from `accountId`.

### Real finding during implementation, not anticipated in the PoC

`@github/copilot-sdk@1.0.34` (pinned in the earlier feasibility pass) was a **deprecated package name** — confirmed again here, consistent with the PoC's finding; `@microsoft/copilot-sdk@2.0.14` is what's actually pinned in `package.json`. Separately, the real `Model` type (`dist/generated/rpc.d.ts`) has **no per-model `isDefault` field** (only `id`/`name`/`supportedReasoningEfforts`/`defaultReasoningEffort`) — unlike Codex's catalog. Rather than fabricate one, `listModels()` leaves `isDefault` unset for every Copilot model; `configureModel`'s existing "no model configured, and none is default" fallback already produces its existing, correct error message in that case — no special-casing needed.

### Explicitly not built this pass

Steering (`capabilities.steer: false` — the lifecycle-safety question from the plan is still open), `requestCompaction` (not yet verified against the real v2 RPC), cross-provider MCP delegation exercised end-to-end (mechanically ready per the untouched, already-generic `providers/mcp/` layer, but not tested with a real Copilot agent yet), a user-facing permission-mode picker for Copilot agents (real enforcement via `onRequest` exists; no UI to configure it yet), configurable workflows, intelligent routing, automatic handover.

### Open item carried forward, not resolved

**Whether to bundle `@microsoft/copilot-sdk`'s and `@github/copilot`'s platform packages into the shipped `.vsix`** is still unresolved — see `THIRD_PARTY_LICENSES.md`'s entries for both packages. The embedded `OneAuthInterop.LICENSE.txt` (a proprietary Microsoft EULA with no explicit third-party-redistribution grant, inside the SDK's native platform package) is a real, separate question from the already-resolved Copilot CLI redistribution grant, and this pass deliberately did not decide it unilaterally. `.vscodeignore` does **not** whitelist either package — both are currently a development-only dependency; running the extension via F5 against a real GitHub account is possible (`npm install` resolves them into `node_modules`), but a packaged `.vsix` would not include them until this is resolved.

### Regression coverage

No new fixture-based Copilot adapter tests were added this pass (flagged, not an oversight — the existing test suite's 366 tests were kept green and two real test-harness gaps were fixed along the way; dedicated Copilot adapter tests are the natural next step before relying on this further). Fixed: `tests/fixtures/vscode/loadModule.ts`'s Node-VM sandbox (used to bundle-and-eval the real composition root for `tests/unit/extension/activation.test.ts`) was missing `Buffer`, `DOMException`, `__filename`, and `__dirname` — globals the Copilot SDK's bundled code needs at import time that nothing previously imported required; added all four. One existing test (`chatViewProvider.test.ts`'s composer-model-picker test) used the old Codex-only `CodexModel` field names in its fake adapter; updated to the new shared `ModelInfo` shape plus an explicit `capabilities.listModels: true` (my new `configureModel` code correctly refuses to call `listModels()` when a provider doesn't declare the capability — the fake needed to declare it, matching real adapters).

### Verification

`npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run compile` all pass. `npm test`: **366 passed, 3 skipped, 369 total** (0 failures). No live Copilot account was used in this pass — this is static/compile-time verification only; F5 acceptance with a real sign-in is the next open item (mirrors the existing T084/T090/etc. pattern of leaving live-provider acceptance to the maintainer). No commit, stash, reset, or push was made.

## GitHub Copilot: second-provider evaluation accepted, feasibility reviewed, PoC pending: 2026-12-16 (later same day)

GitHub Copilot is approved as Orpheus's second provider (Claude Code remains deferred: no work begins until Anthropic sanctions subscription reuse or the user explicitly approves API-key implementation, FR-008). This entry covers the feasibility pass only — **no dependency was added, no auth code was written, and no PoC was run yet**; that's the deliberate review gate the user asked for before touching `package.json` or authentication.

**Findings** (full detail: `docs/provider-capabilities.md` §4a, `specs/001-orpheus-foundation/tasks.md` T104):

- Candidate versions verified via `npm view`, not assumed: `@github/copilot-sdk@1.0.34` (MIT), `@github/copilot@1.0.127` (own license, see below). The CLI ships via per-platform `optionalDependencies` behind a thin loader that spawns the native binary — the exact same distribution shape `@openai/codex` already uses; no new packaging pattern needed.
- **Resolved a previously-open licensing question**: downloaded and read the CLI's actual `LICENSE.md` (previously "not stated" in the capability matrix). It explicitly permits redistributing unmodified copies "as part of an application or service" with "material functionality beyond the Software itself," provided the containing application is "licensed independently... including distribution under an open source license." Orpheus qualifies. This means the Copilot CLI may be vendored via npm `dependencies` exactly like Codex's binary, rather than requiring a separate user-managed install — a real option to weigh once implementation starts, not yet acted on.
- **Real gap found**: Orpheus's `package.json` requires `node >=22.6.0`; the SDK requires `^20.19.0 || >=22.12.0`. A host on 22.6.0–22.11.x would satisfy Orpheus's own floor but not the SDK's. Needs a bump before shipping; not yet changed.
- **Auth mechanism differs from Codex by design, not oversight**: no third-party "bring your own OAuth client" protocol is documented for Copilot (unlike OpenAI's SIWC). The intended shape is driving the official `copilot` CLI's own `/login` as a subprocess — the same flow a user would run themselves — not a custom OAuth client Orpheus registers.
- **Credential isolation — the one design decision most worth getting right before coding**: the SDK's only documented multi-account primitive (`account.list`/`account.setActive`) is in-process, and the SDK's own docs state concurrent access to the same session is undefined. Multiplexing Orpheus's accounts through one shared SDK client via `setActive` would lean on a guarantee the SDK doesn't actually make — the same shape of mistake as the earlier native-Codex permission-profile incident. The recommended design instead: **one isolated `COPILOT_HOME` and one subprocess/SDK client per Orpheus-modeled account**, mirroring Codex's existing per-account process model exactly. This is a recommendation pending PoC confirmation, not yet implemented.
- Billing, subscription compatibility, and the GitHub ToS clearance from the prior evaluation turn all stand unchanged.
- Confirmed `~/.copilot` already exists on this dev machine (from the installed VS Code Copilot Chat extension) — its contents were **not read**, consistent with the explicit instruction never to reuse existing external credentials without separate authorization. Any PoC will use a fresh, isolated `COPILOT_HOME` and the user's own fresh `/login`.

**Update (same day): isolated PoC (T105) run and passed.** Full real-authentication, real-inference verification completed in a throwaway scratch directory, now deleted. **Permanent integration is still not approved** — this is findings only, per the user's explicit instruction.

### PoC setup

- Scratch dir `/tmp/orpheus-copilot-poc` (own `package.json`, own `node_modules`, never touched the repo's). Isolated `COPILOT_HOME` passed explicitly via `RuntimeConnection.forSpawnedStdio({ baseDirectory })`, not an inherited env var, so there was no ambient-credential fallback path at all. `GH_TOKEN`/`GITHUB_TOKEN`/`COPILOT_GITHUB_TOKEN`/`GITHUB_COPILOT_TOKEN` were explicitly unset for every invocation as an extra guard. The real `~/.copilot` (confirmed pre-existing, from the installed VS Code Copilot Chat extension) was never read, and its credential file's mtime is unchanged. Fresh explicit device-code login (`copilot login --device-code`) completed by the user.
- **New finding during setup, not anticipated in the feasibility pass**: `@github/copilot-sdk@1.0.34` (the version pinned in the prior feasibility review) is **deprecated on npm** — "migrate to @microsoft/copilot-sdk." The PoC switched to `@microsoft/copilot-sdk@2.0.14` (MIT, same `engines.node` requirement), which is the actively maintained package. The CLI itself (`@github/copilot`) is unaffected — it has not moved. **The feasibility review's recommended SDK version is wrong and must be corrected to `@microsoft/copilot-sdk@2.0.14` before any adapter is written.** The v2 package restructures connection/session options substantially (`docs/v2-breaking-changes.md`: `SessionConfig`→`CreateSessionOptions`, flat options nest under `runtime`/`inference`/`tools`/`mcp`/`github`, mode must be explicit) — the shape sketched in the earlier integration-design section (§C of the approved plan) needs re-checking against v2's actual API before implementation, not assumed from the v1-era research.

### Confirmed results (every requested item)

- **Account identity**: `client.rpc.account.getCurrentAuth()`/`account.list()` returned the real signed-in identity (`ozgen`), scoped to the isolated home only.
- **Real quota/AI credits**: `client.rpc.account.getQuota()` returned real entitlement data (e.g. `premium_interactions`: 7500 entitlement, real used count, real `remainingPercentage`) — not a stub. The CLI's own turn summary separately reports real **AI Credits** consumption per turn (e.g. "AI Credits 6.76 (4s)"), confirming a token/credit-based billing dimension beyond the flat premium-request count assumed in the original capability matrix — worth reconciling in `docs/provider-capabilities.md` during implementation, not treated as contradictory, just more granular than previously documented.
- **Real inference, not just auth**: a real read-only prompt against a real file in a disposable workspace produced a correct, tool-backed answer (file read via the agent's own tool, correct character count).
- **Streaming**: `assistant.message_delta` fired multiple real incremental chunks before the final `assistant.message`.
- **Turn completion**: confirmed via `sendAndWait` resolving with the final message and via `session.idle`.
- **Session persistence/resume + auth persistence across restarts**: resumed the exact session in a **brand-new Node process** (fresh `CopilotClient`, same isolated `COPILOT_HOME`, no re-login) and the agent correctly recalled the prior exchange without re-reading the file — real persisted transcript, real resumed identity, confirmed via `getEvents()` returning the full prior history.
- **Cancellation**: `session.abort()` resolved cleanly mid-turn; the in-flight `sendAndWait` rejected with an explicit "aborted before completion" error (not a silent hang or fabricated success); a follow-up message on the same session succeeded normally afterward — the session survives cancellation.
- **Model discovery/reasoning options**: `client.rpc.models.list()` returned the real current model catalog (`claude-sonnet-5.5`, `gpt-6.2-astra`, `gemini-4-neon`, etc.) each with its actual supported reasoning-effort levels — nothing hardcoded or guessed.
- **Permission enforcement**: a `permissions.onRequest` handler returning `{kind:'reject', feedback}` on a real file-write request was genuinely honored — the model reported the denial and **the file was not created on disk** (checked directly, not inferred from the model's claim).
- **MCP tool execution**: a minimal hand-rolled stdio MCP server (one tool, `poc_echo`) was registered via `mcp.servers`, and the agent made a real tool call through it (`orpheus-poc-poc_echo`, the documented `<server-key>-<tool-name>` naming), with the real echoed result flowing back into the final answer.
- **Genuine mid-turn steering, confirmed, not assumed**: sent a long first prompt, then — 1.5s later, while the first turn was still running — sent a second message with `mode: 'immediate'` containing a distinctive marker ("mention the word 'pineapple'"). The single resulting assistant response (still attributed to the _first_ message's ID) **organically incorporated "pineapple"** into its answer — direct, unambiguous proof the steer was injected into the live turn and answered in the same response, exactly as `docs/features/steering-and-queueing.md` describes, and **not** a cancel-and-restart. The specific "steer misses the injection window and auto-promotes to the queue" sub-case was not independently reproduced (it's timing-dependent on exactly when the window closes) — not contradicted by anything observed, just not forced in this pass.
- **No paid overages/extra billing enabled**: no BYOK, no billing configuration touched; usage stayed within the account's existing entitlement (modest real AI-credit consumption from the handful of test turns above, visible in the quota reads, no overage triggered).

### Cleanup confirmed

Scratch directory (`node_modules`, isolated `COPILOT_HOME`, all PoC scripts) deleted entirely. No lingering spawned `copilot-runtime` process tied to the scratch home (only the pre-existing, unrelated VS Code Copilot Chat extension's own runtime remains, untouched throughout). The real `~/.copilot/config.json`'s modification time is unchanged from before this PoC.

### What this does and doesn't establish

Establishes real technical feasibility end-to-end, corrects one wrong package pin from the feasibility pass, and surfaces the v2 API-shape gap to resolve before coding. Does **not** itself constitute approval to start the adapter — per the user's explicit instruction, that requires separate review of these findings.

## Compact composer and discoverable promotion: 2026-12-16

Native steering is confirmed by live F5 testing. The composer now uses a compact Queue/Steer selector during execution, one circular Send button and a separate Stop control. Agent, model, reasoning, permissions and context/Compact controls are directly accessible and wrap without clipped labels; the configuration gear menu is removed. Queue content remains outside the spacious, resizing composer.

Model and reasoning actions reuse the selected account's actual `listModels()` catalog and supported reasoning efforts. Provider-default reasoning uses the catalog's default model without assigning a model default to the agent. Reselecting the same model preserves reasoning. Configuration remains disabled during that agent's active turn; tooltips explain that changes apply to the next turn. No catalog names or reasoning levels were hardcoded.

Eligible queue rows now show a labelled Steer now action. The existing native promotion reservation, acceptance-only consumption, rejected-position retention and uncertain-outcome recovery are unchanged.

Verification: 366 tests passed, 3 existing skips, using the full serial suite to avoid the known parallel 20ms timeout-test contention. Compilation, typecheck, lint, formatting and diff checks passed. Browser fixtures pass at 180–760px without overflow or runtime errors. F5 recheck: select model/reasoning on each account, retain selections during streaming/navigation, verify active-turn configuration is disabled, then promote a non-head queued prompt with Steer now and inspect one accepted history entry.

## Streaming interaction corrections: 2026-12-16

Streaming rebuilt every agent option on each state update and reset textarea height even when the draft was unchanged. Options now retain immutable agent identity, selection and focus; roster/status updates wait while the picker is focused. Configuration and submission controls update only when their inputs change. Textarea resizing runs on input, accepted submission and viewport resize. The separate redundant working-status row is now screen-reader-only.

The configuration popover was positioned relative to the gear: browser reproduction measured its left edge at −24px in a 180px sidebar. It now anchors across the composer toolbar, stays inside the viewport and scrolls when necessary. Browser checks at 180–760px widths and 320/800px heights verify visible, clickable model controls. Fifty streamed updates preserve the open menu, focused picker, selected agent, option nodes and textarea size, with no picker/menu subtree mutations.

Working agents show distinct Queue and Steer actions; Enter uses the configured default, and Cmd/Ctrl+Shift+Enter uses the other action. Idle agents show normal Send. Explicit Steer always requires the captured native task/turn, including after a completion race; missing or stale identities reject without queue/cancel fallback. Accepted steering is persisted as presentation metadata and labelled “You · Steered @agent” in history. Existing unlabelled history is not inferred or migrated. Running-agent configuration remains protected by host guards.

Verification: the complete suite passed serially (`--test-concurrency=1`): 365 tests passed, 3 existing skips. The standard parallel run hit the existing 20ms execution-timeout test before its first delta; it remains unchanged. Compilation, typecheck, lint, formatting and diff checks passed. Browser checks cover 180–760px widths, 320/800px heights and 50 streamed updates with changing context telemetry.

Live F5 verification: RPC `10` accepted the meaningful architecture-plus-security follow-up with matching requested/actual task and turn IDs on the existing persisted thread. History contains the original prompt plus one labelled steering instruction under that same task ID. The task completed, and its final response contains both “Architecture and component responsibilities” and “Security findings”. No separate task or provider turn was created for the steering instruction. Picker/menu interaction in the real F5 shell still requires user acceptance; browser checks do not substitute for it.

F5 checks: keep the agent picker and configuration menu open during a long streamed response; switch to an idle agent and submit immediately. Verify menus at narrow widths, selected model/reasoning/permissions, and blocked configuration of a running agent. During read-only architecture analysis, send “Also analyze security vulnerabilities. Do not modify files.” with Steer; verify matching RPC/thread/turn IDs, one labelled history entry and both topics in the same response. Queue a separate follow-up to confirm it remains a later turn. Recheck rejection/draft preservation, Stop isolation and queue recovery.

## F5 queue dispatch investigation: 2026-12-16

Live persisted session inspection found paused agent queues with pending work. Recovery incorrectly paused agents for completed historical queue tasks, so a later idle submission could remain queued after reload. Recovery must pause pending or uncertain work only; existing pause flags remain respected because their original cause is unknown. A paused queue must explain how to Resume or Run now. Run now explicitly claims one selected pending task atomically and leaves the queue's pause state unchanged. It uses the existing turn/permissions/write-reservation path; competing claims and steering reservations remain excluded.

The latest F5 logs contain normal turn starts but no steering RPCs. Add identity-bound host preflight and sanitized RPC request/response/failure diagnostics before claiming that live steering is fixed. A later live F5 attempt was accepted by the provider; see verification below.

Run now is a one-shot normal turn under the original task ID. It leaves pause state and other queue positions unchanged; competing dispatches, claimed items and steering reservations are rejected. Move to front uses the existing pending-only reorder operation. The composer hides Queue/Steer for idle agents, and routes explicit mentions using that agent's execution snapshot. Agent options show Working/Available/Queue paused. Running responses have independent Stop controls.

Paused submissions no longer create an empty queue worker: that transient worker could reject an immediate Run now as already dispatching. Completed native streams no longer advertise a steerable turn while buffered output finishes rendering. Steering traces record RPC IDs, actual thread/expected turn, redacted input shape, response turn or sanitized provider error. Host traces include session/agent/task routing before provider preflight. Existing account and credential flows are unchanged.

Verification: 361 tests passed, with 3 existing skips. One repeated run hit the existing 20ms execution-timeout test before its first delta; the full suite passed on rerun without changing that test. Compilation, typecheck, lint, formatting and diff checks passed. Browser fixtures pass at 180–760px without overflow or runtime errors. Live F5 logs confirm explicit Resume dispatched the retained prompt, and the next eligible submission reached running state with `paused=false`, no conflicting active task and a connected provider. Live F5 steering RPC `13` was accepted: host requested/actual task and turn IDs matched, the request targeted the persisted agent thread, and the response returned the same turn ID. Persisted history has the original user message plus one steering message under the same task. Two different agents were simultaneously running on distinct persisted threads, with another same-agent prompt still queued. Model compliance with the correction, queued promotion, Run now, rejection and uncertain transport recovery still require live acceptance.

F5 checks for this correction:

1. Resume any previously paused queue explicitly. After an ordinary turn completes, reload with no pending work and submit a fresh prompt: it must start without Resume. Existing explicit pauses must remain visible and respected.
2. Start a long read-only coder turn; send to idle rev, including by explicit mention. Both must execute independently. Queue/Steer must appear only for a working selected agent.
3. Pause rev with two pending prompts. Run now on the second must execute it once as a separate turn, leaving the first queued and rev paused. While coder works, move a later coder prompt to the front and verify persisted order after completion/reload.
4. Steer a long active turn from the composer and a queued prompt. Compare `[steer-route]` identities with correlated `[steer-rpc]` request/response. Verify an accepted instruction changes the same native turn without duplicate history. Reject/stale/uncertain steering must preserve drafts or recovery items. Native RPC acceptance is verified for a composer submission; queued promotion and the model's final response still need live acceptance.
5. Stop one running response while another agent waits for approval. Verify the other response and approval remain usable; recheck writer conflict protection, recovery and narrow layouts.

## Independent execution and composer corrections: 2026-12-16

The host-wide queue worker serialized unrelated agents. Workers now use the existing session/immutable-agent scope and atomic task claims. An idle agent starts without waiting for another agent; same-agent follow-ups retain their persisted order. Streams render from each task's persisted response parts. Stop rejects only the target agent's approvals. Account-level quota state and provider thread ownership are unchanged.

Confirmed steering defects: changing the composer agent did not refresh its task/turn snapshot, and turn readiness was not published until a stream event arrived. Selection now refreshes state; a turn-start hook publishes the native thread/turn identity before output. Both steering entry points retain the existing expected-turn check, promotion reservation and rejection/uncertainty recovery. Selecting Steer while idle starts an ordinary turn; a captured stale turn never falls back to queueing. The latest three F5 Orpheus logs contained no steering diagnostics. Sanitized steering logs now record thread/expected-turn IDs and acceptance/rejection without prompt content. Automated tests verify routing and failures; live steering effectiveness remains open.

No existing repository-write lock was found. A small reservation in orchestration rejects unrelated overlapping writers before provider submission; read-only agents remain independent. Full access conflicts with any other writer because its scope is unrestricted. A delegated child may inherit its waiting ancestors' write access, but unrelated writers remain excluded. Writer cancellation waits for provider interruption acknowledgement. If interruption is unconfirmed, its reservation stays held: stop that account's provider and reload Orpheus before further writes. This protects Orpheus-managed turns; it does not isolate external editors or other extension processes.

The queue is outside the composer border. Prompts show their intended agent and retain inline editing, reorder, preview, Pause/Resume and recovery. The input starts taller and grows to 240px. Model, reasoning and permissions are in a compact configuration menu; context usage, Compact, submission mode and separate Send/Stop remain available. Send and Stop stay together when the toolbar wraps.

Verification: 355 tests passed, 3 existing skips. New coverage includes concurrent agents, same-agent queuing, cancellation and stream isolation, refreshed steering identities, rejection without duplicate history, writer exclusion/interruption and multiline composer layout. Browser fixtures pass at 180–760px with no horizontal overflow or runtime errors. No live model inference or F5 acceptance was performed in this increment.

F5 acceptance:

1. Start a long read-only @coder turn. Select idle @rev and submit; both must stream on separate threads. Queue two more coder prompts and verify only coder waits, in order.
2. Pause coder, stop coder, then fail/retry a coder task. Rev must continue, including its approvals. Confirm prompts and independent pause states survive reload without automatic restart.
3. Switch coder → rev → coder during execution. Steer from the composer and promote a later queued prompt. Confirm the selected thread/turn receives it, one history entry appears, and other queue positions are unchanged. Rejection must preserve the draft/item; lost acknowledgement must require explicit recovery.
4. Run two workspace-write agents against the same repository. The second must report a write conflict before inference and remain recoverable. Retry after the first finishes. Recheck delegation, cross-account consent and permission ceilings.
5. At narrow and wide widths, expand/edit/reorder the external queue while keeping a multiline composer draft. Check configuration menu, Queue/Steer shortcut, agent status, separate Send/Stop, context detail and explicit Compact.

## Codex IDE UX reference applied: 2026-12-15

Inspected the installed official Codex extension `26.1212.32238` webview queue component (`230253.e8769ae275.js`) before these changes. Confirmed compact one-line previews, quiet send/delete controls, the Queued message actions menu (Edit/Move up/Move down), drag affordances and Space/arrow/Space keyboard reordering with Escape cancellation. The [official IDE settings reference](https://learn.chatgpt.com/docs/ide/settings) confirms Cmd/Ctrl+Shift+Enter inverts Queue/Steer for a single follow-up. CLI-only Tab-to-queue was not adopted.

Orpheus now follows those patterns with an overflow actions menu, drag/keyboard reorder grip, per-message mode inversion and inline editing. Context usage and the explicit Compact action sit in the composer toolbar alongside the Queue/Steer picker and distinct Send/Stop. Existing agent selection, scoped IDs, persistent Pause/Resume and uncertain-outcome recovery are retained for Orpheus's multi-agent model. Backend queue/steering/authorization semantics are unchanged. Inspection used packaged UI assets and public documentation, without accessing official-extension credentials or copying its implementation. Live inspection of an authenticated Codex conversation was not performed.

F5 acceptance: expand the queue, open its actions menu, edit multiline text, reorder by menu/drag/Space+arrows, cancel a pickup with Escape, and confirm boundary actions stay disabled. During an active turn, use Cmd/Ctrl+Shift+Enter to invert one submission without changing the picker. Confirm Tab navigation, draft preservation, selected-agent steering, explicit recovery and toolbar usability at narrow widths.

Verification: 350 tests passed, with 3 existing skips. Compilation, typecheck, lint, formatting and diff checks passed. Browser layout checks passed at 180–760px; live F5 acceptance remains open.

## Promote queued prompts through native steering: 2026-12-15

Pending prompts have a compact, accessible Steer now icon, enabled only for the selected agent's compatible active turn in the same session. Any queue position is eligible. The request captures immutable session/agent/queued-task/active-task/turn IDs and reuses native steering. A serialized per-item reservation prevents normal dispatch, duplicate promotion or edits while acceptance is pending, without pausing or cancelling the active turn or other prompts.

Acceptance atomically marks the queued item complete and appends exactly one user-history entry associated with the active task and original queue ID. A confirmed provider rejection releases the reservation without changing queue position; normal queue draining remains available. Transport failures or late acknowledgements retain an interrupted, unconfirmed steering item for explicit Retry/Remove. It cannot automatically dispatch again. Reload converts unresolved reservations to uncertain recovery items. JSON-RPC rejection codes are preserved so definitive rejection can be distinguished from an uncertain transport outcome.

Regression coverage verifies non-head selection, success-only history, duplicate promotion exclusion, concurrent normal claims, rejection/uncertainty, explicit recovery, crash recovery and UI identity/eligibility. Full suite: 348 passed, 3 existing skips. Compilation, typecheck, lint, formatting and diff checks passed; isolated browser checks passed at 180–760px. F5 acceptance remains open: steer a later queued item during a long SIWC turn; verify one history entry and unchanged other prompts; check idle/wrong-agent controls are disabled; reject steering or interrupt its connection and inspect retained position/recovery without automatic replay.

## Queue ordering controls and inline editing: 2026-12-15

Reorder controls now read the latest pending IDs when clicked and disable moves outside pending-only boundaries, including both arrows for a single item. The existing serialized store already persists explicit queue order and rejects stale/claimed/terminal items; no storage or dispatch changes were needed. Regression coverage confirms ordering survives reopening storage and is used by subsequent atomic claims.

Queued prompts edit inline in a multiline textarea with Save/Cancel. Cancel leaves the persisted prompt unchanged; edits never touch the composer draft. Save uses the existing queue-edit mutation instead of a VS Code input dialog. Unrelated renders retain editor input; accepted state closes the editor, and claimed tasks cannot be edited or saved through stale controls. Failed/cancelled recovery rows are grouped separately under Needs attention, retaining Retry/Remove. The compact collapsible header, accessible icons, integrated Queue/Steer, separate Send/Stop, context ring and explicit Compact action remain.

**Verification:** 344 passed, 3 existing skips; compilation, typecheck, lint, formatting and diff checks passed. Browser fixture checks exercised actual reorder and inline-edit controls, boundaries and independent drafts at 180–760px without overflow or browser errors. F5 recheck: pause a queue with three pending prompts, reorder and reload, verify dispatch order; test one-item boundaries; Save/Cancel multiline edits while retaining a composer draft; let an edited task be claimed and confirm stale Save cannot change it; inspect failed/cancelled recovery rows and narrow/wide layouts. Live F5 acceptance of these corrections remains open. No commit, stash, reset or push was made.

## Queue and composer presentation refined: 2026-12-15

The queue is a compact, collapsed-by-default section above the composer. Its header shows the pending count and an accessible Pause/Resume icon; running/dispatching tasks remain in the conversation timeline. Preview text truncates with full tooltips. Edit, Remove, Retry and reorder use the shared quiet icon buttons. Queue/Steer now lives inside composer controls, with Send and Stop in distinct columns. Context usage has a small circular indicator, retaining the actual displayed percentage/token details and the explicit Compact action. Queue, steering, persistence, recovery and authorization logic were not changed by this refinement.

Browser fixture checks passed at 180/240/280/320/360/560/760px with no horizontal overflow, overlapping Send/Stop controls or browser errors. UI regression coverage verifies disclosure, count filtering, icon labels/tooltips, expansion preservation and unchanged action identity. F5 presentation acceptance: expand/collapse, inspect full previews, use keyboard queue icons and Pause/Resume, select Queue/Steer, check simultaneous Send/Stop and context details/Compact at narrow and wide sidebar widths.

## Persistent prompt queue and native steering implemented: 2026-12-15

The approved plan is implemented with the final safeguards in [prompt-queue-steering-plan.md](specs/001-orpheus-foundation/prompt-queue-steering-plan.md). Queued prompts are existing session tasks with persistent order independent of timestamps. Claims exclude any conflicting running/dispatching task for that session/agent; execution and retry use the same persistent reservation guard and original task identity. Host dispatch remains serialized. Failed/uncertain execution pauses the queue and preserves prompts/attempts; Retry requeues without silently resuming. Reload recovery marks abandoned execution interrupted and pauses queues. Closing the webview pauses pending dispatch; opening it never resumes automatically.

Queue controls provide full-text previews, edit, remove, reorder, Pause and Resume. The composer remains usable during execution. Queue/Steer is selectable in the composer, Management Settings and `orpheus.defaultPromptSubmitMode` (Queue default). Drafts clear only after correlated acceptance and retain edits or changed contexts. Native steering sends `expectedTurnId`; stale task/turn identities or failed acknowledgements are rejected without queue/cancel fallback or false history. The generated response schema supplies only `turnId`, with no additional semantic docstring; updates are guarded against stream replacement/completion. `/compact` is intercepted before routing and cannot reset an active execution lock. Manual compaction and context telemetry are preserved. Native authentication remains disabled per T079; no authentication investigation or provider integration was reopened.

**Verification:** 339 tests passed, 3 existing skips (2 native-auth-disabled tests, 1 gated live-provider). Regression coverage includes conflicting claims, ordering/recovery, task-ID reuse, uncertain failures, paused retries, steering acceptance/rejection and late responses, history, and switching conversations during a queued turn. Compilation, typecheck, lint, formatting and diff checks passed. No live model inference was performed; live acceptance remains T088. No commit, stash, reset or push was made.

**Precise F5 acceptance (T088):**

1. Start a long SIWC turn. While it streams, submit three Queue follow-ups. Confirm the composer remains usable, each prompt appears once, and execution stays serial.
2. Pause the queue while the first turn runs. Preview the full queued text, edit an item, remove another and reorder the remainder. Confirm the active turn continues; the next prompt waits for Resume and follows the edited persistent order.
3. Switch agent/conversation during execution. Confirm pending rows and Pause/Resume target the selected immutable identity, while the original work continues in its original conversation. Switch back and verify the full stream/history.
4. Stop a running queued turn or deny an approval. Confirm the failed/cancelled prompt remains visible, later prompts wait, Retry retains the task and previous attempt, and execution requires explicit Resume. Confirm pending approvals remain visible outside collapsed delegated responses.
5. Close/reopen the Orpheus view, then reload F5 with queued and in-flight work. Confirm pending prompts survive; abandoned running/dispatching work is interrupted and nothing silently restarts. Resume explicitly. Never assume an interrupted task had no external effects.
6. During an active turn select Steer and send a clear correction. Confirm native acceptance without starting/cancelling another turn, one history entry, and subsequent output from the same turn. Try Steer while idle or immediately after completion: expect a visible error, retained draft and no queued fallback.
7. Change the default Queue/Steer behavior in Management Settings and reload. Confirm the default changes. Type a replacement draft before a submission acknowledgement: the replacement must remain.
8. With a draft present, inspect context telemetry and click Compact while idle. Confirm the draft and native compaction behavior survive. While busy, `/compact` must report that compaction is unavailable, never queue/steer the command or unlock the active worker. Exercise existing MCP delegation and approval/cancellation paths for regressions.
9. Check narrow/wide layouts, keyboard selection and queue controls. Confirm long previews truncate with full tooltips and controls remain reachable.

## Prompt queuing and active-turn steering: plan approved, not yet implemented: 2026-12-15 (later same day)

Full design: [specs/001-orpheus-foundation/prompt-queue-steering-plan.md](specs/001-orpheus-foundation/prompt-queue-steering-plan.md). No source changes made in this pass — this is a planning-only handover; implementation is left to the next pass.

**Key finding**: the pinned `@openai/codex@0.177.4` binary's own schema (regenerated read-only via `node node_modules/@openai/codex/bin/codex.js app-server generate-ts --out <tmp>`, both default and `--experimental`, then deleted — not just a repo-code grep, which had found nothing) confirms a real `turn/steer` RPC: `TurnSteerParams {threadId, clientUserMessageId?, input, expectedTurnId}` → `TurnSteerResponse {turnId}`, with `expectedTurnId` enforced server-side as an optimistic-concurrency precondition against the active turn. Genuine steering is feasible and is what the plan implements — cancel-then-resubmit simulation was explicitly ruled out.

**Core design decisions** (see the plan for full detail and rationale):

- Queued prompts reuse `SessionTask` with two added statuses (`'queued'`, `'dispatching'`) rather than a new store — nothing is ever deleted before a confirmed successful dispatch; failed/cancelled queue items stay visible and recoverable via the existing `Orchestration.retry()`.
- Dispatch claims the oldest queued task atomically inside the existing per-session serialized `mutate()` — the sole duplicate-execution guard, not an in-memory flag.
- Pausing (`Session.queuePaused`, per agent) is explicit and persisted; nothing auto-resumes a paused or restart-interrupted queue — the user must explicitly click Resume.
- Dispatch closures are pinned to the `sessionId`/`agentId` captured at claim time, never to "the currently displayed session," so switching sessions/agents in the webview cannot redirect or interrupt a queued/in-flight dispatch.
- Steering discards a `turn/steer` response if a newer turn has since replaced the one it targeted; history gets exactly one entry, appended only after the RPC succeeds; any failure (including an `expectedTurnId` mismatch) surfaces as a visible error and is never silently downgraded into a queued prompt or a cancellation.

## Real per-agent context usage telemetry, composer indicator, automatic-compaction visibility (T080-T083): 2026-12-15 (later same day)

### What was built

Returning to the context-management roadmap (native auth decided and closed in the entry below). Wired the `thread/tokenUsage/updated` notification and the `contextCompaction` item type T077 found but left unwired, reusing existing mechanisms throughout rather than inventing new ones: the per-account notification-subscription pattern already used for quota (`onQuotaUpdated`/`onQuotaChange`), the reverse threadId→session/agent lookup already used by MCP (`resolveThreadIdentity`), and the existing activity pipeline (`codexActivity`).

- **Telemetry capture** (`codexAdapter.ts`): a new `onContextUsageUpdated` listener set, fired on every `thread/tokenUsage/updated` notification **unconditionally** — not gated on an active stream, so it fires during ordinary turns, during/after `/compact`, and for notifications arriving with no turn in progress at all (confirmed by a fixture case attached to `thread/compact/start`). `CodexAdapterRegistry.ensureConnected()` subscribes per account (mirrors the existing quota subscription exactly) and reports `(accountId, threadId, usage)` via a new `onContextUsageChange` hook. `extension.ts` resolves identity with the **existing** `resolveThreadIdentity` and persists to `Session.contextUsage[agentId]`, stamped with the thread ref and the agent's model at the time of the report.
- **Calculation semantics — corrected mid-review, now right**: the first draft used `tokenUsage.total.totalTokens`. Per correction, `total` is cumulative session consumption (monotonic, never shrinks — using it would make "usage decreases after compaction" impossible to represent) while `last` is the active context size (this turn's own total — what the next request would actually send). Context occupancy is `last.totalTokens`; percentage is `last.totalTokens / modelContextWindow * 100`, shown **uncapped** when `modelContextWindow` is known, raw token count when it isn't — never a clamped, capped, or reserved-overhead-adjusted figure. `strings` on the pinned binary (read-only, no credentials) surfaced real native-TUI status fields (`context-remaining`, `context-used`, `used-tokens`, `token_budget`, `auto_compact_fallback_buffer_tokens`) confirming "remaining vs. a budget" is the real model, but a stripped release binary has no extractable arithmetic beyond that — the raw ratio is shown rather than guessing at an internal buffer subtraction.
- **Stale-telemetry invalidation** (`src/sessions/contextUsage.ts`, `liveContextUsage`): a single read-time check excludes stored usage whose `threadRef` or `model` no longer matches the agent's current one. One check covers all three invalidation triggers named (account reassignment replaces the thread ref; a brand-new thread does too; a model change is compared directly) — nothing to remember to clear at each trigger site separately.
- **Composer UI** (`chatWebviewHtml.ts`, `chat.css`, `chat.js`): a compact `#context-bar` row above the prompt textarea, deliberately **outside** `#composer-controls`'s existing hand-placed three-breakpoint grid (280px/360px) — a stacked row needs no new per-breakpoint column math. Selecting the indicator shows full detail via a native VS Code info message (`ChatViewProvider.showContextUsageDetail`, keyboard/touch-accessible) — it **never** compacts. A separate, explicit "Compact" button invokes the existing `/compact` mechanism (T075) via the same `submitPrompt`/`/compact` text interception already shipped — no new host handler for the action itself — and is disabled while `busy`. Neither button touches `#prompt`'s own value, so an unsent draft is untouched by construction, not by a special case.
- **Automatic-compaction visibility** (`codexActivity.ts`): one title-map entry, `contextCompaction: 'Context compaction'`. `codexAdapter.ts`'s shared `item/started`/`item/completed` handler (added in T075) already fell through to `codexActivity()`/`push()` unconditionally — the log line never returned early — so this one line is the entire change; the activity starts appearing in the existing timeline for both manually- and automatically-triggered compaction. **No manual-vs-automatic classification**: the first draft proposed a timing-based heuristic (flag a thread as "manually compacting" for a few seconds after `requestCompaction()`); per correction, this was dropped entirely rather than softened — `ThreadCompactStartParams` has no client-correlation field at all (unlike `TurnStartParams`'s `clientTurnId`), so no deterministic signal exists, and every `contextCompaction` activity now shows the same neutral title. Completion is reported only once `item/completed` actually fires (`codexActivity()`'s existing `completedAt`-gated status logic, unchanged) — never on `item/started` alone.
- **Automatic-compaction threshold scope — investigated, not implemented**: `ThreadStartParams` has no `model_auto_compact_token_limit`-shaped field; the only confirmed per-thread use of its generic `config` map is `permissions.*`. The threshold fields live only in the top-level `Config`, set via `config.toml`/`config/value/write` — account/process-scoped tools. Per correction, this is reported as **the schema-visible API surface, not a conclusively established architectural fact** — the runtime could have internal per-thread behavior not exposed this way, which was not verified either way. Configurable thresholds remain deferred, as instructed.

### Explicitly not built this pass

No Orpheus-side compaction scheduler, no custom summarization, no hardcoded thresholds, no estimating context size from conversation length, no manual/automatic classification heuristic, no configurable-threshold UI, no account-level aggregation of context usage. SIWC, MCP delegation, account isolation, permissions, and existing session behavior are untouched — nothing above changes any authorization, connection, or provider-selection code path.

### Regression coverage added

`tests/integration/providers-codex/codexAdapter.test.ts`: `thread/tokenUsage/updated` reports `last`, not `total`; a notification is captured with no active stream (via `requestCompaction`); per-thread isolation with two concurrent threads. `tests/unit/providers-codex/codexAdapterRegistry.test.ts`: `onContextUsageChange` fires with the connecting account id. `tests/unit/sessions/sessions.test.ts`: `setContextUsage` persists per agent and can decrease (never clamped/monotonic). `tests/unit/sessions/contextUsage.test.ts` (new): usage exceeding the context window is reported uncapped; a replaced thread or changed model excludes stale telemetry; agents are tracked independently. `tests/unit/providers-codex/codexActivity.test.ts`: `contextCompaction` reports `inProgress` until `completedAtMs` is actually present.

### Verification

`npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run compile` all pass. `npm test`: **334 passed, 3 skipped (2 native-specific, pending re-enable; 1 gated live-provider), 337 total** (11 new tests). No live model inference or real network call was made — all new coverage runs against the existing fixture app-server. No commit, stash, reset, or push was made.

### F5 verification needed (precise steps, maintainer-only — T084)

1. Send a real prompt to a real agent; confirm `#context-bar` appears with a token count/percentage after the turn completes, and that clicking it shows a detail message without affecting the conversation.
2. Click "Compact"; confirm the existing `/compact` banner behavior is unchanged, and that the context indicator updates from the real post-compaction telemetry (not reset to zero or any invented value) once a fresh notification arrives.
3. If/when Codex's own automatic compaction fires during an ordinary turn, confirm a "Context compaction" activity appears in the timeline, reporting `completed` only after the turn's own completion.
4. Reassign an agent to a different account (or change its configured model) and confirm the composer indicator disappears for that agent until fresh telemetry arrives for the new thread — never showing the old, now-invalid figure.
5. Type a draft message, then click "Compact" or the context indicator; confirm the draft is still in the composer afterward.

---

## Native Codex authentication temporarily disabled (T079): root cause confirmed in isolation, decision made, not a permanent removal: 2026-12-15 (later same day)

### Root cause, confirmed (not a hypothesis this time)

Per explicit approval, ran one final isolated investigation before deciding whether to keep native authentication: a **copy** of the maintainer's real, already-authenticated native Codex credentials (`~/.codex/auth.json`) was placed in a throwaway temp `CODEX_HOME`, and the real pinned `0.177.4` binary was driven directly over its NDJSON protocol — no Orpheus code imported or exercised.

- **Bare `thread/start`/`turn/start`** (no permission profile, no `modelProvider`): succeeded. Real identity confirmed (`account/read`: `ozgn45@gmail.com`, plan `plus`). Real assistant reply streamed back ("OK") and `turn/completed` fired cleanly. Real quota was consumed (now ~1% of the 5h window, ~37% of the 7-day window).
- **A built-in, colon-prefixed permission profile** (`permissions: ':read-only'`, no custom definition): also succeeded.
- **Orpheus's exact production config for a native account's first turn** — `permissions: 'orpheus-account-read-offline'` plus a `config.config` map defining that profile (`extends: ':read-only'`, a filesystem deny-map, a network flag) — **reproduced the exact reported error verbatim**: `"failed to load workspace requirements: invalid input parameter"`, surfacing during the inference-streaming connection (`"Reconnecting... 1/5"` through `"5/5"`, then `"Falling back from WebSockets to HTTPS transport"`) after `thread/start`/`turn/start` both already succeeded — matching the "hangs for several seconds, then fails" symptom exactly.
- This reproduced **regardless of which filesystem path was in the deny-map** — ruling out a "denying your own `CODEX_HOME`" theory formed mid-investigation. The trigger is the custom permission-profile _mechanism_ itself (a named profile that `extends` a built-in one with filesystem/network overrides), not which path it denies, and not `modelProvider` (every probe above omitted it; the earlier fix stands, see below, but it was never the cause).

**Confirmed root cause**: the custom permission-profile mechanism Orpheus uses to enforce **native credential isolation** (denying the shared native-account-storage subtree, so no agent on any account can read another native account's `auth.json`) is itself incompatible with native (ChatGPT-session) thread execution on the pinned runtime. This is a real security property, not incidental — it can't be dropped to "make native work" without weakening exactly the protection it exists for. Fixing this properly means redesigning how native accounts get filesystem isolation, which is out of scope for a quick correction.

### Decision: temporarily disable native authentication (smallest reversible change)

Per the maintainer's explicit decision and fallback criteria (standalone execution succeeds, but required integration fails and a safe fix isn't small):

- `src/providers/codex/signInFlow.ts`: `performSignIn`/`performReauthentication` refuse `authenticationMethod === 'native'` immediately, throwing `NATIVE_AUTH_DISABLED_REASON` (defined once in `codexAdapterRegistry.ts`, imported where needed — not a new feature-flag system, just one exported constant).
- `src/providers/codex/codexAdapterRegistry.ts`: `ensureConnected()` refuses a native account before any connection work. This is the single, shared entry point for direct chat (`hooks.prepare`), delegation eligibility (`isProviderAvailable`), and `/compact` (the `ensureConnected` hook added for T075) — one guard covers all three, cleanly, with the existing non-silent error-surfacing path (T050) displaying it.
- `src/extension.ts`: the sign-in QuickPick no longer offers "Native Codex" (SIWC is the only choice); `listAvailableTeammates` additionally excludes native-bound agents from delegation eligibility (MCP `list_teammates` and the dynamic-tool roster both consume this).
- `media/management.js`: the Delegation tab's "from"/"to" dropdowns exclude agents whose status is the new `accountUnsupported`; the Accounts tab shows a native account's card with an explicit "Temporarily unsupported — reassign agents to a ChatGPT (SIWC) account. Credentials are preserved." note (reusing the existing `.info-line` convention) and disables Reconnect/Reauthenticate (Sign out/Remove remain available — these don't execute anything, and removal must stay user-initiated, never silent).
- `src/ui/management/managementProtocol.ts` / `managementPanelProvider.ts`: new `AgentStatus` value `accountUnsupported`, computed ahead of the connected/disconnected check for agents bound to a native account; the Agents tab already shows per-status labels, so this needed one new label, not new UI.

**Preserved, unmodified**: native account records, credentials, and the native sign-in/credential-isolation implementation itself — only entry points are gated with an early throw, nothing is deleted. SIWC authentication and execution are completely untouched. The quota-monitoring infrastructure (`quotaFor`, `refreshQuota`, notification merging, stale/exhausted/unavailable distinctions) is unmodified and reusable as-is once native is re-enabled. Cross-account consent, permission ceilings, and MCP discovery/delegation for non-native agents are unaffected — confirmed by the full existing regression suite passing unchanged.

**Reassignment**: no new UI was needed — the Agents tab's existing edit-agent form already lets a user change an agent's bound account via a dropdown; a native-bound agent now showing "Native sign-in temporarily unsupported" makes this discoverable, and reassigning to a SIWC account is the existing flow.

### Review of the earlier `modelProvider` fix: retained, now correctly scoped as a minor correction, not "the fix"

Probes 1 and 3 above (bare config and built-in profile) both **omitted** `modelProvider` entirely and succeeded — direct empirical evidence that the pinned binary's own native-login-configured default handles inference correctly without Orpheus asserting an unverified override. The earlier change (native omits `modelProvider`; SIWC keeps its explicit, registered `'openai_chatgpt_plan'`) is retained on that basis — it's a real, justified correction (asserting a value Orpheus never registers and never confirmed was always wrong in principle, "No Invented Facts"), just not the cause of this bug. Probe 2 reproduced the failure with `modelProvider` already omitted, proving it conclusively.

### Explicitly required cleanup — done

The temp `CODEX_HOME` holding the copied `auth.json`, all four probe scripts, and the earlier protocol-schema scratch directories were deleted from the scratchpad. Verified: no credential content (access/refresh/ID tokens) appears anywhere under the scratchpad, in this repository, in any tool output logged to this conversation, or in any commit (nothing was committed this session). Per the maintainer's explicit instruction, no future investigation will reuse real external Codex credentials without separate approval — an independent, explicitly approved sign-in flow is required instead.

### What remains uncertain

Whether some different arrangement of the permission-profile mechanism (a more-specific filesystem "allow" entry, a different `extends` target, restructuring where the deny-map lives) could avoid the failure was not tested — doing so would mean more real-inference probe cycles, which is exactly the further investigation the maintainer asked not to spend right now. This is the main open question for whoever eventually revisits re-enabling native.

### Criteria for re-enabling native authentication

A way to enforce the native-credential-subtree filesystem deny-map (or an equivalent isolation mechanism that doesn't rely on a custom-extended permission profile) that does not break native thread execution — re-verified against the real pinned binary with a real native account before removing any of the guards above. Until then, this is accurately documented as disabled, not silently broken: the Accounts/Agents tabs say so, and every execution path refuses with a clear reason rather than hanging or failing silently.

### Regression coverage added

`tests/unit/providers-codex/signInFlow.test.ts`: `performSignIn`/`performReauthentication` refuse native, no account created, existing credentials/account untouched. `tests/unit/providers-codex/codexAdapterRegistry.test.ts`: `ensureConnected` refuses a native account without attempting to connect. `tests/unit/ui/managementPanelProvider.test.ts`: a native-bound agent is tagged `accountUnsupported` and still shown (never hidden). Two existing native-specific tests (`tests/integration/providers-codex/nativeAccounts.test.ts`, one test in `managementPanelProvider.test.ts`) are marked `{ skip: 'native authentication is temporarily disabled' }` with a comment pointing at the guard to remove — not deleted, since the underlying implementation they cover is preserved.

### Verification

`npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run compile` all pass. `npm test`: **323 passed, 3 skipped (1 gated live-provider test + 2 native-specific tests pending re-enable), 326 total**. The full existing SIWC, MCP delegation, and manual-compaction regression suites pass unchanged, confirming this change touches only native-specific paths. No live model inference was run as part of implementing this change (only the standalone investigation above did, against a real account with the maintainer's explicit approval). No commit, stash, reset, or push was made.

### F5 verification still useful (not blocking, native is now gated regardless)

1. Confirm a native account's Accounts-tab card shows "Temporarily unsupported" with Reconnect/Reauthenticate disabled, and a native-bound agent's row shows "Native sign-in temporarily unsupported" in the Agents tab.
2. Confirm SIWC direct chat, SIWC↔SIWC delegation, and `/compact` on a SIWC agent all still work exactly as before (no observable change expected — the automated suite already confirms the code paths are untouched for SIWC).
3. Reassign a native-bound agent to a SIWC account via the existing agent-edit form and confirm it becomes usable immediately.

---

## T078 continued: direct native execution also silently hangs; a concrete, well-reasoned `modelProvider` hypothesis fixed — NOT yet live-verified: 2026-12-15 (later same day)

### The investigation changed direction

The first pass (below) ruled out cwd/permissions/`protectedPaths`/config.toml-ordering divergence between SIWC and native, and added `[bootstrap]` diagnostics. Live reproduction then surfaced a materially different symptom than the original report: **a direct, non-delegated prompt to the native agent never produces a response at all** — no assistant reply, no error banner, just silence — confirmed by the maintainer to reproduce on real (non-trivial) prompts, not just a trivial greeting. The native account itself is genuinely connected and authenticated (quota reads succeed, 99% of the 5-hour window remaining). Delegation to the same agent hangs for several seconds before producing the "failed to load workspace requirements" error, rather than failing immediately.

This redirects the investigation away from "something differs between direct and delegated calls" (ruled out) toward "something is wrong with native turn execution itself, independent of delegation" — delegating to an agent whose own turns never complete would hang and eventually fail no matter what delegation-specific code does.

### What was found

`codexAdapter.ts` unconditionally sent `modelProvider: this.native ? 'openai' : 'openai_chatgpt_plan'` on every `thread/start`, `thread/resume`, and `turn/start`. For SIWC, `'openai_chatgpt_plan'` is a real, explicitly-registered provider: `defaultProcessSpec` passes `-c model_providers.openai_chatgpt_plan.*` flags (base URL, `env_key="ACCESS_TOKEN"`, `wire_api="responses"`, `requires_openai_auth=false`) specifically so that the shared ChatGPT token Orpheus holds can drive inference — already documented in `docs/provider-capabilities.md`: _"SIWC requires the explicit `openai_chatgpt_plan` Responses provider configuration; setting `ACCESS_TOKEN` alone does not configure inference."_

For native, `defaultProcessSpec` passes **zero** extra `-c` flags (`native ? [] : [...]`) — no provider is registered by Orpheus at all. Yet `submitPrompt()` still asserted `modelProvider: 'openai'` on every request, referencing a provider Orpheus never configured for that mode. No prior `DEVELOPMENT.md` entry or doc page documents why `'openai'` was chosen for native, or confirms it correctly routes a native ChatGPT-session login's credentials for inference (as opposed to expecting a direct OpenAI Platform API key, which native accounts don't have). Account-level RPCs (login, `account/rateLimits/read`) don't route through `model_provider` at all, which is consistent with those working while inference specifically does not.

### Fix applied — explicitly a hypothesis, not a confirmed root cause

Per the maintainer's explicit instruction: _OpenAI's `'openai'` string is itself a built-in Codex provider, so the mere absence of an Orpheus-side registration does not by itself prove it caused the hang._ This fix is implemented and tested, but **not marked resolved** until it is verified against the pinned runtime with a real native account.

- `src/providers/codex/codexAdapter.ts`: `modelProvider: this.native ? undefined : 'openai_chatgpt_plan'` in both `submitPrompt()`'s `config` (feeds `thread/start`, the `thread/resume` branch inside it, and `turn/start`'s turn-level config) and the separate, currently-unused `resumeSession()` method (fixed for consistency; it has no production caller). Native requests now omit the field entirely — `JSON.stringify` drops `undefined` keys — letting the binary fall back to whatever provider its own native login already configured, exactly as an unmodified native CLI session would behave, instead of asserting an unverified override. SIWC is completely unchanged.
- The `[bootstrap]` diagnostic log line (added in the first pass) is retained; it now prints `(native default)` when the field is omitted, so the Output channel still shows exactly what was sent.

### Regression coverage added

`tests/integration/providers-codex/codexAdapter.test.ts`: a new test drives a real native-connected `CodexAdapter` through `thread/start` (fresh), `turn/start`, and `thread/resume` (forced by shutting down and reconnecting a fresh adapter instance against the same thread — the only way to make the client not already consider the thread loaded) using the existing `inspectSentConfig`/`test/inspect` fixture mechanism, asserting `modelProvider` is absent at every one of those three RPC boundaries; the same test confirms SIWC still sends `'openai_chatgpt_plan'`. The pre-existing native-login test's now-stale `assert.equal(first.sent.thread.modelProvider, 'openai')` was corrected to assert `undefined`. `tests/fixtures/codex/fakeAppServer.ts`'s `thread/resume` case now also records `lastThreadParams` (previously only `thread/start` did), which the resume-boundary assertion depends on.

No change to `protectedPaths`, permission-profile construction, sandbox policy, or account/session isolation — only the one `modelProvider` field, confirmed by the full existing permission/sandbox/native-security test suite passing unchanged.

### Verification

`npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run compile` all pass. `npm test`: **322 passed, 1 gated live-provider test skipped, 323 total** (1 new test; 1 existing assertion corrected to match the fix, not weakened). No live model inference or real network call was made. No commit, stash, reset, or push was made.

### F5 verification needed — explicitly required before this can be marked resolved

1. **Direct native execution first**: with the Extension Development Host rebuilt (`npm run compile`, relaunch), send a real, non-trivial prompt directly to the native agent (no delegation). Expect an actual assistant response this time. Open `View ▸ Output ▸ Orpheus` and confirm the `[bootstrap] thread/start ... modelProvider=(native default) ...` line appears with no corresponding failure line.
2. **Only if step 1 succeeds**, retry the original repro: SIWC → native delegation via `delegate_task`. Then test the remaining three auth-method combinations (SIWC → SIWC, Native → Native, Native → SIWC) per the first pass's checklist below.
3. **If the error persists in either step**, paste the `[bootstrap]` line(s) and the exact error — the diagnostics remain in place specifically so a recurrence can be diagnosed from actual RPC evidence rather than another round of static analysis.

---

## MCP delegation across mixed authentication methods: investigated, several hypotheses ruled out, diagnostics added, root cause not conclusively confirmed (T078): 2026-12-15

### The report

Delegating from @rev (SIWC) to @coder (native) via MCP's `delegate_task` fails with `failed to load workspace requirements: invalid input parameter`. `list_teammates` (read-only) succeeds. The user had the chat-UI's own narration of the failure, not the `View ▸ Output ▸ Orpheus` diagnostic channel, so no RPC-level detail (request method, params) was available to this investigation. The error text does not appear anywhere in this repository (confirmed by grep across `src/`, `docs/`, prior `DEVELOPMENT.md` entries) — it is surfaced verbatim from the pinned Codex binary. A web search of public Codex issue trackers confirms this is a known, generic app-server config/workspace-bootstrap failure, not wording Orpheus produces, and not necessarily about a filesystem "workspace" semantically.

### What was checked and ruled out, by reading the code directly (not guessed)

1. **cwd/workspace plumbing is identical for direct and delegated turns.** `orpheusMcpTools.ts`'s `delegate_task` handler calls `orchestration.delegate(sessionId, agentAlias, toAlias, task)` with no explicit `cwd`; `delegate()`'s own `session.workspacePath ?? cwd` is unconditionally overwritten by `runTurn()`'s shared `hooks.prepare` call (wired to `chatViewProvider.prepareWorkspace(sessionId)` in `extension.ts`) — the exact same call a direct `handlePrompt()` turn goes through. Both paths funnel through the one `runTurn()`; cwd/workspacePath cannot diverge between them.
2. **`protectedPaths`/permission-profile construction is identical for SIWC and native in production** — this contradicts an earlier hypothesis formed mid-investigation (that SIWC accounts get an empty deny-map while native accounts get a populated one). Re-reading `codexAdapterRegistry.ts`'s `ensureConnected` directly: `protectedPaths = this.runtimeRoot ? [await this.nativeRoot()] : undefined` is computed **once, unconditionally**, and passed into every account's handle regardless of `authenticationMethod`. `codexAdapter.ts`'s own `this.native ? [codexHome!] : []` fallback never actually triggers via the real registry path. Both auth methods get the identical `[nativeRoot]` deny-map, identical named permission profiles (`protectedProfiles()`: all four `orpheus-account-{read|write}-{network|offline}` combinations plus the always-present `orpheus-conversation` profile), and identical, correct `sandbox`/`permissions` mutual exclusivity on `thread/start` and `turn/start` — re-verified against the real `0.177.4` generated schema (`ThreadStartParams.permissions`: "Cannot be combined with `sandbox`"), which Orpheus's ternary already enforces for both.
3. **No accountId/adapter cross-talk.** `delegate()`/`runTurn()` always resolve the adapter via the _receiving_ agent's own `accountId`. The MCP handler's `accountId` parameter (the caller's account, from the authenticated socket) is used only for `resolveThreadIdentity`, never passed into the receiving agent's connection or config.
4. **`config.toml` write ordering is safe.** `ensureConnected()` awaits `startMcpServerHost()` (which writes the account's isolated `config.toml`) to completion before `adapter.connect()` spawns the app-server process — no write/spawn race, for either auth method.
5. **No committed F5 logs were available** to inspect (checked for `output_logging_*`/`Orpheus*.log` artifacts; none exist outside an active Extension Development Host session, as expected).

None of the above are "previous foundation investigations" repeated — they are new checks specific to this delegation-across-auth-methods report, kept brief here because every one came back negative.

### Why no auth-method-specific fix was written

Inventing a code change now, without the exact failing RPC/parameter, would be exactly the "unnecessary authentication-specific orchestration logic" explicitly ruled out by the brief — built on a guess rather than evidence. This matches the project's own established pattern for prior uncertain MCP investigations (e.g. the `delegate_task`/Guardian entries below): add precise diagnostics, state plainly what's confirmed versus not, and give exact next steps rather than a speculative patch.

### What was implemented

- **Sanitized `[bootstrap]` diagnostics** (`src/providers/codex/codexAdapter.ts`'s `submitPrompt()`): logged immediately before `thread/start`, `thread/resume`, and `turn/start`, and on failure of any of them, naming the auth method (`native`/`siwc`), `cwd`, `modelProvider`, the resolved permission profile or sandbox mode, and the model — no secrets, no prompt/instructions text. Reuses the existing `this.log` sink (`View ▸ Output ▸ Orpheus`); no new logging mechanism. The next live failure's Output channel line now contains everything needed to name the actual malformed parameter without further guessing.
- **Regression test, `tests/unit/orchestration/delegate.test.ts`**: "a delegated turn sends the receiving agent the same cwd/workspaceFree/conversationDirectory a direct turn would, across mixed SIWC/native accounts" — configures a SIWC agent and a native agent on separate accounts, drives one direct turn and one delegated turn to the native agent, and asserts the adapter receives identical `cwd`/`workspaceFree`/`conversationDirectory`. This locks in ruled-out hypothesis #1 as a permanent guarantee rather than a one-time check.
- **Regression test, same file**: "cross-account delegation between SIWC and native accounts still requires explicit consent, not bypassed by differing auth methods" — confirms `evaluateDelegationDecision`'s cross-account `'ask'` floor (`fromAgent.accountId !== toAgent.accountId`) still applies when the two accounts also differ by authentication method, and that a denial is honored (adapter never called). No change to `orchestration.ts`'s authorization code was needed — this test proves the existing logic already covers the mixed-auth case correctly.

### Verification

`npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run compile` all pass. `npm test`: **321 passed, 1 gated live-provider test skipped, 322 total** (2 new tests). No live model inference or real network call was made. No commit, stash, reset, or push was made.

### F5 verification needed (precise steps, maintainer-only — T078)

For each combination below, open `View ▸ Output ▸ Orpheus` **before** triggering delegation:

1. **SIWC → SIWC** and **Native → Native**: expected to succeed — this establishes a baseline. If either also fails, the bug is not actually about _mixed_ auth methods, and the next investigation should drop that framing entirely.
2. **SIWC → Native** (the reported failure) and **Native → SIWC**: capture the `[bootstrap]` line(s) for the receiving agent's connection and the exact error text. If it recurs, paste the `[bootstrap] thread/start ...` (or `thread/resume`/`turn/start`) line plus the error verbatim — that single line now carries fresh-vs-resume, auth method, cwd, modelProvider, permission profile, and model, which should be enough to name the exact malformed parameter in a focused follow-up.
3. For whichever combination fails, also address the receiving agent **directly** (an ordinary chat message, not delegation) before retrying delegation to it — this isolates whether a "cold" first-ever connection triggered specifically _during_ another agent's active turn (nested inside delegation) is a factor independent of auth method.

## Explicit `/compact` implemented (T075); real protocol schema regenerated and a fixture-drift bug found and fixed; automatic-compaction feasibility investigated and reported, not built (T077): 2026-12-15

### What was implemented: manual `/compact`

`Orchestration.compact(sessionId, agentAlias)` (`src/orchestration/orchestration.ts`) is now the one production caller of the Codex adapter's existing `requestCompaction()` (`thread/compact/start`), which until now was implemented but never invoked by anything (per T051's earlier drift review). It is reachable only by typing `/compact` in the chat composer for the currently selected agent (`ChatViewProvider.submitPrompt` intercepts it before the workspace-trust check; `compactAgent()` reuses the existing `busy`/`activeAlias`/`warning`/`error` state fields — no new `ChatRenderState`/`WebviewMessage` fields, no new UI). It never touches `session.history` or `session.tasks`, and only ever resolves the one targeted agent's own `threadRef` — other agents' threads and the full visible transcript are untouched by construction, not by a special-cased check.

**Locking, corrected from an earlier draft of this plan**: a `compacting: Set<string>` (keyed `sessionId:agentAlias`) is checked-then-added synchronously as the literal first statement of `compact()` — no `await` in between — mirroring `runTurn`'s own `active.has`/`active.set` convention exactly, so two concurrent `compact()` calls, or `compact()` racing a new turn, can't both pass the check before either acquires the lock. `runTurn` gained one symmetric line checking the same set, so a turn can't start on an agent whose context is mid-compaction either — conflict prevention is bidirectional from one shared lock, not a check per call site. `compact()` also calls `agents.validateBinding()` (account/provider still valid) and `sessions.get(sessionId)` (session still exists) before touching `getThreadRef`, matching `runTurn`/`delegate`'s own ownership-validation convention rather than `cancel()`'s lighter one.

**Lazy connection, also corrected**: `Orchestration.getAdapter()` is not itself connection-safe (confirmed by reading `extension.ts`'s wiring — it throws if the account isn't already connected; only `runTurn`'s `prepare` hook actually calls `codexAdapters.ensureConnected`). Reusing `prepare` wholesale for compaction would have dragged in irrelevant workspace-selection and `assertExecutionAllowed` logic, so `ExecutionHooks` gained a new, narrower optional hook instead: `ensureConnected?: (agent) => Promise<ProviderAdapter>`, wired in `extension.ts` to the same `codexAdapters.ensureConnected()` call `prepare` already makes. `compact()` falls back to the plain resolver when the hook isn't wired (tests).

### A real schema investigation, not just a fixture round-trip

Regenerated the pinned `0.177.4` binary's own TypeScript protocol bindings directly (`codex app-server generate-ts`, both with and without `--experimental` — identical, so none of this is experimental-gated) rather than trusting the committed test fixture. This found a genuine, previously-undetected drift: **the fixture's `thread/compact/start` response, `{status: 'completed'}`, does not match the real schema**, which is `Record<string, never>` — a bare empty ack with no status field at all. Fixed in `tests/fixtures/codex/fakeAppServer.ts`.

The schema also confirmed the real completion signal is a `ThreadItem` of `type: "contextCompaction"`, delivered through the notification methods (`item/started`/`item/completed`) Orpheus's `codexAdapter.ts` already listens to for every other item type — no new subscription needed, just one new log-only branch (`[compact] observed contextCompaction item for thread ...`) in the existing shared handler. The older `thread/compacted` notification still exists but its own doc comment marks it deprecated in favor of this item type.

**Deliberately not resolved, and said so rather than guessed**: whether `thread/compact/start`'s response settles _before or after_ the real compaction work completes — i.e., whether the empty ack means "done" or merely "started, watch for the item." Nothing in the schema says which, and this can only be settled by a live call against the running binary. `requestCompaction()` therefore keeps its existing behavior (await the RPC response, resolve) unchanged; the new log line exists specifically so the next live F5 run (T076) can show empirically which happens first, rather than this pass guessing.

### Automatic-compaction feasibility: investigated and reported, nothing built (T077)

Explicitly instructed to implement manual compaction first and report automatic-compaction findings rather than build it. The same schema regeneration answered all three open questions:

- **Context-window usage telemetry exists**: `thread/tokenUsage/updated` → `{threadId, turnId, tokenUsage: {total: TokenUsageBreakdown, last: TokenUsageBreakdown, modelContextWindow}}`. Real, stable, per-thread — distinct from both `account/rateLimits` (subscription quota) and the separate `account/usage/read` (`AccountTokenUsageSummary`: lifetime tokens, peak daily tokens, streak counters — a third, billing/activity concept, investigated and deliberately not used anywhere). Unused in this codebase today.
- **Configurable automatic-compaction thresholds are real, not prose-only**: `Config.model_auto_compact_token_limit`/`model_auto_compact_token_limit_scope` are genuine protocol fields (previously only mentioned in `docs/architecture.md` prose, now schema-confirmed), writable at runtime via `config/value/write`/`config/batchWrite` (with an optional `reloadUserConfig` hot-reload flag) — a cleaner mechanism than hand-writing `config.toml`.
- **A compaction-event item exists** (`contextCompaction`, above) that already flows through the exact same handler Orpheus uses for every other mid-turn activity — exposing Codex's own _automatic_ compaction as a visible chat event would mean teaching `codexActivity()` one more case, nothing architecturally new.

None of this was implemented. If approved as a follow-up: a new `tokenUsage` capability flag + listener for context-usage display (never inside the Accounts-page quota card, never estimated from conversation length); a `codexActivity()` case for `contextCompaction` so automatic mid-turn compaction becomes a visible chat activity; a Settings-tab control (same pattern as the existing `orpheus.mcpDelegationEnabled` checkbox) writing the auto-compact threshold through `config/value/write` — which keeps Codex as the _only_ compaction trigger, never a second Orpheus-side scheduler, satisfying "prefer provider-native configuration" and "prevent redundant automatic compaction" by construction rather than by a new check. Still unverified without a live call: whether `reloadUserConfig` actually hot-reloads into an already-connected thread, and whether `thread/tokenUsage/updated` fires reliably enough per-turn to be a trustworthy basis for a future "approaching your context limit" hint.

### A real test flake found and fixed along the way

An early version of one `compact.test.ts` case used `await new Promise(resolve => setTimeout(resolve, 0))` to wait for a concurrently-started turn to register as "active" before attempting a conflicting `compact()` call. This passed reliably standalone but failed intermittently under the full suite's heavier load: `runTurn`'s guard runs after a real `fs.readFile` (`agents.resolve()`), not a pure microtask, so a fixed-delay timer can race ahead of it under thread-pool contention — and did, non-deterministically, in a full-suite run. Fixed by waiting on an actual causal signal instead (wrapping `adapter.submitPrompt`, which `runTurn` only calls _after_ registering the task as active) rather than a timing guess. Confirmed stable across three consecutive full-suite runs after the fix.

### Docs/spec reconciled

`specs/001-orpheus-foundation/spec.md`'s FR-010 now explicitly covers both automatic and explicit compaction, the "don't fabricate/don't conflate with quota" constraints, and the "prefer provider-native configuration over a scheduler" principle. `tasks.md` gained T075 (manual, done)/T076 (live F5 acceptance, open)/T077 (automatic-compaction investigation, done) under a new "Explicit context compaction (FR-010)" section. `docs/architecture.md` and `docs/provider-capabilities.md` updated to describe the real schema findings and the now-real production caller, without upgrading anything to "live-verified" that wasn't.

### Verification

`npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run compile` all pass. `npm test`: **319 passed, 1 gated live-provider test skipped, 320 total** (11 new tests: 7 in `tests/unit/orchestration/compact.test.ts`, 3 in `tests/unit/ui/chatViewProvider.test.ts`, 1 in `tests/integration/providers-codex/codexAdapter.test.ts`), confirmed stable across three consecutive full-suite runs. No live model inference or real network call was made; the protocol regeneration ran the pinned binary's own `generate-ts` subcommand only, never `turn/start` or any authenticated RPC. No commit, stash, reset, or push was made.

### F5 verification needed (precise steps, maintainer-only — T076)

1. With an agent that already has an active conversation thread, type `/compact` alone in the composer and send it. Expect the existing "working… @alias" row to appear briefly, then a banner reading "Context compacted for @alias." — no numbers, no quota language. The conversation transcript above it must not change.
2. With `View ▸ Output ▸ Orpheus` open during that same call, look for `[compact] observed contextCompaction item for thread ...`. Its presence/absence and timing relative to the banner appearing is the one piece of evidence needed to close the open question above (does the ack-then-log order ever reverse) — report what you see either way.
3. Try `/compact` while the same agent has a prompt actively running: expect it to be rejected via the error banner, not silently accepted. Try sending a normal prompt to an agent immediately after starting its `/compact` (before the banner appears): expect that submission to be rejected rather than silently queued or dropped.
4. Confirm a second agent's own conversation and provider thread are completely unaffected by compacting the first.

## Found and fixed: exhausted-quota accounts had no chat-side signal at all; T069 cross-account consent fixture gap closed; tasks.md reconciled: 2026-12-15

### Real bug found and fixed: chat had zero quota-exhaustion awareness

Asked to verify that an exhausted account shows a clear chat banner rather than silently accepting prompts with no response. Grepped every reference to `'exhausted'` in the tree: it existed only in `codexAdapterRegistry.ts` (the `quotaFor()` status computation) and the Accounts-page rendering (`media/management.js`) — never in `chatViewProvider.ts` or `media/chat.js`. `submitPrompt` sends a prompt with no quota check at all, by design (FR-012: quota is informational, never blocking/scheduling/retrying) — but nothing told the chat view itself that the account was out of quota, so a real exhaustion would be indistinguishable from the provider just taking a long time, with no indication anything was wrong until (if) the provider eventually returns an error.

**Fix**: `ChatViewProvider.buildBaseState()`'s existing per-agent `warnings` computation (already used for `collaborationWarning`, rendered in the same `#error`/`warning` banner `media/chat.js` already displays) now also checks `codexAdapters.quotaFor(agent.accountId).status === 'exhausted'` — a pure cached-state read, no RPC, matching the existing "rendering performs no quota RPC" rule — and appends `"Quota limit exhausted for <account label>. Requests may fail or return no response until it resets."` Purely additive and informational: does not block `submitPrompt`, does not retry, does not switch accounts — consistent with FR-012. Because `buildBaseState()` is re-run on every streamed state update, the banner stays visible for the whole duration of a hung/silent turn, not just before submission.

Not changed, and why: `codexAdapter.ts`'s `inactivityTimeoutMs`/`requestTimeoutMs` default to `0` (no deadline) — per T058, this is an intentional default, not a bug, and adding automatic quota-based cancellation or retry would be exactly the "automatic handover/adaptive routing" explicitly out of scope for this pass. The banner is the correct, minimal fix: it makes an exhausted account visible to the user instead of adding new blocking/scheduling behavior.

New test: `tests/unit/ui/chatViewProvider.test.ts` — "host surfaces a chat banner when the account quota is exhausted" (a connected account with `quotaFor` returning `'exhausted'` produces the expected `warning` text in the posted state).

### T069: cross-account consent fixture coverage added (closes the one concrete non-interactive gap found)

Audited every "comparison with dynamic tools" and "cross-account consent" angle left open in T069 against the actual code, not by guessing:

- `delegate_task` (MCP, `orpheusMcpTools.ts`) and `delegate_to_agent` (dynamic tool, `chatViewProvider.ts`'s `handleAgentToolCall`) both call the exact same `Orchestration.delegate()` — not two parallel implementations that could drift. This means "comparison with dynamic tools" is satisfied by construction (shared code, not shared-looking code), and a dedicated side-by-side test would only assert the same function returns the same thing twice. No test added for this; nothing to fix.
- Cancellation (existing test, `orpheusMcpTools.test.ts:235`), missing/unknown/ambiguous/cross-account-**identity** rejection (existing tests, same file and `threadIdentity.test.ts`), and calling-task-inactive/argument-validation error paths were already covered.
- **Gap found**: no test exercised MCP's `delegate_task` triggering cross-account delegation **consent** (the `requestDelegationApproval` hook; `evaluateDelegationDecision` always forces `'ask'` when `fromAgent.accountId !== toAgent.accountId`, regardless of the receiving agent's own `delegationAuthorization`). The existing coverage for this hook was all on the dynamic-tool/manual path (`chatViewProvider.test.ts`'s T042 Account-layer test); MCP's path resolves caller identity differently (`resolveThreadIdentity`) before reaching the same `delegate()` call, so a bug there specifically would not have been caught by the dynamic-tool test.
- **Added**: `tests/unit/providers-mcp/orpheusMcpTools.test.ts` — "delegate_task across accounts requires delegation consent...": two agents on different accounts, a `requestDelegationApproval` hook that records the call and denies; asserts the hook fires with the correct `(fromAgent, toAgent)` pair and the denial surfaces through the MCP result as the existing `"was denied"` error, not a bypass.
- Also checked whether native-authenticated accounts need their own MCP fixture coverage for T074's "native chat/MCP delegation" item: `ensureConnected()` starts the MCP server host identically regardless of `authenticationMethod` (only `codexHome`'s path differs); the existing MCP fixture suite already exercises that exact, auth-method-independent code path. No native-specific MCP test added — it would not exercise any code the existing suite doesn't already cover.

**Still open, genuinely requires the maintainer's own session** (fixtures cannot close these — see "F5 verification needed" below): T069's "live" cancellation/error/cross-account acceptance against a real model-initiated call; T072's real Accounts-card values/refresh/notifications on screen; T074's two distinct simultaneous native identities (the maintainer has only one account) and native chat/MCP delegation under live inference.

### tasks.md reconciled

No checkbox changes for T069/T072/T074 — all three are explicitly scoped as **live** acceptance, which fixture work cannot satisfy by definition, so none of them can honestly move to `[x]` from this pass. Their prose already accurately describes the current state; no edit was needed there either. (T070/T071/T073 and the rest of Phase 6 were already `[x]` and remain correct on inspection.)

### F5 verification needed (precise steps, maintainer-only)

1. **Exhausted-quota chat banner (new behavior to confirm)**: with an account whose Accounts-page card already shows "Limit exhausted" (or by waiting for a real 5-hour/7-day window to hit 0% remaining), open the chat view for an agent on that account. Expect the same banner area that already shows connection/collaboration warnings to now also read "Quota limit exhausted for `<account label>`. Requests may fail or return no response until it resets." It must appear without sending anything, and must not block the composer or the Send button.
2. **T069 live MCP**: with `orpheus.mcpDelegationEnabled` on and the account reconnected (a fresh connect, not just a new chat — see the 2026-12-14 entries above for why), open `View ▸ Output ▸ Orpheus`, then from the model call `delegate_task` to a teammate on a **different** account and confirm an approval prompt naming both accounts appears (cross-account consent, now with an explicit test backing the plumbing); cancel the calling agent mid-delegation and confirm the child aborts; compare the same scenario against the dynamic `delegate_to_agent` tool (same account, no MCP) and confirm identical approval/cancel/result behavior.
3. **T072 live quota**: open the Accounts page for a connected account, click Refresh, and confirm the displayed percentages/reset times match ChatGPT's own usage page; reload the Extension Development Host and confirm the same values survive; let a window pass its reset time and confirm the card marks it stale rather than quietly showing the old value as current.
4. **T074 two native accounts**: sign in to a second, genuinely different ChatGPT account as a second native Codex account; confirm both show connected simultaneously, each retains its own quota/model catalog, and a forced refresh/reauthentication on one never touches the other's stored credentials or connection.

### Verification

`npm run typecheck`, `npm run lint`, `npm run format:check` all pass. `npm run compile` passes. `npm test`: **308 passed, 1 gated live-provider test skipped, 309 total** (two new tests added this pass; no existing test was modified). No live model inference or real network call was made. No commit, stash, reset, or push was made.

## Optional native Codex accounts implemented; live acceptance partly open: 2026-12-15

This approved implementation supersedes the proof-of-concept-only restriction below. **Add Codex account** and the existing sign-in command offer SIWC or native Codex. Existing records without an authentication method remain SIWC and retain their credentials. Both methods reuse the pinned `0.177.4` adapter, model catalog, authorization, delegation and session paths.

Native Codex owns login, token persistence and refresh. Each native account has a separate protected home; conversation working directories are outside credential storage. Reauthentication stages a fresh login, validates the same user and workspace, waits for provider shutdown and atomically replaces the runtime-written credential file. Failed identity checks preserve the previous account. Native credentials are absent from environment variables, webview state and logs. File storage uses private directories and `0600` credential files; credential symlinks/hard links are rejected. Sandboxed profiles deny the native subtree for both authentication methods. As explicitly approved, Full access remains available after a credential-exposure confirmation; unrestricted commands can access credentials.

**Stop provider** retains credentials. **Reconnect** reuses them. Native **Sign out** removes credentials but keeps account/agent records. **Remove** clears authentication and removes the account. The existing `orpheus.disconnectAccount` command now stops the provider rather than removing the account. Extension shutdown never logs out. MCP restart waits for prior host cleanup.

Quota remains account-scoped and informational: both rolling windows, remaining percentages, duration and reset timestamps use actual provider data; unavailable, stale and exhausted observations remain distinct. Reads are coalesced and notifications merge without polling. Pinned source emits `account/rateLimits/updated` from token-count events; native-process fixture tests verify account-local delivery and sparse merging. SIWC still has no verified numeric quota API. Exhaustion does not trigger scheduling, automatic retry, switching or handover; provider errors use existing task/error handling.

**Automated/local verification:** full suite: 306 passed, 1 gated live-provider test skipped. Compile, typecheck, lint, formatting and diff checks passed. Native lifecycle fixtures cover two distinct identities, reauthentication rejection, restart/refresh, logout, legacy SIWC preservation and quota isolation. The pinned macOS sandbox denied a nonsecret sentinel in the native directory under both read-only and workspace-write profiles. Browser fixture checks at 320/560/760/1000px confirmed wrapping and stop/sign-out routing.

**Live provider verification:** the production sign-in/registry code authenticated two independent temporary connections to the same available ChatGPT account. Both ran together and reconnected through a fresh registry. Forced refresh changed A's stored credential file while preserving identity and leaving B's file unchanged. Actual 5-hour/7-day percentages and resets were read after restart; native model discovery and protected-profile thread creation succeeded without inference. Native logout removed both temporary credential files. No SIWC or official-extension credentials were accessed. The maintainer has only one account available and explicitly left distinct-account live acceptance open.

**F5/manual acceptance still open:** recent `window66`/`window67` logs include successful one-bucket quota reads, but these do not prove the full Accounts UI/reload lifecycle. T072/T074 retain actual UI values/refresh, natural expiry or revocation recovery, reauthentication and two distinct native accounts, live quota notifications and native conversation/delegation coverage. T026/T035/T045/T062/T065/T067/T069 retain the existing broader F5 checklists. MCP discovery and successful model-initiated delegation were already observed; full cancellation/error/cross-account acceptance remains open. No automatic handover or quota-aware scheduling was added. No commit, stash, reset or push was made.

## Isolated native Codex quota proof of concept: 2026-12-14

Approved for investigation only; no permanent authentication migration. [OpenAI's app-server guidance](https://learn.chatgpt.com/docs/app-server#auth-endpoints) permits continued authentication use by local/open-source applications, recommends SIWC, and excludes commercial/hosted services. This matches Orpheus's current local, open-source scope; it is not permission for a future commercial service.

**Live result:** explicit browser sign-in through `account/login/start` (`type: "chatgpt"`) succeeded with pinned runtime `0.177.4`. `account/rateLimits/read` returned the following real Plus-account values; remaining percentages are the complement of provider-reported usage.

| Window                 | Used | Remaining | Provider reset (Europe/Berlin) | Unix seconds |
| ---------------------- | ---- | --------- | ------------------------------ | ------------ |
| 300 minutes (5 hours)  | 78%  | 22%       | 2026-12-15 02:57:13 CET        | 1797299833   |
| 10080 minutes (7 days) | 31%  | 69%       | 2026-12-20 02:49:28 CET        | 1797731368   |

The provider reported one `codex` bucket, `ordinaryUsageAllowed: true`, no credits and no individual spend cap. Both windows passed the existing Orpheus parser without changes. These are point-in-time observations, not live values for the existing SIWC account cards.

**Isolation and lifecycle:** a temporary harness used two fresh `CODEX_HOME` directories, file-only credential storage and no credential environment variables. Both initially rejected quota reads. After explicit sign-in in A, two runtime restarts retained the same account and quota access. `account/read` with `refreshToken: true` rotated access/refresh tokens, updated persisted refresh metadata and retained identity; another restart loaded those credentials successfully. The credential file had mode `0600` in a `0700` directory. B remained signed out, had no credential file and continued rejecting quota reads. No existing SIWC or official-extension credentials were accessed. Native logout removed A's temporary credentials after the checks. No inference, paid API requirements, new dependencies or production authentication changes were introduced.

**Limits and recommendation:** natural token expiry, revoked-token recovery, live quota notifications and two simultaneously authenticated distinct identities remain unverified. Automatic proactive refresh is confirmed in pinned source; the live check exercised the supported forced-refresh mechanism. If separately approved, the smallest integration is an opt-in native Codex account type within the existing adapter and Accounts page: retain a separate protected home per native account, let Codex own login/persistence/refresh, and reuse account-shared quota state. Keep SIWC accounts unchanged; do not attach native quota observations to them. Use the native model catalog for native accounts; inference/model compatibility was not tested by this quota-only experiment. OpenAI still recommends SIWC, so this is not a recommendation to migrate all accounts.

**Verification:** 74 relevant quota, registry, adapter and management regressions passed. Documentation formatting and diff checks passed; compilation/typecheck/lint were not repeated because this proof changed no repository code. The temporary harness and redacted results remain outside the repository; temporary credentials were removed, and fresh runtimes in both homes confirmed signed-out state and rejected quota reads. T072 remains open for production quota acceptance. No permanent integration is approved.

## Account quota display implemented; live SIWC quota retrieval blocked: 2026-12-14

**Acceptance evidence checked first:** the latest F5 log (`window54`, `output_logging_20261214T225826/1-Orpheus.log`) records native MCP approval, `delegate_task` reaching our handler and succeeding, and an expired stored token being refreshed and persisted. This supersedes the earlier requirement to prove a first successful MCP dispatch. MCP cancellation, cross-account consent, errors, dynamic-tool comparison and full authentication/reload lifecycle remain open in T026/T035/T045/T069. A successful refresh log does not prove all lifecycle cases.

**Quota findings:** the same real connection repeatedly returns `-32600: codex account authentication required to read rate limits`. Recent authorized turn records contain `limit_id: "codex"` with null primary/secondary windows and credits. Fresh schemas and the pinned `0.177.4` source confirm that the native quota RPC requires Codex-backend authentication; Orpheus's SIWC/custom model provider does not establish that authentication. An isolated native-runtime test reproduces this rejection without credentials or inference. No alternative SIWC usage endpoint was verified, and no ambient account was used. Separately, the previous parser returned `undefined` whenever `primary` was null, discarding secondary, multi-bucket, credit and spend-limit data even if supplied.

**Implementation:** both rolling windows in every reported bucket, remaining percentages, reported reset times, credits and spend limits now survive normalization. Unlimited spend caps do not display the protocol's compatibility `100%`. `account/rateLimits/updated` is supported; sparse notifications merge by bucket while empty notifications cannot manufacture fresh usage. Reads are shared/coalesced per account and skip unrelated reset-credit detail lookups. Agents on the same account use that one state. Rendering performs no quota RPC; connection, Accounts entry and explicit Refresh are the read triggers. There is no periodic polling, additional inference, scheduling, account switching or authentication change.

The existing Accounts page distinguishes unavailable, exhausted and stale observations and shows the last update. A failed read, lost connection or passed provider reset marks retained values stale; a reset never implies recovery. The current SIWC account displays an explicit unavailable/sign-in-method explanation and no invented percentages. Layout and refresh routing were checked in Chrome at 320/560/760/1000px using clearly separated fixture data.

**Verification:** compilation, typecheck, lint and formatting passed. Full regression suite: 301 passed, 1 gated live-provider test skipped (302 total). Tests cover account isolation/sharing, duplicate-read suppression, reconnect races, sparse/null windows, authoritative usage restrictions, unavailable versus exhausted/stale display, explicit refresh and reset timers that never poll. No commit, stash, reset or push was made.

**Still open (T072):** positive numeric quota data and subsequent updates under the maintainer's real authorized account. Protocol/fixture coverage and successful native-login probes from older work do not close this condition for the current SIWC connection. The implementation is ready to display actual data if supplied; this increment does not claim that the current authentication path exposes it.

**F5 follow-up:** the maintainer's Accounts screenshot shows the new unavailable state for both connected accounts. The latest `window59` log repeats the authentication rejection above. This confirms that the display is running but the requested live quota outcome remains incomplete. The [official SIWC integration guide](https://learn.chatgpt.com/cookbook/articles/sign-in-with-chatgpt#6-help-users-manage-their-usage) directs usage controls to ChatGPT Settings → Usage; no numeric SIWC quota API was verified. Adding isolated native Codex sign-in would change the authentication flow and requires the maintainer's decision and a positive live quota test. Current SIWC credentials must not be relabeled as native Codex credentials or supplemented with ambient account credentials.

## Settings navigation, responsive history and delegated-response disclosure: 2026-12-14

- The existing settings menu now includes **Settings**, which opens the Settings tab through `orpheus.manageAgents('settings')`. The existing Management panel is reused, and invoking its command without a section keeps the previous navigation behavior.
- History titles and participant metadata truncate within the available width. Full titles remain in tooltips. Rename/Delete use the shared accessible icon buttons, with fixed-size actions and the existing host-side deletion confirmation.
- Delegated tasks render as collapsed activities under the originating response using `parentTaskId` and `delegatedBy`. Each shows the receiving agent, status and task; expansion reveals the full response, execution activities, errors and existing retry/copy controls. Nested handoffs nest by task ID. A handoff without a parent reference remains a standalone collapsible activity. Directly addressed responses remain normal messages.
- Delegation events refresh presentation for both MCP and dynamic tools while returning the complete result internally. All pending approvals stay outside collapsed delegations. Persistence, authorization, cancellation and orchestration are unchanged; there are no additional AI calls or dependencies.

**Verification:** renderer/host tests cover panel reuse, action routing and deletion confirmation, direct versus delegated replies, nested handoffs, live updates, expansion state, retries and visible approvals. Headless Chrome checks passed at 180/240/320/640/1000px, including title tooltips, non-shrinking actions, keyboard Rename/Delete, and collapsed/expanded delegation details. Compilation, typecheck, lint and formatting passed. Full suite: 287 passed, 1 gated live-provider test skipped (288 total). No live provider session was used. Existing staged changes were preserved; no commit, stash, reset or push was made.

## MCP delegation: confirmed missing elicitation approval handler, fixed: 2026-12-14

This finding supersedes the earlier Guardian-only diagnosis and the claim below that MCP elicitation could only originate in our server.

**Observed rejection:** the latest F5 Output log (`window51`, `output_logging_20261214T223616/1-Orpheus.log`) shows successful `list_teammates`, followed by `[approval] rejecting unrecognized server request method: mcpServer/elicitation/request`. It contains no Guardian denial or received `delegate_task` entry. The same sequence appears in the preceding two runs. Orpheus rejected Codex's approval request before MCP dispatch.

**Independent runtime check:** the installed binary reports `0.177.4`; fresh `app-server generate-ts --experimental` output defines `McpServerElicitationRequestParams` and its `{ action, content, _meta }` response. The actual isolated account config registers the bridge and token without tool auto-approval overrides; Orpheus requests `approvalsReviewer: 'user'` on threads and turns. In the [pinned core implementation](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/core/src/mcp_tool_call.rs), Codex generates an empty-form elicitation marked `_meta.codex_approval_kind: 'mcp_tool_call'` for tool approval. In the [app-server response handler](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/app-server/src/bespoke_event_handling.rs), an ordinary client RPC error becomes `Decline`; core turns that into `user rejected MCP tool call`. Read-only tools can skip this approval, explaining the different outcome for `list_teammates`. Guardian can review MCP calls, but was not the observed rejection here.

**Fix:** recognize only the marked, empty-form tool approval and route it through the existing inline approval/native picker. Show Codex's message and the server, tool and arguments. Reply with the documented elicitation envelope for allow-once, deny or cancel; never return persistence metadata. Unsupported forms and URL/auth elicitations remain declined. Existing workspace trust, caller/account resolution, cancellation, receiving-agent authorization and permission ceilings remain enforced. Tool annotations, reviewer policy and configuration are unchanged; no Guardian override is involved.

**Validation:** regression tests cover response envelopes and string request IDs, unsupported elicitations, visible arguments, workspace/caller checks and disconnect denial. Focused tests: 60 passed. Full suite: 282 passed, 1 gated live-provider test skipped (283 total). Compilation, typecheck, lint and formatting passed. Existing staged changes were preserved; no commit, stash, reset or push was made.

**Remaining live verification:** restart the Extension Development Host and retry `delegate_task`. Expect an MCP approval card first, followed by server dispatch and any separate receiving-agent approval. The existing dynamic-tool mechanism remains the default while this opt-in path awaits that F5 confirmation. No live model inference or stored credentials were used for this investigation.

## Investigated: "I need to authenticate again after restarting the Extension Development Host" — persistence mechanism confirmed correct by new tests; diagnostics added; most likely explanation identified, not yet empirically confirmed: 2026-12-14

### What was traced

The complete lifecycle, reading every call site directly (not guessed): token persistence (`CodexCredentialStore` → `context.secrets`/VS Code SecretStorage, one record per account, JSON-serialized), account-record persistence (`AccountStore` → `FileStorage`, on-disk JSON, a separate store with no code-level coupling to the token store), activation (`extension.ts`'s `activate()` does **not** proactively reconnect anything — every connection is lazy via `ensureConnected`, which is correct by design, not a bug), `ensureConnected`'s three pre-connect failure branches (missing token / legacy `subject`+`scopes` validation / a thrown `refreshTokens`), `refreshTokens()` itself (a pure network call with no storage access), deactivation (`dispose()` only calls `orchestration.cancelAll()`/`codexAdapters.disposeAll()`/`chatViewProvider.rejectAllApprovals()`/`output.dispose()` — no credential or account access at all), and every `credentials.delete`/`credentials.save` call site in the whole tree (exactly two deletes: the explicit disconnect flow, and `performSignIn`'s own rollback for a brand-new account that failed to finish signing in — neither is reachable from ordinary shutdown or from `ensureConnected`'s failure paths).

**Confirmed, not assumed**: nothing in the reviewed lifecycle deletes a stored credential or account record during ordinary provider shutdown, extension deactivation, or any `ensureConnected` failure branch. New regression tests (below) prove the happy path — a valid token, and an expired-but-refreshable token — both reconnect successfully using only what was already in storage, simulating a real restart (fresh `CodexCredentialStore`/`CodexAdapterRegistry` instances, same underlying secret store), with no interactive sign-in required.

### The one code path that does require reauthentication — confirmed intentional, not a bug, but previously undiagnosable

`ensureConnected` throws "Sign in with ChatGPT again to validate account identity and plan permission" whenever a stored token is missing `subject` or the `chatgpt.tokens.use.direct` scope — the "legacy token" check, there specifically to reject tokens saved before per-account identity validation existed. This is almost certainly what "I need to authenticate again" refers to if the currently-stored credential for this account predates that validation (plausible, given how long this project's own account has been in continuous use across many prior development sessions) — in which case re-signing in **once** should permanently resolve it going forward, since a fresh sign-in always populates both fields. This is deliberate, correct, security-motivated behavior (there is no way to safely backfill an identity claim without a fresh ID token), not a defect — but until now there was **no diagnostic anywhere** distinguishing this from any other reauthentication trigger, so it could not be confirmed either way.

### Fix: full diagnostic coverage for the credential lifecycle (there was none before)

`CodexAdapterRegistry` already gained a `log` callback in an earlier fix this session (for MCP diagnostics) — reused here, not re-wired. `ensureConnected` now logs, with account id and specific reasons but never a token or secret: no stored credential at all; the legacy-token check firing, naming which exact field was missing (`subject` vs the scope) so it's distinguishable from every other cause; an access-token refresh being attempted; a refresh failing, with the actual underlying error message; and a refresh succeeding and being persisted. `View ▸ Output ▸ Orpheus` is now the one place to see, on the next restart, definitively which of these actually happened — rather than inferring it from a UI error message alone.

### Not changed, and why

The lazy-connection design (nothing reconnects proactively at `activate()`) was not changed — it already satisfies "establish provider connections lazily using existing stored credentials," and making it eager would be a real architecture change this task's scope excludes. The legacy-token validation itself was not weakened or removed — doing so would mean trusting an identity claim we can no longer verify, which is exactly the security property T042's account-layer checks depend on.

### Tests added

`tests/unit/providers-codex/codexAdapterRegistry.test.ts`, four new cases, all built around a `simulateRestart()` helper that constructs fresh `CodexCredentialStore`/`CodexAdapterRegistry` instances against the same underlying `SecretStore` (mirroring a real restart, where `context.secrets` persists but every in-memory registry field does not): (1) a valid, fully-migrated token reconnects with no sign-in required; (2) an expired token refreshes and persists using only the stored refresh token — no interactive sign-in — and the renewed record is verified to still carry the original `subject` (proving the merge-preserve behavior, not a re-fetch, is what keeps it); (3) a legacy token (missing `subject`) is never silently reused: reauthentication is requested with the specific, logged reason, and the stored credential is confirmed **not** deleted just for being legacy; (4) `disposeAll()` is confirmed to never delete a stored credential.

### Verification

`npm run typecheck`, `npm run lint`, `npm run format:check` all pass. `npm test`: **272 passed, 1 gated live-provider test skipped, 273 total**. `npm run compile` passes. No live model inference or real network call was exercised (the refresh-path test fakes `globalThis.fetch` for its own duration only, restored immediately after). No commit, stash, reset, or push was made.

**Next step, requires the maintainer**: re-sign-in once on the affected account, then restart the Extension Development Host again. If the symptom does not recur, the legacy-token explanation above is confirmed and this is closed. If it does recur, `View ▸ Output ▸ Orpheus` will now show exactly which `[auth]` branch fired — a different, more specific bug than the one addressed here, and the next concrete lead rather than another round of static-analysis speculation.

## `delegate_task` MCP rejection: investigated, one likely contributing cause fixed, full diagnostics added, root cause not yet conclusively confirmed: 2026-12-14

### What F5 testing confirmed working (the previous fix)

With the annotations/diagnostics fix in place, `list_teammates` now works end-to-end for a real **model-initiated** call: Settings reports Active: MCP, the model calls `list_teammates`, and it returns the actual registered agents. This is the first real, live confirmation that the MCP plumbing (bridge, socket, token handshake, tool discovery, and Guardian's handling of a read-only-annotated tool) works for a genuine model-triggered call, not just the manually-triggered RPC this investigation had relied on until now.

### The remaining problem: `delegate_task` is rejected before the receiving agent ever runs

Traced the full intended path (IPC auth → caller identity resolution → active-task check → T042 → receiving-agent approval → permission ceiling → `Orchestration.delegate` → result propagation) against the current code and confirmed it is all still intact and unchanged — the question was whether `delegate_task` even reaches it. Added logging directly in `mcpServerHost.ts`'s `tools/call` handler (`"received tools/call ... for account ..."` / `"... succeeded"` / `"... failed: <reason>"`, sanitized — tool name and account id only, never arguments or secrets) so the next test can show definitively whether our own handler is invoked at all, versus Codex rejecting the call before ever dispatching it to our server.

**Empirically ruled out** (confirmed against the pinned `0.177.4` binary's generated protocol schema and own embedded strings, not guessed): `mcpServer/elicitation/request` is a server-**initiated** request (our MCP server would have to call MCP's `elicitation/create` to trigger one) — Orpheus's own tool handlers never do this, so it cannot be the cause. The generated schema also confirms MCP tool calls are reviewed by Codex's **Guardian auto-review** system, which has its own dedicated `McpToolCallGuardianApprovalReviewAction` action type (distinct from `item/permissions/requestApproval`, which only covers exec/file/sandbox-permission escalation) and makes its allow/deny decision **autonomously** — it never sends the app-server client (us) a request to approve or deny; it only emits `item/autoApprovalReview/started`/`completed` **notifications** reporting the outcome (status/risk level/rationale), which this session's prior fix already listens for and logs.

### One concrete, justified correction made (not a guess, not a workaround)

`delegate_task`'s MCP annotations previously asserted `destructiveHint: true` and `openWorldHint: true` unconditionally. On review, this was an overclaim this code cannot actually guarantee for every call: whether a given delegation actually writes files or reaches outside the workspace depends entirely on the **receiving agent's own configured permission mode** (enforced by `Orchestration.delegate`'s T042 Task/Provider layers, not by anything the MCP tool definition itself controls) — a receiving agent configured read-only makes an unconditional `destructiveHint: true` claim inaccurate for that specific call. Removed both hints, keeping only the one that is unconditionally true: `readOnlyHint: false` (satisfying "never mark `delegate_task` as read-only," the one explicit, always-correct requirement). This is a correction toward accuracy, not a loosening of any check — it may also happen to change how Guardian's risk model treats the call, but that was not the primary justification; the primary justification is that the removed hints were not reliably true.

### Not implemented, and why (unchanged from the previous entry)

`thread/approveGuardianDeniedAction` — the one documented client-to-server RPC that can override a Guardian denial — remains unimplemented. Re-confirmed this pass: its sole parameter, `event`, has **no schema definition anywhere in the generated protocol bundle** (`GuardianAssessmentEvent` appears only as a description string, never as a resolvable type), and nothing in the documented notifications (`item/autoApprovalReview/*`, `item/mcpToolCall/progress`) carries a field that looks like it. Constructing this call would mean inventing a wire payload, not confirming one. No tool was marked read-only or auto-approved to route around this, and no T042/native-permission/cross-account-consent check was touched.

### Verified against the real pinned binary

The corrected annotations round-trip exactly as declared through a real `mcpServerStatus/list` call against the production registry/host code and the pinned `0.177.4` binary: `delegate_task` now reports only `{"readOnlyHint": false}`, `list_teammates` unchanged. (As before, this stops at protocol-level verification — no model turn was run, so whether this specific change affects Guardian's live decision for a model-initiated call is not yet confirmed.)

### Tests added

`tests/unit/providers-mcp/orpheusMcpTools.test.ts`: asserts `list_teammates`'s and `delegate_task`'s exact annotation sets (including that `delegate_task` has no `destructiveHint`/`openWorldHint` keys at all, not just that they're absent-but-present-as-false). `tests/unit/providers-mcp/mcpServerHost.test.ts`: asserts a tool call that reaches the handler is logged on both success and failure, with the specific failure reason (not just "failed") in the log line.

### Verification

`npm run typecheck`, `npm run lint`, `npm run format:check` all pass. `npm test`: **268 passed, 1 gated live-provider test skipped, 269 total**. `npm run compile` passes. No live model inference was run. No commit, stash, reset, or push was made.

**Next step, requires the maintainer's own live session**: re-run the `delegate_task` test with `View ▸ Output ▸ Orpheus` open. The new logging will show one of: (a) `[guardian] auto-review completed for MCP tool call: ... tool=delegate_task status=denied ...` with no `"received tools/call"` line at all — confirming Guardian blocks it before dispatch, in which case the annotation correction may or may not have changed the outcome, and if it still denies, there is currently no further fix available within the documented protocol (the override RPC's payload is unverifiable, per above); or (b) a `"received tools/call \"delegate_task\""` line followed by a specific failure reason from our own code (e.g. an actual T042/approval-related message) — in which case that message is the real, fixable bug, distinct from Guardian.

## Fixed: `list_teammates` failed with "user rejected MCP tool call" even though no approval dialog was shown: 2026-12-14

### Root cause (confirmed against the real pinned binary's own strings and generated protocol schema, not guessed)

An MCP tool call reaching our server via `config.toml`'s `[mcp_servers.orpheus]` registration is **not** gated by any of the approval request methods our `handleApproval` already handles (`item/commandExecution/requestApproval`, `item/fileChange/requestApproval`, `item/permissions/requestApproval`). It goes through Codex's **Guardian auto-review** system instead — confirmed by the pinned `0.177.4` binary's own generated protocol schema, which defines a dedicated `McpToolCallGuardianApprovalReviewAction` variant (alongside `command`/`execve`/`applyPatch`/`networkAccess`/`requestPermissions`), and by the literal string `"user rejected MCP tool call"` found verbatim inside the binary itself. Guardian reviews the action **autonomously** — it never sends us a request to approve or deny; it only emits fire-and-forget notifications (`item/autoApprovalReview/started`/`completed`, carrying a `status` of `inProgress`/`approved`/`denied`/`timedOut`/`aborted` and a `riskLevel`). With no explicit signal that our MCP server's tools are safe, Guardian's own risk model denied the call by default — exactly matching "I did not intentionally reject the tool call if no approval dialog was presented," since there genuinely was no dialog to show: the denial happened entirely inside Codex, before anything reached our approval code at all.

Separately, confirmed two real gaps while investigating: our `handleApproval`'s fallback for any request method outside its allowlist (`client.rejectRequest(request.id)`) logged nothing at all, and nothing in `codexAdapter.ts` listened for Guardian's notifications — so even the one signal Codex does send us (the denial notification itself, carrying the risk level and rationale) was being silently dropped, leaving no way to diagnose this from the Output channel.

### Fix

- **MCP tool annotations** (`orpheusMcpTools.ts`, `ORPHEUS_MCP_TOOLS`): added the standard MCP `ToolAnnotations` (`readOnlyHint`/`destructiveHint`/`idempotentHint`/`openWorldHint`), matching each tool's actual implementation, not invented. `list_teammates` only ever reads `AgentStore.list()` — genuinely read-only, non-destructive, idempotent, and never reaches outside Orpheus's own local config, so it's annotated `{readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false}`. `delegate_task` starts a real delegated turn that can run commands or write files — explicitly annotated `{readOnlyHint: false, destructiveHint: true, openWorldHint: true}`, and must never be marked read-only. These are exactly the signal Guardian's risk model consumes for `McpToolCallGuardianApprovalReviewAction`.
- **Diagnostics** (`codexAdapter.ts`): `handleApproval`'s fallback now logs the exact rejected method name before rejecting (sanitized: method name only, never params, which can carry command/file content). Added listeners for `item/autoApprovalReview/started`/`completed`, logging — only for an MCP-tool-call action, sanitized to server/tool name, status, risk level, decision source, and rationale text, never arguments or secrets — so a future denial (of either tool) is visible in `View ▸ Output ▸ Orpheus` instead of being silent. The outer `serverRequest` handler's catch (previously silent on an unexpected `handleApproval` exception) now also logs the method and error before rejecting.
- **T042/native permissions/cross-account consent are completely untouched**: no change to `Orchestration`, `permissions.ts`, `agentPermissions.ts`, or the existing `item/permissions/requestApproval`/`item/commandExecution/requestApproval`/`item/fileChange/requestApproval` handling — this fix is additive (annotations + diagnostics) around an entirely separate, Codex-internal review path that never touched our authorization code in the first place.

### Explicitly not done, and why

**`thread/approveGuardianDeniedAction`** — a real client-to-server RPC that exists (confirmed in the generated schema) specifically to retroactively override a Guardian denial — was **not** implemented. Its one documented parameter, `event`, is described only as `"Serialized codex_protocol::protocol::GuardianAssessmentEvent"` with no further schema, and the whole Guardian auto-review payload shape is marked `[UNSTABLE]` throughout the generated types ("expected to change soon"). Implementing a call against an unverified, admittedly-unstable wire shape would mean inventing a request body rather than confirming one — not acceptable per the "no invented facts" principle. If the annotations fix above turns out to be insufficient (Guardian still denies `list_teammates` despite the read-only hints, or `delegate_task` needs a real review flow), the new diagnostics will show exactly that (`status=denied`, `riskLevel`, `rationale`) on the next live test, and implementing the override call would be a deliberate, separately-approved follow-up once its real shape can be confirmed (e.g. by having the maintainer's own session trigger a denial and inspecting the actual notification payload Codex sends, rather than relying on the schema's placeholder description). No tool was marked as auto-approved as a workaround, and no approval/authorization logic was weakened to route around the denial.

### Verified against the real pinned binary, not only mocked adapters

Drove the real production `CodexAdapterRegistry`/`mcpServerHost.ts`/`mcpBridge.ts` against the pinned `0.177.4` binary (manual `mcpServer/tool/call`, no inference) and confirmed `mcpServerStatus/list` now reports the exact annotations declared above for both tools, round-tripped correctly through the real app-server — the annotations are not just present in our own source, they reach Codex exactly as intended.

### Tests added

`tests/integration/providers-codex/codexAdapter.test.ts` (+ a new `guardian-mcp-denied` scenario in `tests/fixtures/codex/fakeAppServer.ts` emitting the real `item/autoApprovalReview/started`/`completed` notification shapes with an `mcpToolCall` action): one test confirming an unrecognized server request method is logged with its exact method name before being rejected; one test confirming Guardian's start/completion notifications for an MCP tool call are logged with status/risk level/decision source, sanitized.

### Verification

`npm run typecheck`, `npm run lint`, `npm run format:check` all pass. `npm test`: **265 passed, 1 gated live-provider test skipped, 266 total**. `npm run compile` passes. No live model inference was run (the binary-driving verification above stopped at a manually-triggered `mcpServer/tool/call`, never a real model turn). No commit, stash, reset, or push was made.

**Still applies, unchanged**: T068's live-acceptance checklist item stays unchecked. This fix directly targets the exact denial the F5 session hit; a maintainer re-test is the next step, and if Guardian still denies `list_teammates` despite the annotations, the new diagnostics will show the real reason instead of nothing.

## Fixed: MCP startup failed with "listen EINVAL: invalid argument" on a real account (Unix socket path too long); two Settings UI layout/wording issues fixed: 2026-12-14

### Root cause (confirmed by F5 testing)

`mcpServerHost.ts` placed the Unix domain socket at `join(codexHome, 'mcp.sock')`, and `codexHome` is `join(runtimeRoot, accountId)` where `runtimeRoot` is itself deep inside VS Code's `globalStorageUri` (e.g. `.../Library/Application Support/Code - Insiders/User/globalStorage/<publisher>.<extension>/codex/<account-id>`). `sockaddr_un.sun_path` is 104 bytes on macOS/BSD (108 on Linux), the last byte reserved for the null terminator — 103 usable bytes. A real account id appended to a real globalStorage path routinely exceeds that on its own, before `mcp.sock` is even added, producing `listen EINVAL: invalid argument` from `net.Server.listen()`. The previous implementation never bounded the resulting path's length at all.

### Fix

`mcpServerHost.ts`'s `createMcpServerHost`'s `start()` no longer derives the socket path from `codexHome` at all. On POSIX, it now creates a short-lived, securely-named (`mkdtemp`), private (`chmod 0700`) directory under `os.tmpdir()` and places a short, fixed filename (`m.sock`) inside it — `os.tmpdir()`-based paths are routinely well under 60 bytes total, leaving generous headroom. A new exported `assertUnixSocketPathFits()` validates the resulting path's actual byte length (`Buffer.byteLength(path, 'utf8') <= 103`) before `listen()` is ever called, throwing a clear, actionable error naming the byte count and the limit if it somehow still doesn't fit — defense in depth, not a replacement for the short-path design. `codexHome` itself, `config.toml`, account credentials, and all persistent data are completely untouched by this change — only the throwaway socket moved.

Account and connection-generation isolation no longer come from encoding the account id into the (length-constrained) path at all: `mkdtemp` already gives every `start()` call (every connection generation, including a restart/token-rotation) its own fresh, uniquely-named directory, which is stronger isolation than a predictable per-account filename would have been. The existing authentication token handshake (a secret token sent as the first line over the socket, validated before any MCP protocol byte is processed) is completely unchanged — only the path the socket lives at moved.

Cleanup: `stop()` now removes the temp directory (not just closing the listener), covering the socket file and the directory in one step, on disconnect and shutdown. `start()`'s own leading `stop()` call (already existing, for token rotation) now also cleans up the _previous_ generation's temp directory, not just its listener. A `start()` failure after the directory was created (e.g. `bindListener` throwing) removes that directory before rethrowing, rather than leaking it.

Windows named pipes are unaffected — they live in their own kernel namespace, not the filesystem, so this byte-length problem never applied to them; `resolveWindowsPipePath()` (renamed from the old combined `resolveIpcPath`, now POSIX-only internally) is unchanged in behavior, with a random suffix added so a restart doesn't need to reuse the exact same pipe name either.

### Verified against the real pinned binary, not only mocked adapters

Drove the actual production `CodexAdapterRegistry` + `mcpServerHost.ts` + `mcpBridge.ts` against the real pinned `0.177.4` binary with a deliberately long, realistic `runtimeRoot` (mirroring a real macOS globalStorage path, with a UUID-shaped account id appended — a `codexHome`-derived socket path would have been 207 bytes, nearly double the 103-byte limit). `ensureConnected()` succeeded, `mcpReadyFor` became `true` with no failure reason, and `mcpServerStatus/list` over that same real connection reported our server `runtimeStatus: "connected"` with both `list_teammates` and `delegate_task` present — confirming the fix actually resolves the exact failure mode the F5 session hit, against the real binary, not just in a unit test with a short temp path that would never have reproduced the bug.

### Settings UI fixes (visible in the same F5 session)

1. **Account status/failure-reason/reconnect-instruction text was being squeezed into `.card`'s horizontal row layout** instead of stacking vertically. `media/management.js`'s `renderSettingsTab()` was appending the status notes as siblings of `.meta` directly inside `.card` (a `display: flex` row meant for a title/subtitle block beside action buttons); now they're appended _inside_ `.meta` (which is already `flex-direction: column`), so they stack vertically below the title/subtitle using the exact same existing CSS — no new class, no new styling.
2. **The reconnect instruction wrongly suggested "disconnect and sign in again" as a way to merely restart a provider connection.** The Accounts tab's "Disconnect" button (`disconnectAccountFlow`) hard-deletes the account record and its stored credentials entirely, requiring a full OAuth sign-in again — it is not a lightweight reconnect, and must never be presented as one. The instruction now says only "restart the Extension Development Host," the one accurate way to force a fresh connection attempt with the current `CodexAdapterRegistry` design (there is currently no UI action that drops only the live connection while keeping the account's stored credentials — adding one would be a separate, explicitly-scoped change, not bundled into this fix).

### Tests added

`tests/unit/providers-mcp/mcpServerHost.test.ts`: a regression test using a realistically deep VS Code-globalStorage-shaped `codexHome` (confirmed, in the test itself, to be long enough that the old scheme would have exceeded 103 bytes) asserting `start()` still succeeds and the resolved socket path is never placed under that long `codexHome`; a direct unit test of the new `assertUnixSocketPathFits` at and past the boundary; a test that `stop()` removes the temp directory from disk, not just the listener; a test that a restart (token rotation) removes the _previous_ generation's temp directory specifically, not just the current one.

### Verification

`npm run typecheck`, `npm run lint`, `npm run format:check` all pass. `npm test`: **263 passed, 1 gated live-provider test skipped, 264 total**. `npm run compile` and `npm run package` (darwin-arm64 VSIX) both pass. The real-binary verification pass above never reached `turn/start`, so no model inference was run. No commit, stash, reset, or push was made.

**Still applies from the previous entry, unchanged**: T068's live-acceptance checklist item stays unchecked — this fix resolves the one concrete startup error the F5 session surfaced, but a real model-initiated MCP tool call still needs the maintainer's own live session to confirm.

## MCP live-acceptance investigation: two real bugs fixed, plumbing proven correct against the real binary, root cause of the reported failure still not conclusively identified: 2026-12-14

### The report

With both `orpheus.delegationEnabled` and `orpheus.mcpDelegationEnabled` on, the Settings tab showed "Configured: MCP (local server) · Active: Not yet connected" for an account the chat sidebar simultaneously showed as "Connected" (and was successfully processing prompts through). Asking the agent to call the MCP `list_teammates` tool got "tool not exposed in this session."

### Confirmed and fixed: two real bugs, found by reading the actual code (not guessed)

1. **The Settings tab's "Active" status can go stale indefinitely.** `ManagementPanelProvider.buildState()`'s `accountMechanisms` computation can only ever report `activeMechanism: 'notConnected'` while `connected` (`codexAdapters.isConnected(accountId)`) is `false` _at the moment `buildState()` last ran_. Grepping every `managementProvider.refresh()` call site confirmed none of them fire as a result of a direct chat turn's own `ensureConnected()` — `Orchestration`'s `prepare` hook in `extension.ts` only ever refreshed `chatViewProvider`, never `managementProvider`. So an already-open Settings tab, opened before chat connected, would show a stale "Not yet connected" forever, with nothing telling it to refresh once chat did connect. **Fixed**: `prepare`'s post-connect refresh now also calls `managementProvider.refresh()` (`extension.ts`; `managementProvider` is now forward-declared alongside `chatViewProvider`/`orchestration` for the same reason). This does not, by itself, explain "tool not exposed" — it only explains why the Settings tab's own display couldn't be trusted as evidence either way.
2. **MCP startup had zero diagnostics anywhere.** `CodexAdapterRegistry` had no injected `log` callback at all (every other class with real failure modes in this codebase already has one). A swallowed MCP startup failure, or MCP being silently skipped because the setting read `false` for that particular connection attempt, was completely invisible outside the (per bug #1, possibly stale) Settings tab. **Fixed**: added an optional `log?: (message: string) => void` constructor param (7th, same style as everywhere else), wired to the same `output.appendLine` sink, logging — with account id and error messages, never the token — when MCP startup is attempted, skipped (setting off for that connection), succeeds (ipc path), or fails (the actual error). `View ▸ Output ▸ Orpheus` is now the one place to see why MCP did or didn't start for an account, independent of any panel being open or fresh.

### Empirical verification against the real pinned binary (not mocked) — the plumbing itself is proven correct

Per the explicit instruction to verify against the real pinned App Server runtime rather than only mocked adapters, the **actual production** `CodexAdapterRegistry` + `mcpServerHost.ts` + `mcpBridge.ts` + the pinned `0.177.4` binary were driven end-to-end (isolated `runtimeRoot`, a throwaway/dummy credential — no model inference was ever reached; the driver stopped at `initialize`/`thread/start`/`mcpServerStatus/list`):

- The written `config.toml` was byte-correct (`[mcp_servers.orpheus]`, `command = <process.execPath>`, `args = [<dist/mcpBridge.js>, <ipc path>]`, `[mcp_servers.orpheus.env]` with `ELECTRON_RUN_AS_NODE = "1"` and the rotated token) and the account connected successfully (`mcpReadyFor` → `true`, no failure reason).
- `mcpServerStatus/list` over that same real connection reported our server (`name: "orpheus"`) with `runtimeStatus: "connected"` and **both** `list_teammates` and `delegate_task` present in its `tools` map, with their exact input schemas.
- This confirms: the bridge launches successfully via `process.execPath`/`ELECTRON_RUN_AS_NODE`, the IPC token handshake succeeds, initialization succeeds, and tool discovery succeeds — against the real binary, through the real shipped code, not a hand-rolled test double.
- Checked `codex features list` for any flag gating ordinary `mcp_servers.*` tool exposure (the one genuinely open question): found `enable_mcp_apps` and `mcp_2026_07_28` as distinct, unrelated, "under development" flags — `enable_mcp_apps` clusters with Codex's own installable-"Apps" marketplace concept (`apps`, `auto_provision`, `remote_plugin_id`), and `mcp_2026_07_28` matches the MCP protocol's own dated spec-version identifiers (`2024-11-05`/`2025-03-26`/.../`2026-07-28`, confirmed in the generated protocol schema), not a gate on `mcp_servers.*` tool exposure — and our server already showed as connected with tools listed _without_ either flag enabled. No evidence was found that ordinary `mcp_servers.*` registration needs any additional opt-in beyond what this implementation already writes.

**What this empirical pass could not verify** (would require live model inference, not run without separate approval): whether Codex's agent loop actually _offers_ a configured MCP server's tools to the model during a real turn's tool-choice step, as opposed to merely listing them via the passive `mcpServerStatus/list` inventory query. These are architecturally expected to be the same path (this is MCP's whole purpose, and is how every other MCP-integrated agent CLI behaves), but "expected" is not "confirmed" — this is the one thing that still needs the maintainer's own live turn.

**Also not reproducible from this investigation**: the bridge was launched via `process.execPath`/`ELECTRON_RUN_AS_NODE=1` under a plain Node process here (this driver script runs under Node, not Electron) — the mechanism is the standard, well-established way VS Code extensions spawn a plain-Node child from Electron's bundled runtime, but this pass did not (and could not, without the maintainer's actual Extension Development Host) confirm it behaves identically when `process.execPath` is actually Electron's binary.

### Most likely explanation for the original report, not yet confirmed

Given the plumbing is proven correct and the two bugs above directly explain the _symptoms_ (stale UI, invisible failures), the most likely remaining explanation is unrelated to a code defect: **the account's current connection generation simply never attempted MCP** — either because it was already connected (and cached) from before `orpheus.mcpDelegationEnabled` was turned on (per the documented design, a setting change only takes effect on that account's _next_ `ensureConnected`, never mid-session — disconnecting and reconnecting, or restarting the Extension Development Host, is required), or because of an environment difference this investigation couldn't reproduce (the Electron-vs-plain-Node bridge launch, above). With both bugs fixed, a maintainer re-test now has two new signals to distinguish these: the Output channel will show `[mcp] skipped for account ... is off` if MCP was never attempted for the current connection, or `[mcp] startup failed for account ...: <reason>` if it was attempted and failed — and the Settings tab's "Active" status will no longer go stale after a direct chat turn connects.

### Not done, as instructed

Dynamic tools were not touched. No security/identity check from the previous increment was weakened. No new settings, dependencies, or architecture. **T068's live-acceptance checklist item is still unchecked** — this investigation fixed two real bugs and proved the plumbing works against the real binary, but did not itself confirm a real model-initiated MCP tool call, which still requires the maintainer's own live session (now with working diagnostics to show what's actually happening if it fails again).

### Tests added

`tests/unit/providers-codex/codexAdapterRegistry.test.ts`: MCP startup attempt/success/failure/skip are each logged, and the token is never present in any logged message, under any outcome; MCP startup being skipped because the setting is off is logged (not silently absent). No new test was added for the `extension.ts` cross-panel-refresh wiring itself — `extension.ts` is, per existing project convention, not covered by a direct unit test (its composition-root closures aren't reachable without a real provider connection); the existing `tests/unit/extension/activation.test.ts` confirms the module still activates cleanly with the new forward-declared `managementProvider` binding. The cross-panel refresh itself is a two-line composition-root wiring change, consistent in kind with the existing untested `prepare`/`finish` hook wiring around it.

### Verification

`npm run typecheck`, `npm run lint`, `npm run format:check` all pass. `npm test`: **259 passed, 1 gated live-provider test skipped, 260 total**. `npm run compile` passes. The empirical binary-driving pass above used the real pinned binary but never reached `turn/start`, so no model inference was run. No commit, stash, reset, or push was made.

**Added to the consolidated F5 checklist below**: after this fix, re-run the live-acceptance check with the Output channel open; if MCP still isn't exposed to the model, check the Output channel first for `[mcp] skipped`/`[mcp] startup failed` before assuming a deeper bug — and specifically try disconnecting and reconnecting the account (not just starting a new chat) after confirming the setting is on, since a setting change needs a true reconnect to take effect.

## Settings tab added to Orpheus Management; MCP safe-fallback bug found and fixed: 2026-12-14

### What was added

A fourth Management-panel tab (Agents/Accounts/Delegation/**Settings**) exposing the two `orpheus.*` settings that already do something real: `orpheus.delegationEnabled` and `orpheus.mcpDelegationEnabled`. Both read/write the real VS Code configuration directly (`vscode.workspace.getConfiguration('orpheus')`, written via `ConfigurationTarget.Global` — the only valid target for their declared `"scope": "application"`) — no separate settings store, no new dependency, no new CSS class (reuses the exact `label:has(input[type=checkbox])`/`.card`/`.info-line`/`.empty-state` patterns the Agents/Accounts/Delegation tabs already established). Each checkbox applies immediately on change (no Save/Cancel), consistent with a two-boolean settings page.

Beyond the two toggles, the tab reports, per connected account, the **configured** mechanism (from the live setting) separately from the **actually active** one (`CodexAdapterRegistry.isConnected`/`mcpReadyFor`) — these can legitimately disagree, since a setting change only takes effect on that account's next reconnect, never mid-session. When they disagree, the tab says so explicitly ("reconnect this account ... to apply it") rather than letting the checkbox state imply something that isn't true yet. When MCP failed to start for an account, the tab shows the actual failure reason and says plainly that dynamic tools are being used instead.

### A real bug found and fixed while building the status display

Building "actionable failure reasons" required actually reading one back from `CodexAdapterRegistry`, which turned up that there wasn't one — and, following that thread, that **the previously-claimed MCP safe-fallback didn't actually work**. `ensureConnected` awaited `startMcpServerHost(...)` with no `try/catch` at the call site; since that method rethrows on failure, an MCP-side failure (a socket bind error, a config-write failure) aborted the _entire_ connect — `adapter.connect()` never ran, so the account couldn't even do ordinary chat or dynamic-tools delegation. This directly contradicted the doc comment already sitting on that method ("ordinary chat and dynamic tools are never put at risk by an MCP-side failure"), which was true in intent but not in the code. Fixed by wrapping that one call in its own `try/catch`; a new `tests/unit/providers-codex/codexAdapterRegistry.test.ts` case asserts `ensureConnected()` still resolves and the adapter still connects when the MCP host factory's `start()` rejects — this is a regression test for the bug, not just a test of the new feature. Also added: `CodexAdapterRegistry.mcpFailureReasonFor(accountId)`, a stored last-failure message (cleared on a later success or on `disconnect()`), since none existed before.

### Files changed

`src/providers/codex/codexAdapterRegistry.ts` (the fix above + `mcpFailureReason` map + getter), `src/ui/management/managementProtocol.ts` (`ManagementSection` gains `'settings'`; new `OrpheusSettingsValues`/`AccountMechanismStatus` types; `ManagementWebviewMessage` gains `updateSetting`), `src/ui/management/managementPanelProvider.ts` (two new deps, `readOrpheusSettings`/`updateOrpheusSetting`; `buildState()` computes `settingsValues`/`accountMechanisms` from the account/adapter-registry deps it already had — no new dependency needed for that part; `handleMessage` gains the `updateSetting` case), `src/extension.ts` (wires the two new deps — the first place in the codebase that _writes_ a VS Code setting, reads already existed everywhere else), `src/ui/management/managementWebviewHtml.ts` (Settings tab markup), `media/management.js` (`showSection`, `renderSettingsTab`, checkbox listeners).

### Tests added

`tests/unit/providers-codex/codexAdapterRegistry.test.ts`: the safe-fallback regression test above, plus a test that the failure reason clears on a later success and on disconnect. `tests/unit/ui/managementPanelProvider.test.ts`: extended the existing fake `codexAdapters` fixture (7 construction sites) with `mcpReadyFor`/`mcpFailureReasonFor` stubs so the pre-existing tests keep passing; added tests for `accountMechanisms`/`settingsValues` computation (MCP active and matching, MCP failed and falling back with a reconnect flag and the reason text, never-connected with no false reconnect nag) and for the `updateSetting` message case (success path triggers the same mutate-then-refresh shape every other mutation already uses; a failed write surfaces the error instead of silently refreshing as if it had succeeded).

### Explicitly not done

No "reconnect" button/command — reconnection already happens automatically on next use; the tab only reports the mismatch honestly, it doesn't trigger one. No settings beyond the two named ones (the four timeout settings stay Settings-UI-only; they're unrelated to collaboration mechanism). `orpheus.mcpDelegationEnabled`'s default stays `false`.

### Verification

`npm run typecheck`, `npm run lint`, `npm run format:check` all pass. `npm test`: **257 passed, 1 gated live-provider test skipped, 258 total**. `npm run compile` passes. No live model inference was run; no commit or push was made.

**Added to the consolidated F5 checklist below**: open the Settings tab, toggle each checkbox, confirm VS Code's native Settings UI (`Cmd+,` → search `orpheus`) reflects the same value; with an account connected, flip `mcpDelegationEnabled` and confirm the tab shows "reconnect required" rather than silently claiming the new mechanism is already active.

## Architectural amendment implemented: Orpheus-managed local MCP server for agent discovery + task delegation (T068): 2026-12-14

### Why

Agent-initiated delegation's `delegate_to_agent` dynamic tool rides on Codex's experimental `item/tool/call`/`ThreadStartParams.dynamicTools` mechanism — Codex's own documentation states it "has experimental status and may change without deprecation notice." An approved feasibility report, followed by an approved empirical spike against the pinned `0.177.4` binary (isolated `CODEX_HOME`, no model inference, no production code changes), confirmed MCP is a viable provider-independent replacement for exactly two capabilities — agent discovery and task delegation — and resolved the spike's one real open question: Codex's outbound `tools/call` request carries `params._meta.threadId`, server-asserted, the same trust basis `DynamicToolCallParams.threadId` already provides today. The spike also surfaced two new facts that shaped the design: Codex spawns a fresh OS process per MCP operation (not one per account/session), and a hard-killed app-server orphans a naive MCP child process unless the child itself exits on stdin EOF.

### What was built

New module `src/providers/mcp/`, entirely behind `orpheus.mcpDelegationEnabled` (boolean, default `false`, scope `application`):

- `mcpServerHost.ts`: one per-account local socket (Unix domain socket on macOS/Linux) or named pipe (Windows) listener, started/stopped alongside that account's `CodexAdapter`. A fresh low-level MCP `Server` + `Transport` is built per accepted connection (not one long-lived `Server` reused across connections), matching the spike's short-lived-connection finding.
- `mcpBridge.ts`: the thin, dependency-free stdio↔socket/pipe proxy Codex's own process spawns as its `[mcp_servers.orpheus]` `command` — built as its own esbuild entry point (`dist/mcpBridge.js`), launched via `process.execPath` + `ELECTRON_RUN_AS_NODE=1` rather than assuming a system-installed Node (the bridge is spawned by Codex's process, not VS Code's). Terminates on stdin EOF, socket/pipe close, or a signal.
- `orpheusMcpTools.ts`: `list_teammates`/`delegate_task`, thin adapters onto the existing `listAvailableTeammates` callback and `Orchestration.delegate` — no new authorization or execution logic; T042/T059 apply identically because nothing new was built on that side.
- `threadIdentity.ts`: the reverse `threadId -> {agentId, sessionId}` lookup, extracted from `chatViewProvider.ts`'s private `resolveApprovalContext` so both the dynamic-tools and MCP paths share one implementation. Fails closed (rejects, never guesses) on a missing, unknown, or ambiguous thread identity.
- `socketTransport.ts`: a newline-delimited-JSON `Transport` adapter over one socket, matching the wire format both the bridge and Codex's own MCP client already speak.

**Local IPC authentication is not filesystem permissions alone.** `0700`/`0600` modes are defense-in-depth only. The real control is a per-account secret token, rotated every connection generation (`CodexAdapterRegistry`), sent by the bridge as one preamble line before any MCP protocol byte and validated by the listener before promoting a connection past the transport layer — a stale/wrong/missing token is rejected outright.

**Mutually exclusive with dynamic tools, by construction.** `CodexAdapterRegistry.mcpReadyFor(accountId)` reflects actual runtime readiness (socket listening + `config.toml` written successfully for the current connection generation), never the raw setting directly; `CodexAdapter`'s `dynamicTools` gate consults that readiness. `config.toml`'s MCP registration is written once, before that account's app-server process spawns, and `config/mcpServer/reload` is never called — a setting change only ever takes effect on the next connect, never mid-thread or mid-turn, so there is no code path that could switch mechanisms during an active execution.

Added `@modelcontextprotocol/sdk` (exact-pinned `1.32.2`, MIT — attribution added to `THIRD_PARTY_LICENSES.md`), low-level `Server` class only, never the `zod`-based `McpServer` wrapper or the HTTP/SSE transports (confirmed the bundle doesn't pull in `express`/`hono`/`cors`: `grep` on the built `dist/extension.js` found zero references).

### Tests added

`tests/unit/providers-mcp/{threadIdentity,orpheusMcpTools,mcpServerHost,mcpBridge}.test.ts`: thread-identity resolution (missing/unknown/ambiguous/cross-account cases, fails closed on each); tool-handler behavior via the existing fake-adapter convention (list/delegate, identity rejection, "calling task no longer active," cancellation reusing `Orchestration.cancel` unmodified — mirroring `delegate.test.ts`'s existing parent-cancellation test but routed through the MCP handler); the real socket/token-handshake layer (correct round-trip via the SDK's own `Client`, missing/wrong/stale-generation token rejection, malformed bytes closing only that connection without crashing the host, two concurrent connections with no cross-talk, `stop()` closing every live connection); and the bridge process itself (token-first relay, bidirectional byte relay, exit on stdin EOF/socket-close/SIGTERM, and a regression test replicating the spike's SIGKILL-orphan finding against the real bridge script — confirmed fixed, not just documented). Two real implementation bugs were caught and fixed by these tests during development: restarting the host didn't close/unlink the previous listener (`EADDRINUSE`), and malformed bytes didn't actually close the connection (the test hung waiting for a `close` that never fired) — both fixed, both now covered by regression tests.

### Explicitly left open — requires the maintainer's own F5 session with live model inference

Confirming a real **model-initiated** MCP tool call (not a manually-driven RPC, which is all the automated tests and the empirical spike itself exercised) carries the same `_meta.threadId` shape, and the manual side-by-side comparison against dynamic tools before the default is ever changed. See the consolidated F5 checklist's new "MCP-based delegation" item below. MCP stays disabled by default until this is run and the result is positive. Dynamic tools remain fully intact; nothing in `codexAdapter.ts`'s existing mechanism was removed.

### Verification

`npm run typecheck`, `npm run lint`, `npm run format:check` all pass. `npm test`: **252 passed, 1 gated live-provider test skipped, 253 total** (ran three consecutive times clean; the process exits on its own in every run, with and without a forced-exit flag — no lingering socket/listener handles). `npm run package`: darwin-arm64 VSIX built successfully, contents inspected directly and confirmed to include `dist/mcpBridge.js` alongside `dist/extension.js`, no `.vscodeignore` change needed. No live model inference was run; no commit or push was made.

## Fixed: orphaned agents after account disconnect were invisible/unusable, and quota fetch failures were silently swallowed: 2026-12-14

### The regression (found during F5 testing)

Disconnecting a ChatGPT account from the Management panel's Accounts tab left any agents still configured against that account looking untouched in the Agents tab (no status, no warning), yet they had actually become unusable: `disconnectAccountFlow` hard-deletes the `Account` record, and `AgentStore.update()` then refused to let the user even edit or reassign the orphaned agent, throwing "account does not exist." Separately, the Accounts tab's per-account quota ("· 42% used") never appeared even for a genuinely connected account, with no error shown and nothing logged anywhere — the extension had no output channel or logging mechanism at all.

### Root cause

1. **Orphaned agents**: `disconnectAccountFlow` (`src/extension.ts`) removes the `Account` record outright, but no code path ever re-pointed or flagged `Agent.accountId` values that referenced it. `managementPanelProvider.buildState()` listed every agent with no account-existence check, and `AgentStore.update()` unconditionally re-validated `agent.accountId` on every save — including when it hadn't changed — so an already-orphaned agent could never be edited or reassigned, only deleted.
2. **Silent quota failures**: `managementPanelProvider.buildState()` fetched `readQuota()` inside a bare `try { } catch { quota = undefined; }` with no logging, and the webview simply omitted the "· N% used" suffix when `quota` was `undefined` — indistinguishable from "not attempted." There was no output channel anywhere in the codebase to diagnose whether `readQuota()` was throwing, or the real app-server was genuinely returning no `rateLimits.primary` (an open question already flagged in `docs/provider-capabilities.md` for the SIWC/ACCESS_TOKEN auth path Orpheus uses).

### Fix

- `AgentStore.update()` (`src/agents/agents.ts`) now only validates `accountId` when it is actually changing, so an orphaned agent's other fields remain editable and it can be explicitly reassigned to a real account.
- `managementPanelProvider.buildState()` now computes a per-agent `status` (`active` / `accountDisconnected` / `accountRemoved`) and a per-account `quotaUnavailable` flag, both added to `AgentDetail`/`AccountDetail` (`managementProtocol.ts`). Orphaned agents are never hidden or auto-deleted — they stay listed, editable, and deletable, exactly as before, but now show "Account removed" (permanent) or "Needs reauthentication" (temporary — the account still exists, it just isn't live-connected right now) in the Agents tab (`media/management.js`).
- `populateAccountOptions()` shows a synthetic "Account removed — reassign to continue" option for an orphaned agent's old account id, instead of silently substituting a different account.
- Reassigning an agent's account now calls the new `SessionStore.clearThreadRefsForAgent()` (`src/sessions/sessions.ts`) so a conversation thread id opened against the old account's Codex process is never handed to the new account's adapter.
- `TeammateLister` (`src/extension.ts`) now excludes agents whose account was permanently removed from delegation/teammate discoverability, matching the account-existence filter the chat picker (`chatViewProvider.ts`) already applied. Agents merely `accountDisconnected` are still discoverable/selectable — per the existing (and unchanged) principle that a live-connection snapshot is not an availability gate, only account existence is.
- Added the extension's first `vscode.window.createOutputChannel('Orpheus')` (`src/extension.ts`), threaded into `CodexAdapter` (new optional constructor `log` parameter) and into `ManagementPanelProvider`'s deps. `CodexAdapter.readQuota()` now logs the response shape (`rateLimits` keys, whether `primary` is present) and any thrown error, instead of failing silently; `buildState()`'s catch logs the sanitized error message. No credentials or tokens are ever logged.
- The Accounts tab now shows "· Usage unavailable" when a connected account's quota fetch was attempted but returned no data, instead of silently omitting the suffix as if nothing had been tried.
- The `docs/provider-capabilities.md` open question (whether `account/rateLimits/read` returns a populated `primary` under the SIWC/ACCESS_TOKEN auth path) remains **unresolved** — this fix adds the logging needed to answer it against a live account, but that live verification was not performed in this change.

### Tests added

`tests/unit/agents/agents.test.ts`: editing a now-orphaned agent succeeds; reassigning it still validates the new account id; reassignment to a valid account succeeds. `tests/unit/sessions/sessions.test.ts`: `clearThreadRefsForAgent` removes only the targeted agent's thread ref, across all sessions. `tests/unit/ui/managementPanelProvider.test.ts`: `buildState()` tags agents `active`/`accountDisconnected`/`accountRemoved` correctly and never omits any of them; a `readQuota()` failure is surfaced as `quotaUnavailable` and logged, not silently dropped; editing and reassigning an orphaned agent via `updateAgent` works end-to-end, including `clearAgentThreadRefs` firing only on actual reassignment. `tests/integration/providers-codex/codexAdapter.test.ts` + `tests/fixtures/codex/fakeAppServer.ts`: a new fixture branch (keyed off a distinct `ACCESS_TOKEN`) simulates the server returning no `primary` window; `readQuota()` still returns `undefined` (not a thrown error) and logs the diagnostic. `tests/unit/extension/activation.test.ts`: updated its fake `vscode.window` to stub `createOutputChannel`.

### Verification

`npm run compile`, `npm run typecheck`, `npm run lint`, `npm run format:check` all pass. `npm test`: **225 passed, 1 gated live-provider test skipped, 226 total**. No live model inference or real Codex app-server connection was exercised; the quota root cause still needs confirming against a real connected account using the new "Orpheus" output channel (View ▸ Output ▸ Orpheus).

## Fixed: delegation falsely reported "not available" for an authenticated, merely-disconnected account: 2026-12-14

This section is the current source of truth for this fix and supersedes the "Consolidated F5 acceptance checklist" item about delegation below only insofar as it adds the regression check; the checklist itself still lives in the section right after this one.

### The regression (found during F5 testing)

Both `@coder` and `@rev` were configured under the same ChatGPT account. After restarting the Extension Development Host (so Orpheus showed "Ready to connect" — no provider process connected yet), delegating to `@rev` failed immediately with `"@rev is not available for delegation right now"`, even though the account was fully authenticated and a **direct** message to `@rev` would have worked fine.

### Root cause

`Orchestration`'s T042 Provider-layer check (`isProviderAvailable`) was wired in `extension.ts` as `(agent) => codexAdapters.isConnected(agent.accountId)` — a synchronous snapshot of "is there already a live, cached adapter process for this account," never an actual connection attempt. `CodexAdapterRegistry.isConnected` only returns `true` once something has already called `ensureConnected`; right after a restart, nothing has, for any account. A **direct** turn (`handlePrompt` → `runTurn`) was never affected, because `runTurn`'s `prepare` hook already calls `codexAdapters.ensureConnected(agent.accountId)` — a real, lazy, awaited connection — before anything could be marked unavailable. But `Orchestration.delegate`/`retry` ran the synchronous `isProviderAvailable(toAgent)` as a hard pre-check, throwing before `runTurn` (and its lazy-connect) ever got a chance to run. An authenticated account that simply hadn't been used yet was misreported as unavailable, purely because of delegation's separate, overly-conservative pre-check. The same pattern affected `listAvailableTeammates`'s filter in `extension.ts`, which would have incorrectly omitted an authenticated-but-not-yet-connected teammate from the team-awareness roster shown to the model.

### Fix (reuses `ensureConnected`; no redesign)

- `Orchestration`'s `evaluateDelegationDecision` no longer performs any provider check — it's purely the Session/Account/Receiver-layer decision now (T042 layers 4/3/7).
- `ProviderAvailabilityCheck` is now **async** and returns `{ available: true } | { available: false; reason: string }`. `delegate()`/`retry()`'s delegated-task branch await it — reusing `CodexAdapterRegistry.ensureConnected` exactly, wired in `extension.ts` — **after** the authorization decision/approval resolves (so a doomed-anyway request never pays for a connection), and throw the _actual_ `ensureConnected` failure reason (e.g. "No stored Codex credentials for account X," a real auth-refresh or process-spawn error) instead of the old generic sentence. This is both "specific, actionable errors" and "lazy provider connection establishment for delegated execution," using the exact same mechanism a direct turn already relied on.
- A new, separate `ProviderConnectionHint` (the _old_ `isConnected` check, repurposed) is sync, informational-only, and never gates anything. `previewDelegation` uses it to add `providerConnected: boolean` to its result — shown in the Delegation tab as a plain note ("provider not yet connected — will connect automatically") when `false`, never as an error. The preview itself never calls the connecting check, so it stays fully read-only.
- The Delegate button now also disables when `delegationPreview.decision === 'deny'` (definitively prohibited) — "not yet connected" is explicitly not definitive and does not disable it.
- `listAvailableTeammates`'s filter in `extension.ts` dropped the `isConnected` condition entirely: discoverability lists every non-globally-denied configured agent, consistent with the already-established principle that discoverability is not an authorization/availability gate.
- Five concepts are now explicitly distinguished (in `orchestration.ts`'s `ProviderAvailabilityCheck` doc comment): account authentication (`AgentStore.validateBinding`, unchanged, checked independently), provider connection state (this fix), provider capability (trivially satisfied — Codex is the only provider, `submitPrompt`/`streamResponse` are always-required core operations), quota availability (no quota-based gate exists anywhere, intentionally — Phase 2/aspirational, not built here), and delegation authorization (layer 7, unrelated to connectivity).
- Manual delegation, agent-initiated delegation (`delegate_to_agent`), and retry all go through the same fixed `Orchestration.delegate`/`retry` — fixed once, centrally, for every caller; `chatViewProvider.ts`'s `handleAgentToolCall` needed no change of its own.

### Tests added

`tests/unit/orchestration/delegate.test.ts`: delegation to an authenticated-but-not-yet-connected account now succeeds (the restart-regression case, `isConnected` asserted never used as a gate); a connection failure surfaces its actual reason, not the old generic message; a genuinely denied receiving agent is still rejected for its own policy, independent of connection state, and without attempting a connection; `previewDelegation` stays read-only and unblocked when disconnected, and is asserted to never call the connecting check. `tests/unit/ui/chatViewProvider.test.ts`: the same restart-regression case through `handleAgentToolCall` (agent-initiated delegation), confirming the fix applies identically there with no separate logic.

### Verification

`npm run compile`, `npm run typecheck`, `npm run lint`, `npm run format:check` all pass. `npm test`: **217 passed, 1 gated live-provider test skipped, 218 total**. `npm run package`: darwin-arm64 VSIX built successfully (139.63 MB). No live model inference was run.

## Delegation-tab correctness fixes, T050/T051/T052 closed, consolidated F5 checklist: 2026-12-14

This section is the current source of truth and supersedes every scattered "Manual F5 acceptance checklist" further below in this file; use **"Consolidated F5 acceptance checklist"** at the end of this section for what's actually still outstanding, not any older list.

### Delegation tab: five correctness gaps fixed (no redesign)

Found by review of the Delegation tab milestone just below. All fixed without touching `Orchestration`/`permissions.ts`/`agentPermissions.ts` — purely the UI-layer wiring around them:

1. **Composer default was a guess, not the real selection.** `media/chat.js`'s `agentSelect` value is now reported to the host via a new `composerAgentSelected` message (on change, and once per render when it differs from what was last sent); `ChatViewProvider` tracks it per session and `getDelegationContext()` prefers it over the old history-derived guess, falling back to that guess only when no composer selection was ever reported for the session.
2. **Preview/submit weren't bound to an explicit session id.** Both `previewDelegation` and `submitDelegation` webview messages now carry `sessionId` (sourced from `delegationContext.sessionId`); `ManagementPanelProvider` rejects a mismatch (the active conversation changed while the panel stayed open) with an explicit error instead of silently acting on the wrong session.
3. **A stale preview response could overwrite a newer one.** The client now sends an incrementing `token` with each `previewDelegation` message; the host echoes it back as `delegationPreviewToken`; the client discards any reply whose token doesn't match the most recently sent one.
4. **Task text was cleared optimistically on submit**, before knowing whether delegation actually started. `ChatViewProvider.runDelegation`/`requestDelegation` now return `{ error? }` (every existing early-return/catch path already had a message, it was just discarded); `ManagementPanelProvider` posts it back as `delegationSubmitResult: { ok, error? }`; the client only clears the task field on `ok: true`, otherwise keeps the text and shows the error.
5. **Nothing stopped a duplicate submit.** A client-side `delegationSubmitting` flag disables the Delegate button synchronously on submit and only re-enables on the ack, closing the race where `delegationContext.busy` would lag an in-flight submission.

Verified already-correct, no change needed: "all authorization boundaries are revalidated at execution time" — `submitDelegation` → `requestDelegation` → `runDelegation` → `Orchestration.delegate` always re-runs every T042 check from scratch; the submit message never carries the preview result, so there's no shortcut to bypass.

New/updated tests: `tests/unit/ui/chatViewProvider.test.ts` (`composerAgentSelected` scoping), `tests/unit/ui/managementPanelProvider.test.ts` (stale-sessionId rejection for both messages, token echo, submit ack for both success and failure).

### T050/T051/T052 closed for the Codex-only MVP

- **T050** (provider-unavailable surfacing): reviewed every failure path (process exit, JSON-RPC rejection, connect/handshake rejection, protocol timeout) and every UI entry point that can trigger a turn (`submitPrompt`, `runDelegation`, `retryTask`, agent-initiated `delegate_to_agent`); all share one catch-and-display path, so no failure is ever silent or fabricated (FR-009). No per-cause message exists (not-installed vs. not-authenticated vs. crashed all surface as whatever `Error` the real failure produced) — FR-009 doesn't require that distinction, so this isn't a gap.
- **T051** (capability/documentation drift): Codex's declared capabilities match the docs structurally. Found and corrected two **behavioral** drifts in `docs/architecture.md`: it claimed `orchestration` calls `requestCompaction` (false — the method exists and is capability-flagged but has zero production callers; Codex's own automatic compaction runs with no Orpheus-side trigger, which still satisfies FR-010) and claimed `orchestration` checks `readQuota` (false — the only caller is the management panel's passive account-card display; there is no quota-based warning, blocking, or routing anywhere in the codebase, and "quota-aware orchestration" is Phase-2/aspirational per `docs/roadmap.md`, never implemented).
- **T052** (module-table/trace audit): `docs/architecture.md` updated — the `orchestration` row now names `previewDelegation`/`retry`/`computeDelegationCeiling`; the `permissions` row now names `narrowPermissions`; the stale "v1 implements only layer 7" statement is replaced with an accurate seven-layer summary (all seven are now real, narrow rules, per T042); request trace (c) no longer cites the never-built `permissions.recordDecision` and instead describes the actual approval/ceiling flow; the `ui` row now covers the management panel (Agents/Accounts/Delegation, quota display, model picker); the `sessions` row now names the FR-011 checkpoint fields. Also fixed a real drift outside the docs: `package.json`'s `orpheus.manageAgents` command title still said "Orpheus: Manage Agents & Accounts" after the panel itself was renamed; now "Orpheus: Management".

`tasks.md` checkboxes updated to match: T050/T051/T052 now `[x]`; T059 now `[x]` (its own prose already fully described FR-011 completion, with automatic retry kept as an explicit, permanent, documented non-goal rather than an open gap — not a stale checkbox, just one that lagged its own description).

### Context compaction / usage monitoring / quota-aware orchestration — actual status (requested verification)

- **Context compaction (FR-010)**: satisfied passively, not actively. `requestCompaction` is implemented and capability-flagged `true` but never called by `orchestration` or anything else in production; Codex's own automatic compaction runs unassisted. "Reuse the provider's native mechanism" is true by non-interference, not by Orpheus deliberately triggering it. The method is kept (not dead code to delete) for a future increment that needs an explicit trigger — none exists yet.
- **Usage/quota monitoring**: exists only as a passive, on-demand value (`readQuota`) shown on each account's card in the management panel, fetched only when connected, silently discarded on failure. No proactive warning, no blocking, no orchestration awareness of quota at all.
- **Quota-aware orchestration**: does not exist. `orchestration.ts` has no quota references; `isProviderAvailable` is a connectivity check, not a quota check. This is explicitly a Phase-2/future item per `docs/roadmap.md` and `docs/architecture.md`'s "Adaptive routing inputs" section, not a current MVP requirement (no FR in `spec.md` requires it) and not something broken — it was never built, and the docs already (mostly) framed it as aspirational; the one correction needed was `architecture.md`'s overstatement of `readQuota`'s actual caller, fixed above.

### Consolidated F5 acceptance checklist

**This is the one list to use.** It supersedes every "Manual F5 acceptance checklist" elsewhere in this file (left in place as history, each now marked superseded at its own heading). Grouped by what a single F5 session would actually exercise, not by task filing order:

**Story acceptance (T026/T035/T045) — needs a real account, two agents, one workspace**

- [ ] Cancellation, follow-up, reload/resume and account lifecycle for a single agent (T026). Basic chat/edit/approval already user-confirmed; this is the remainder.
- [ ] Two aliases on one account: distinct instructions/thread context, no transcript leakage, follow-up and reload (T035). Basic switching already user-confirmed; this is the remainder.
- [ ] Manual delegation via the **new Delegation tab**: lands on the tab from `Orpheus: Delegate Task` whether or not the management panel was already open; preview updates live on selection change; submitting reveals the chat view and the result/any approval appears there; a failed/denied submission leaves the typed task text in place; a second click while one is in flight is blocked. Agent-initiated delegation (`delegate_to_agent`): real tool call/result (not generated prose claiming it happened), ask/deny, parent cancellation during a child/approval, no circular calls (T045).
- [ ] **Delegation immediately after a fresh F5 launch**, before sending any direct message to the receiving agent (i.e. while Orpheus still shows "Ready to connect" for that account): delegate to a same-account teammate and confirm it succeeds (connects lazily) rather than reporting "not available." Regression fixed 2026-12-14 — see that section above for the root cause; this is the one live check that section's fix couldn't verify by itself.

**UI/presentation checklists (T062/T065/T067) — needs a real account, any workspace**

- [ ] Narrow/wide sidebar layouts, real offered native approval choices (not just DOM-fixture shapes), scrolling, code-block copy, file links (detailed items: "Manual F5 acceptance checklist: presentation increment" below).
- [ ] Independent per-session permission overrides, full-access warning/cancellation, compact approval UI, real OS clipboard writes, keyboard/focus accessibility (detailed items: "Manual F5 acceptance checklist: refinement" below).
- [ ] Narrow-width content headers, real clipboard on every fence type, native Git add/update/delete/rename comparisons against actual staged/unstaged changes, proposed-vs-applied provenance (detailed items: "Manual F5 acceptance checklist: content presentation" below).

**MCP-based delegation (T068) — needs a real account; added 2026-12-14**

- [ ] With `orpheus.mcpDelegationEnabled` set to `true`, **disconnect and reconnect the account** (not just a new chat/new conversation — a setting change only takes effect on that account's next real connect) and open `View ▸ Output ▸ Orpheus` before testing: confirm you see `[mcp] attempting startup...` followed by `[mcp] ready for account ...`, not `[mcp] skipped` or `[mcp] startup failed`. Then confirm `delegate_to_agent` is **not** offered to the model for a fresh thread on that account (dynamic tools must be absent, not merely unused) and the MCP-exposed `delegate_task`/`list_teammates` tools work end-to-end for a real, **model-initiated** tool call — not a manually-driven RPC. Confirm the actual received `_meta.threadId` matches the shape the offline empirical spike observed. Confirm approval/cancel/permission-ceiling/result-propagation behave identically to the dynamic-tools path. A prior attempt reported "tool not exposed" with the Settings tab showing "Not yet connected" despite chat working — see the 2026-12-14 "MCP live-acceptance investigation" entry above for the two bugs that were fixed (stale Settings display; no startup diagnostics) and what still needs re-testing with the Output channel open. This remains the one verification step the implementation itself cannot perform (it requires live model inference under the maintainer's own account). MCP stays disabled by default until this is run and the result is positive.

**Settings tab — needs a real account; added 2026-12-14**

- [ ] Open the Management panel's new Settings tab; toggle each checkbox and confirm VS Code's native Settings UI (`Cmd+,` → search `orpheus`) reflects the same value immediately. With an account already connected, flip `orpheus.mcpDelegationEnabled` and confirm the tab reports "reconnect required" for that account instead of silently implying the new mechanism is already active; disconnect and reconnect it, then confirm the status updates to match.

**Packaging**

- [ ] Only darwin-arm64 has ever been packaged/inspected (139.62 MB VSIX, confirmed again this session, now including `dist/mcpBridge.js` alongside `dist/extension.js`). Other platforms remain unverified; repackage before any distribution beyond the maintainer's own machine.

### Remaining blockers to calling the Codex-only MVP complete

- **Needs the maintainer's own F5 session** (nothing else can close these): every item in the consolidated checklist above. This is the only category blocking MVP sign-off; there is no remaining code-level work item in `tasks.md` that doesn't resolve to "go run this live."
- **Needs a product decision, not yet asked**: none currently open. (T042/T059's open policy questions were resolved this session; nothing else in `tasks.md` is waiting on a decision.)
- **Nothing blocking, just unverified by design**: non-darwin-arm64 packaging (no other platform available to the maintainer to test on yet); Claude/Copilot capability drift (no implementation exists to drift-check, deferred per explicit instruction, not a gap in the Codex-only MVP).

### Verification

`npm run compile`, `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` (**213 passed, 1 gated live-provider test skipped, 214 total**), and `npm run package` (darwin-arm64 VSIX, 63 files, 139.62 MB) all pass. No live model inference was run.

## Manual delegation UI: Delegation tab replaces sequential QuickPicks: 2026-12-14

Pure UI refinement on top of the already-complete T042/T059 work below: no orchestration, authorization, or persistence logic changed. Manual delegation previously ran three sequential native dialogs (`ChatViewProvider.delegateTask`: QuickPick FROM, QuickPick TO, InputBox task). That method is removed; `orpheus.delegateTask` now opens a "Delegation" tab in the management editor panel (renamed from "Orpheus: Manage Agents & Accounts" to **Orpheus Management**, now with three tabs: Agents, Accounts, Delegation).

- The Delegation tab shows an originating-agent selector (defaulting to the active session's most recently active agent, since there is no existing "currently selected composer agent" state to read instead), a receiving-agent selector (excluding the originating agent), the active conversation's workspace/busy context, both agents' account info, a live effective-permission/decision preview, and a task textarea with Delegate/Cancel actions.
- The preview and the actual submission both reuse existing logic with nothing duplicated: `Orchestration.previewDelegation(sessionId, fromAlias, toAlias)` (new, read-only, built from the same private `evaluateDelegationDecision`/`computeDelegationCeiling` helpers `delegate()` itself uses, factored out rather than copied) is a preview only; the real authorization is re-run in full, unchanged, inside `delegate()` when the user actually submits. `ChatViewProvider.requestDelegation` is a one-line wrapper around the exact same `runDelegation` the old QuickPick flow called, so delegated execution and results still stream into the active chat session exactly as before, and cross-account/ask approvals still render through the existing chat-view `pendingApprovals`/`ApprovalRegistry` UI, not a second mechanism.
- `ManagementPanelProvider` gained three narrow callback deps (`getDelegationContext`, `previewDelegation`, `requestDelegation`), the same injection pattern already used for `onChange`/`disconnectAccount`, wired in `extension.ts` to three new thin `ChatViewProvider` methods. `ManagementPanelProvider` still has no direct `SessionStore`/`Orchestration` reference; it reaches session/workspace context and delegation only through those callbacks, never by reimplementing `ensureSession`/`resolveWorkspace`.
- Fixed a pre-existing gap while here: `ManagementPanelProvider.show(section)` only set the section at panel _creation_; calling it while the panel was already open (as `orpheus.delegateTask` now always does) just revealed whatever tab was last active. A new `showSection` host→webview message fixes this for all callers, not just the new one.
- Agent-initiated delegation (`delegate_to_agent`) is unchanged. The chat composer still has no Delegate button.

### Verification

`npm run compile`, `npm run typecheck`, `npm run lint`, `npm run format:check` all pass. `npm test`: **210 passed, 1 gated live-provider test skipped, 211 total**. New/updated tests: `tests/unit/orchestration/delegate.test.ts` (`previewDelegation` mirrors `delegate`'s decision/ceiling and never throws), `tests/unit/ui/managementPanelProvider.test.ts` (`previewDelegation`/`submitDelegation` message routing, `show('delegation')` on an already-open panel), `tests/unit/ui/chatViewProvider.test.ts` (the three new wrapper methods call through to existing logic). No live model inference was run; actual on-screen layout/behavior of the new tab is DOM/host-fixture tested only and still needs an F5 pass (open an existing two-agent conversation, run `Orpheus: Delegate Task`, confirm it lands on Delegation even when the panel was already open elsewhere, the preview updates on selection change, and submitting reveals the chat view with results/approvals appearing there).

## T042/T059 delegation authorization and task retry/checkpoint: 2026-12-14

This section is the current source of truth and supersedes the stabilization handover's "T042 and T059 remain unchecked" statement below. The maintainer supplied concrete, reviewed rules for both (see `specs/001-orpheus-foundation/tasks.md`'s T042/T059 entries and `spec.md`'s FR-007/FR-011 for the authoritative text); this pass implements them.

### T042: full multi-layer delegation authorization (implemented)

All seven layers from the original design are now enforced, not just the receiving agent's own `delegationAuthorization` (layer 7):

- **Global**: `orpheus.delegationEnabled` (`package.json`, `scope: application`, default `true`). Application scope is VS Code's own mechanism restricting a setting to User level only: no workspace or folder settings file, including an untrusted repository's, can set or override it. Checked first in `Orchestration.delegate`/`retry` via `ExecutionHooks.delegationEnabled`.
- **Workspace**: already structurally enforced (no new code) by `runTurn`'s session-workspace resolution and per-turn workspace-trust check; documented in `permissions.ts`'s design comment.
- **Account**: a cross-account hop (`fromAgent.accountId !== toAgent.accountId`) always forces at least `ask`, and `chatViewProvider.requestDelegationApproval` names both account labels and the task content being shared, never a generic "ask."
- **Session**: a receiving agent not yet in `session.participatingAgentIds` is floored to at least `ask` regardless of its own configured policy. The discoverability/teammate roster (`listAvailableTeammates`) is explicitly NOT treated as session authorization; it only tells an agent who exists, not who this session has approved.
- **Provider**: a new `isProviderAvailable` check (wired to `codexAdapters.isConnected`) is centralized in `Orchestration.evaluateDelegationDecision`, used identically by manual delegation, the `delegate_to_agent` dynamic tool, and retry. The prior ad hoc duplicate (only on the agent-initiated path, in `chatViewProvider.handleAgentToolCall`) was removed.
- **Task**: `agentPermissions.narrowPermissions` clamps sandbox mode, approval policy, and network access jointly (never as one scalar ordering) to the more restrictive of two tuples. `SessionTask.permissionCeiling` carries this through nested delegation chains against the chain's ORIGINAL ceiling (read from the parent's own `permissionCeiling`, not just its immediate effective permissions), so A→B→C narrows cumulatively.
- **Combination**: every layer above only narrows; `evaluateDelegatedAction`'s `deny` short-circuits first. No separate merge step was needed.

Tests: `tests/unit/orchestration/delegate.test.ts` (one regression per layer, plus a two-hop chain case), `tests/unit/ui/chatViewProvider.test.ts` (cross-account approval wording).

### T059: task retry, checkpoint, and controls (implemented except automatic retry, which stays open)

- **Checkpoint fields** added to `SessionTask`: `threadRef`, `workspacePath` (both snapshotted during `runTurn`), `permissionCeiling`, `delegatedBy`, `previousAttempts`. `responseParts` continues to be reused as the best-effort record of tool calls/activity/file changes; it is documented as exactly that (best-effort, limited to what the provider reports), not claimed to guarantee a complete record of "decisions and unresolved issues."
- **Explicit, user-triggered retry only**: `Orchestration.retry(sessionId, taskId)`, reachable via a new `retryTask` webview message and a "Retry" button on failed/interrupted/timed-out tasks in `media/chat.js`. Retry is restricted to `failed`/`interrupted`/`timedOut` tasks. It reuses the task's own `id` (not a new unrelated task) and the session's existing provider thread for conversational continuity; it is explicitly retry (a fresh turn), never claimed as resuming the interrupted turn itself, which Codex's protocol does not expose. The prior attempt's full terminal state (status, partial result, response parts, error, timestamps) is pushed onto `previousAttempts` before being reset, never overwritten.
- **Revalidation on retry**: for a delegated task, retry re-runs the same `evaluateDelegationDecision` (global/session/account/provider layers) against CURRENT state, and clamps the retried permission to the more restrictive of the original `permissionCeiling` and the current configuration, so neither a loosened nor a since-changed config can grant more than the original ceiling allowed.
- **Cancellation scope and no-silent-restart**: both were already correct (the `active` map is keyed per `sessionId:agentId`, and `recoverInterruptedTasks` only marks tasks `interrupted`, never resubmits); covered by new regression tests, not new production code.
- **Automatic retry is explicitly NOT implemented, and this is a deliberate, permanent-until-the-protocol-changes limitation, not an oversight.** Codex's protocol (`codexAdapter.ts`/`jsonRpcClient.ts`) has no typed signal anywhere distinguishing "request never dispatched" from "dispatched, outcome unknown": every connection/transport/execution failure surfaces as an indistinguishable plain `Error`. An earlier draft of this work inferred safety from "no stream event observed yet"; that inference was identified as unsound (absence of an observed event is not proof that no side effect occurred) and was removed rather than shipped. Do not add automatic retry without a real protocol-level dispatch-confirmation signal from Codex.

Tests: `tests/unit/orchestration/retry.test.ts`, `tests/unit/ui/chatViewProvider.test.ts`.

### Verification

`npm run compile`, `npm run typecheck`, `npm run lint`, `npm run format:check` all pass. `npm test`: **205 passed, 1 gated live-provider test skipped, 206 total**, no failures. No live model inference was run. Packaging was not repeated this pass.

## Documentation punctuation

Replaced prose dashes with commas, parentheses, colons or sentences across project
notes, specs, templates, repository instructions and source/test comments. Markdown
list markers, technical hyphens, code examples and verbatim license notices remain
intact. Source changes are limited to comments; runtime strings are unchanged.

## Stabilization handover for Claude: 2026-12-14

This section is the current source of truth. Start here and with
`specs/001-orpheus-foundation/tasks.md`; the older milestone notes below include
superseded blockers and historical test totals. Do not repeat discovery or assume
an older “not implemented” statement describes the current code.

### Scope and outcome

- Current authorization: stabilization, confirmed regressions and outstanding
  verification only. No major implementation, MCP migration, new provider,
  dependency, commit or push. Do not run live inference against the maintainer's
  account without their explicit involvement; their Codex allowance is nearly used.
- The user already confirmed basic Codex chat, repository context, file modification,
  agent switching and approval requests in F5. Initial sign-in/basic-chat discovery
  is not a current blocker. Complete story acceptance is still open.
- This pass reproduced no runtime regression. No production code change was needed.
  Reconciled stale task descriptions, completion claims and live-test assumptions.
  T042 and T059 remain unchecked; T050 to T052 remain partial reviews.
- Latest implemented UI: safe Markdown and paragraph-preserving streaming; inline
  independently identified native approvals; per-agent conversation permissions;
  compact copy icons with acknowledgement; typed provider file summaries and native
  current-Git comparisons. The removed activity-bar SVG is replaced by the existing
  `media/orpheus-icon_v0.png`; other branding assets are unchanged.

### Verification completed in this pass

- `npm test`: **192 passed, 1 skipped, 193 total**, no failures. It ran with local
  loopback access for OAuth fixtures. No live model inference was invoked.
- `npm run compile`, `npm run typecheck`, `npm run lint`,
  `npm run format:check` and `git diff --check` passed.
- Verified via existing automated tests: manual delegation allow/ask/deny and
  binding checks; nested tool dispatch on one client; independent agent threads;
  parent cancellation with child partial results and task parentage; rejection of
  delegation into an active ancestor; cancellation during connection preparation;
  configurable execution/inactivity/request timeouts; durable submissions and
  reload/recovery without duplicate partial responses; session permission isolation.
- Process fixtures cover protocol behavior, native no-inference checks cover the
  pinned handshake and restricted workspace-free filesystem profile, and host/DOM
  fixtures cover approval identity/cleanup and UI messaging. These do not prove
  real model delegation, actual OS clipboard/editor behavior or visual layout.
- `tests/integration/providers-codex/liveCodex.test.ts` is an intentionally skipped,
  **unimplemented placeholder**, not a working E2E harness. Setting
  `ORPHEUS_LIVE_CODEX=1` currently makes that test throw. Do not enable it as a
  substitute for the F5 walkthrough or claim it verifies a signed-in round trip.
- Packaging was not repeated for this documentation pass. The previous inspected
  VSIX predates the icon correction: rebuild with `npm run package` before sharing.
  Only darwin-arm64 packaging has been checked; F5 visual/live checks remain open.

### Minimal code map for the next maintainer

| Concern                                                                     | Start here                                                                                        |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Composition, workspace/trust hooks, recovery, cancellation/disposal         | `src/extension.ts`                                                                                |
| Direct/delegated turn lifecycle, parent signals, timeouts, task persistence | `src/orchestration/orchestration.ts`                                                              |
| Task/history/permissions/workspace persistence and restart recovery         | `src/sessions/sessions.ts`, `sessions.types.ts`, `responseParts.ts`                               |
| Receiving-agent authorization vs. native permissions                        | `src/permissions/permissions.ts`, `agentPermissions.ts`                                           |
| Per-account processes, refresh/reconnect and isolated runtime homes         | `src/providers/codex/codexAdapterRegistry.ts`                                                     |
| App-server turns, approval/tool cleanup, interrupt/inactivity behavior      | `src/providers/codex/codexAdapter.ts`, `jsonRpcClient.ts`                                         |
| Manual/dynamic-tool delegation, context lookup, approval registry, Stop     | `src/ui/chatViewProvider.ts`, `approvalRegistry.ts`                                               |
| Safe content/copy controls and current native Git comparisons               | `src/ui/markdown.ts`, `contentControls.ts`, `nativeGitDiff.ts`, `media/chat.js`, `media/chat.css` |

Tests to consult only when needed: `tests/unit/orchestration/{delegate,handlePrompt}.test.ts`,
`tests/unit/sessions/sessions.test.ts`, `tests/unit/ui/{chatViewProvider,approvalRegistry}.test.ts`
and `tests/integration/providers-codex/{codexAdapter,jsonRpcClient,codexProtocol}.test.ts`.
The suite uses Node's built-in runner and esbuild/VM host fixtures, not a new test
framework. Generated `media/markdown.js` and `dist/` come from `npm run compile`.

### Remaining decisions and limits

- **T042: full delegation authorization:** receiving-agent `delegationAuthorization`
  is independent of native `approvalPolicy`. Trust, account/provider bindings,
  session workspace, active-task boundaries and native sandbox restrictions exist.
  Global/account/session/task policy inputs, precedence and configuration contracts
  are not defined. Obtain concrete requirements before implementing them; an
  approval dialog never substitutes for authorization or escalates native access.
- **Execution chains:** active ancestors/concurrent reuse of the same session-agent
  are rejected. There is no aggregate budget for repeated sequential delegation.
  Any additional chain policy needs a defined rule; do not invent a hard limit.
- **T059: task controls/retries/decisions/checkpoints:** persisted task outcomes,
  parentage and partial text exist. Retry eligibility/backoff, idempotency, checkpoint
  schema, resume semantics and independent task controls are not specified/built.
  Do not implement silent retries or describe stored outcomes as checkpoints.
- **Timeouts:** execution has no fixed deadline by default; global and per-agent
  overrides exist. Connection, protocol-request and inactivity settings are separate
  and also default to disabled. Process exit is detected; a live but silent process
  has no finite automatic stall deadline unless the relevant timeout is configured.
  Preserve user cancellation and partial results; do not impose an arbitrary cap.
- **Native diffs:** summaries/counts come from provider file-change events. Markdown
  diff fences are proposed content, never applied automatically. “Current Git diff”
  opens the built-in Git comparison and may include other existing edits; it is not
  an isolated historical agent-only diff. No staging/reset/apply operation is added.
- **Auth/account lifecycle:** token refresh/reconnect is implemented and fixture-tested,
  but real expiry/reauthorization/revocation needs interactive verification. Disconnect
  removes local credentials/account; referenced Agent records remain and are hidden
  from the chat picker. Do not silently add cascade deletion or remote revocation.
- No new architecture decision or provider capability was researched in this pass.
  `docs/architecture.md` contains design-level future-provider material; the complete
  table/trace audit remains T052, not a reason to implement deferred modules.

### Precise next steps within the approved scope

1. With the maintainer, use a disposable repository and the existing F5 launch.
   First run the latest content checklist below (T067), then the permission/approval
   checklist (T065/T062). Inspect narrow layout, v0 icon, raw clipboard contents,
   links, native diffs and staged/unstaged preservation. Record actual results.
2. Close remaining T026/T035 cases: stop during preparation/streaming, follow up,
   reload and resume; use two aliases on one account with distinct instructions and
   verify independent context. Basic chat need not be rediscovered.
3. For T045, verify manual delegation and an actual `delegate_to_agent` call/result,
   ask/deny, cancellation while a child runs or an approval waits, partial-result
   persistence, reload and cycle rejection. Use the existing test files for a minimal
   reproducer before fixing any confirmed failure. Do not treat generated prose
   claiming delegation as evidence of a tool call.
4. Review the remaining Codex process-unavailable/error scenarios (T050). Finish
   only directly relevant documentation/capability discrepancies (T051/T052).
   Keep T042/T059 open until requirements and implementation are complete.
5. Re-run relevant checks after a fix; rebuild the VSIX before distributing the new
   icon. Do not spend account allowance on unsupervised inference, broad discovery,
   new integrations or speculative task/policy implementations.

## Earlier implementation notes

The following sections preserve historical evidence and detailed F5 checklists.
The handover above takes precedence when an older statement conflicts with it.

## Activity-bar icon correction

Removed the placeholder `media/orpheus-activitybar.svg`. The sidebar container and
chat view now reference the existing `media/orpheus-icon_v0.png`, as requested.
Manifest paths and formatting were checked. Visual appearance still needs F5.

## Content blocks and verified file changes (implemented increment)

This increment refines the existing renderer and clipboard flow. It adds no
framework, dependency, provider upgrade or Git management system.

- Whole-response copying uses a compact icon and the original stored Markdown.
  Every content block has a language/type header (or “Plain text”) and a top-right
  copy icon. Raw content, whitespace and indentation are preserved; long lines
  scroll horizontally. No commit-message-specific parsing is used.
- Native buttons retain keyboard focus, accessible names/tooltips, text selection
  and acknowledged clipboard confirmation. A temporary check icon and live-region
  announcement appear only after a successful VS Code clipboard write.
- Diff/patch fences have theme-based addition/deletion colors and a “Proposed
  patch” label. They cannot apply patches or manufacture file-change summaries.
- Native file-change events retain typed paths, kinds, full add/delete content and
  unified update diffs. Collapsible summaries show concise filenames and verified
  counts when the provider payload supports them. Malformed/unknown diffs omit
  counts. Applied, pending, failed and declined events remain distinguishable.
- Open-file actions reuse workspace-scoped file references. “Current Git diff”
  resolves a stored task/activity/file identity in the host, refreshes the built-in
  Git extension's read-only status and opens its existing comparison. It can include
  other user edits and is explicitly separate from the historical provider patch.
  Renames, deletions and staged/unstaged comparisons stay under native Git control.
  No staging, resetting, patch application or repository writes are introduced.
- Git-disabled, clean-file and unavailable-repository cases report that a current
  comparison is unavailable. The historical provider content stays inspectable.
  Workspace trust, canonical path and symlink checks guard diff targets, including
  deleted paths. Full conversation history and provider identities survive reload.

### Verification

- Typecheck, lint and the full regression suite pass: **192 passed, 1 gated
  live-provider test skipped** (193 total). The sandbox's loopback restriction
  blocked the first full run; the full run then passed with loopback access.
- Compile, formatting and packaging pass. Inspected the VSIX contents for the
  copy controls, diff styles, generated Markdown renderer and native comparison
  handler: 64 files, about 139.61 MB. Dependencies are unchanged.
- New regressions cover language headers, whitespace/raw copying, icon feedback,
  inert diff text, provider formats/count validation, event-stream normalization,
  persisted identity resolution, applied/proposed provenance, deleted/renamed files,
  untrusted/outside-workspace targets and unchanged repository data.
- DOM and mocked host/Git tests do not verify visual layout, OS clipboard access or
  actual native editor behavior. No live model inference was run.

### Manual F5 acceptance checklist: content presentation

_Superseded by "Consolidated F5 acceptance checklist" at the top of this file; kept below for its itemized detail._

- [ ] At narrow sidebar widths, inspect plain text, commit-message content, shell,
      programming-language, JSON, YAML, XML, diff and patch fences. Confirm compact
      headers, preserved indentation and horizontal scrolling for long lines.
- [ ] Tab to code and response copy icons. Confirm visible focus, useful tooltips,
      temporary check marks and exact OS clipboard content. Whole responses retain
      original Markdown; individual blocks contain no fences or language labels.
- [ ] Confirm response controls appear on hover/focus without disturbing selection,
      file links, streaming boundaries, scroll position or conversation history.
- [ ] Ask for a proposed patch without applying it. Confirm the proposed label and
      addition/deletion colors; no applied summary or automatic edit appears.
- [ ] In a disposable repository with staged and unstaged edits already present,
      observe native add/update/delete/rename events. Expand file summaries, inspect
      paths/counts/provider content, open files and “Current Git diff”. Confirm native
      comparisons reflect current Git state and existing changes remain untouched.
- [ ] Check pending/declined/failed change events, a clean file, disabled Git and a
      reopened conversation. Confirm honest status labels and clear unavailable-diff
      feedback while historical patches remain inspectable.

## Compact composer permissions and reusable content (previous increment)

The maintainer reported the previous UI functional but visually noisy. This pass
refines that UI in place and adds no dependency, framework or provider upgrade.

### Changes

- A compact shield selector sits beside the agent selector. Its visible mode,
  tooltip and accessible label reflect the selected agent's effective permissions,
  network setting and whether settings come from agent defaults or this conversation.
  The redundant permission line below the composer is removed.
- Session overrides persist in `Session.agentPermissions`, keyed by logical agent ID.
  They apply independently to direct and delegated turns and survive reopening.
  “Use agent defaults” clears only that agent's override. The composer never writes
  Agent records. Workspace-free native restrictions still take precedence.
- The selector offers only the pinned Codex modes and existing supported string
  approval policies. Full access uses the generated `danger-full-access` /
  `dangerFullAccess` shapes and requires explicit confirmation of filesystem and
  network risks. It leaves approval policy unchanged, never resolves pending
  approvals, and cannot override native managed restrictions. This native mapping
  is schema/fixture verified; no unsandboxed command was run during verification.
- Approval labels are concise. Complete commands, context and proposed persistent
  command/network rules remain inspectable in expandable sections. The exact
  native response payload and independent request identity are preserved. No rule
  is saved or permission escalated by merely opening the UI.
- Consecutive activity shares a collapsible group; activity with a pending approval
  stays exposed beside its request. Native read/search/list/delegation descriptions
  are used where available. Completed status labels and per-item running timers
  are reduced; known durations remain in expanded details. Header/composer spacing
  is tighter and the permission control participates in the narrow-width layout.
- Every fenced block retains a Copy button, including commit messages, commands,
  configuration and Markdown documentation. It copies raw block content only.
  Every finished agent response has a compact Copy response action that uses its
  original stored Markdown, including fences and complete link targets.
- Clipboard writes go through `vscode.env.clipboard.writeText`. A correlated success
  acknowledgement triggers a temporary “Copied” state and live-region announcement.
  Failed writes never show success. Controls remain keyboard accessible, gain
  hover/focus visibility, and preserve pointer text selection. Copying never submits
  a prompt or executes a command. Unchanged message parts retain their DOM nodes
  when a task finishes, protecting selection and existing file links.

### Verification

- Compile, typecheck, lint, formatting, tests and packaging pass.
- **184 tests passed, 1 gated live-provider test skipped** (185 total).
- Regression coverage includes session/default isolation and reload, full-access
  consent, workspace-free restrictions, exact native approval payloads, complete
  rule details, grouped activity and per-agent shield display.
- Clipboard regressions cover supported VS Code API calls, exact raw-code/original
  Markdown payloads, invalid messages, delayed acknowledgement, failure, temporary
  confirmation, keyboard-ready controls and retained links. DOM/host fixtures are
  not a live VS Code clipboard or visual-layout test.
- Verified VSIX: 64 files, about 139.61 MB, including the shield, response-copy actions
  and generated Markdown bundle. Runtime dependencies are unchanged.

### Manual F5 acceptance checklist: refinement

_Superseded by "Consolidated F5 acceptance checklist" at the top of this file; kept below for its itemized detail._

- [ ] Switch between two agents with different defaults. Confirm the shield's mode
      and tooltip follow the selected agent; no redundant permission line remains.
- [ ] Change one agent's conversation mode/policy, switch agents and conversations,
      and reopen. Confirm isolation/persistence and unchanged management defaults.
- [ ] Use “Use agent defaults”; confirm only the selected override is removed.
- [ ] Select Full access, read the risk confirmation and cancel. Confirm no change.
      If explicitly enabling it, confirm the approval policy remains unchanged;
      managed restrictions and pending approval decisions remain independent.
- [ ] Inspect a long command, execution context and proposed persistent rule before
      selecting a concise numbered option. Exercise simultaneous independent requests.
- [ ] Confirm related activity groups collapse and pending requests stay visible;
      check useful descriptions and the reduced timer/label noise.
- [ ] Copy a commit-message, shell, configuration and documentation code block.
      Paste into an editor and verify raw contents without fences/language labels.
- [ ] Copy a finished response and verify its original Markdown, including full
      file-link targets. Confirm success appears temporarily only after copying.
- [ ] Tab to code/response actions and activate with the keyboard. Check hover/focus
      visibility, existing text selection, file links and narrow sidebar widths.

## Chat presentation and native approval options (previous milestone)

The maintainer's manual F5 test confirmed basic Codex chat, repository context,
file modification, logical-agent switching and native approval requests before
this presentation increment. That baseline is preserved. The new presentation
has automated coverage but still needs the F5 checks below.

### Implemented

- Compact, numbered approval choices render directly after the matching execution
  item. No top-of-conversation yellow approval container remains. Agent alias,
  action, directory, reason and expandable native context accompany each request.
  Long commands use a preview and expandable, copyable code block. Request IDs
  stay independent, including several requests for one provider item.
- Native v2 command choices honor `availableDecisions` when supplied and otherwise
  use schema-defined decisions and actual proposed amendments. File-change
  approval supports its four native decisions. Permission-profile requests offer
  turn/session scope, optional strict review and denial using the pinned response
  schema. The webview sends opaque option IDs; host and adapter validate choices.
  Closing/cancelling/disconnecting denies pending requests. Workspace Trust and
  workspace-free restrictions still gate approval; native enforcement remains.
- The user explicitly approved **marked 18.4.1**, MIT, with zero runtime dependencies.
  Only its lexer is used. An allowlisted DOM renderer supports headings, paragraphs,
  nested lists, tables, emphasis, inline/fenced code, copy buttons and lightweight
  lexical highlighting for common languages. HTML remains inert text; model HTML
  is never inserted. Remote images and non-HTTP(S) external links are not activated.
  The existing CSP is retained. The locally bundled browser script is generated by
  compile/watch and its full third-party license is included in the VSIX notices.
- File references show concise filenames and line numbers. Clicks go through a
  host handler that resolves the current session's workspace, checks real paths
  (including symlink escapes), and opens the file with a VS Code line/column
  selection. It never dispatches model-supplied command URIs.
- Provider message-item IDs preserve separate response segments with paragraph
  boundaries. Command/tool lifecycle, output and timing events become ordered,
  persisted response parts; history and restart recovery retain those parts.
  Native durations/statuses are shown when available. Running elapsed time comes
  from known timestamps; no percentage progress is fabricated.
- User messages have a subtle themed background with the same horizontal content
  inset as agent replies. Logical aliases persist with new task/history records.
  Execution details retain their collapsed/expanded state during streaming, and
  readers who scroll up keep their position. The compact composer uses responsive
  controls while retaining workspace and effective-permission information.

### Verification

Focused renderer, host, approval, streaming and persistence tests run without live
inference. DOM-contract tests assert inert HTML/unsafe URLs, Markdown structure,
copy payloads, numbered independent approvals, item placement, retained expansion,
scroll position and host file/line opening. These fixtures are not a real browser
or VS Code Extension Host.

- `npm run compile`, `npm run typecheck`, `npm run lint`, `npm run format:check`,
  `npm test` and `npm run package` pass.
- Full suite: **172 passed, 1 gated live-provider test skipped** (173 total).
  Native no-inference checks remain part of the suite; no live inference ran here.
- VSIX verified: 64 files, about 139.6 MB, including the generated local Markdown
  bundle, chat assets, full marked notice and the executable pinned native runtime.
- The generated browser bundle also loads and renders safely in the DOM-contract
  harness. Actual narrow/wide layout, scrolling and new real approval choices remain
  on the manual checklist below; no screenshot-level verification is claimed.

### Manual F5 acceptance checklist: presentation increment

_Superseded by "Consolidated F5 acceptance checklist" at the top of this file; kept below for its itemized detail._

- [x] Baseline reported by the maintainer: authenticated chat, repository context,
      file modification, agent switching and native approval requests work.
- [ ] New command/file/permission approvals appear next to the correct activity,
      including two simultaneous requests, with independent numbered options.
- [ ] Confirm requesting alias, action, working directory and expanded context;
      expand a long command and verify Copy returns its exact contents.
- [ ] Exercise the native options actually offered by a real request: allow once,
      session allowance, deny/cancel and proposed command/network amendments;
      permission-profile scope/review choices only when that request occurs.
- [ ] Check headings, paragraphs, nested lists, tables, inline code and fenced code
      while streaming and after completion. Try Copy and verify inert HTML payloads.
- [ ] Open a concise file reference and confirm the correct file, line and column.
- [ ] Confirm separate agent segments remain separate paragraphs, execution details
      remain expandable, and tool output/history survive reopening the conversation.
- [ ] Scroll up during streaming, then return to the bottom; confirm no forced jumps.
- [ ] Check narrow and wide sidebar layouts, themed user backgrounds, logical alias
      labels and composer alignment; workspace and permissions remain accessible.

## Codex takeover: runtime regression and execution safeguards (previous milestone)

Preserves the staged and unstaged Claude implementation. No runtime upgrade,
commit, push, ambient account use, or live inference was performed.
This section supersedes conflicting historical status statements below.

### Corrections

- Initialization now sends `capabilities.experimentalApi: true` and preserves
  `initialize` → `initialized` → thread/turn lifecycle. The pinned **0.177.4**
  binary generated the protocol used for verification. Both the strict fake and
  real binary reproduce the exact `-32600` rejection without the capability.
- Dynamic-tool success **and failure** responses use `contentItems` and `success`.
  `errorMessage` alone was invalid for `DynamicToolCallResponse`. `dynamicTools`
  is registered on thread creation and omitted from resume, whose schema lacks it.
  Narrow experimental-capability rejection handling retains ordinary workspace
  chat and shows a collaboration warning. It never retries a policy denial.
  Workspace-free execution fails closed if native restricted profiles are unavailable.
- Single-folder repository selection now persists on the conversation. Selected
  paths must be directories and cannot be filesystem root or home. Explicit
  general-conversation selection persists as `workspacePath: null`.
- Workspace-free conversations use per-session directories under global storage.
  A native named permission profile permits only minimal system reads and reads
  of that directory, with no network or escalation. This profile always references
  the managed directory, including when switching an existing repository thread.
  Provider processes also start in application-owned directories, never home.
- Messages are durably appended and posted before provider connection. An
  optimistic-only echo is no longer used. Connection failure and cancellation
  retain one user entry. Streaming snapshots re-read current history so delegated
  messages and management mutations remain visible during parent output. Partial replies and task records persist during streaming;
  atomic file replacement and serialized session mutations protect these updates.
- Tasks record parentage, running/completed/failed/cancelled/timedOut/interrupted
  outcomes, partial output and errors. Restart recovery marks abandoned running
  tasks interrupted and restores partial assistant history once. This is basic
  lifecycle tracking, not a retry scheduler or checkpoint/decision system.
- Delegation validates account/provider bindings separately from delegation
  authorization, shares the session workspace, and invokes an independent agent
  thread. The thread reference persists before turn submission so an early tool
  request can resolve its caller. Active-agent checks reject cycles/concurrent
  re-entry. Parent cancellation propagates through dependent work and approvals.
  The transport continues dispatching while a dynamic-tool callback awaits a child.
- Existing threads receive refreshed identity and authorized-team context,
  including an explicit empty roster. Native Codex subagents are distinguished
  from Orpheus logical agents. Unknown delegation-authorization values fail closed.
- Execution timeouts default to **disabled**. Global
  `orpheus.executionTimeoutSeconds` and the agent form's override configure them;
  blank agent values inherit, zero disables. Execution timing starts after connection
  preparation. Separate global connection, protocol-request and stream-inactivity
  timeout settings also default to disabled. Inactivity monitoring pauses while a
  tool or human approval is outstanding. Cancellation does not wait indefinitely
  for a provider acknowledgement, and a pending interrupt blocks thread reuse.
- Successful chat model/reasoning mutations refresh management too. Agent forms
  close after a successful save acknowledgement, preserving input on failure.
  The Secondary Side Bar layout and composer without a Delegate button remain.
- Added bundled host tests for activation wiring, durable chat submission,
  workspace selection, native rename/delete, trust rejection and management CRUD.
  These use mocked VS Code APIs; they are not Extension Host or visual UI tests.

### Verification

- Generated protocol: `codex app-server generate-ts --experimental`, installed
  `codex-cli 0.177.4`; no runtime/dependency upgrade.
- Real-runtime tests use temporary isolated homes with credentials removed and
  never send `turn/start`. They verify capability rejection/acceptance, tool
  registration and native denial of an unrelated repository read. A separate
  workspace-thread configuration smoke also succeeded without inference.
- Full suite: **154 passed, 1 live-provider test skipped** (155 total). Loopback-auth fixture and
  native sandbox tests require execution outside the outer development sandbox;
  the runtime's own sandbox remains enabled.
- `npm run compile`, `npm run typecheck`, `npm run lint`,
  `npm run format:check`, `npm test` and `npm run package` pass. The VSIX
  contains the compiled extension, chat/management assets, license notices and
  pinned darwin-arm64 runtime; its executable mode is 0755. Package size is about
  139.6 MB. Only this platform has been checked.

### Open requirements and live checks

- Real sign-in, SIWC inference, native approvals, cancellation and agent-initiated
  delegation require the user's F5 walkthrough. Interaction has been requested.
  No successful live turn is inferred from mock/fixture results.
- Configurable global/account/session/task delegation policy inputs are not
  specified or implemented. Existing trust, binding, workspace, provider and
  receiving-agent checks do not constitute the full seven-layer policy engine.
  T042 remains open; a user approval never substitutes for authorization.
- Retry rules, independent task controls, decisions and checkpoints remain open.
  No automatic retries or new execution-limit defaults were invented.
- Visual alignment and every actual webview interaction still require F5.
  Non-darwin packaging/platform behavior remains unverified.

## Claude takeover: workspace/cwd fix, chat-rendering fix, broken-dialog fix, delegation UX (historical)

Manual F5 testing on the previous milestone surfaced real bugs, fixed in this pass. Nothing here was guessed: each fix traces to a specific, read code path or a freshly-verified protocol field.

### Fixed

- **Workspace/cwd was "/"** (two independent causes, both fixed. (a) `chatViewProvider.ts` now resolves a real cwd every turn: a persisted `Session.workspacePath` (validated with `existsSync` before reuse) → else the single open VS Code folder's git root (`src/workspace/workspaceContext.ts`'s `findGitRoot`, walking up for a `.git` entry) → else a multi-root picker (persisted after first pick) → else `undefined` (explicit general-conversation mode, never a guessed path). `codexAdapter.ts`'s `turn/start` call was silently omitting `cwd` entirely (only `thread/start`/`thread/resume` ever sent it)) fixed to resend `cwd` on every turn (verified field: `TurnStartParams.cwd` "overrides for this turn and subsequent turns"), so an existing thread's workspace can actually change without recreating the thread. (b) `jsonRpcClient.ts`'s `spawn()` never set Node's `cwd` option at all, so the app-server process inherited the **extension host's own OS cwd**: fixed with an explicit `os.homedir()` default (defense-in-depth; the real per-turn mechanism is (a)'s RPC-level `cwd`, since one spawned process serves many threads/sessions across an account's lifetime). A `selectWorkspace` action (header "Change" button, and a `showOpenDialog` fallback when no folder is open) lets the user explicitly override and persists the choice on the session.
- **User's message didn't appear until the response started streaming**: root cause: `chatViewProvider.submitPrompt` only re-read/posted session state once the first `StreamEvent` was yielded, which requires a full network round trip. Fixed by posting an immediate optimistic echo (`chatState.ts`'s new `appendOptimisticUserMessage`, unit-tested) right after resolving the workspace/agent, before `codexAdapters.ensureConnected`'s slow path. Never a duplicate: `chat.js` always fully replaces its rendered list from `currentState.history` on every post, so the next authoritative post (which already contains the durably-appended message from `Orchestration.runTurn`) simply supersedes the echo.
- **Rename and Delete did not work** (root cause confirmed: VS Code webviews disable `window.prompt()` (returns `null` immediately) and `window.confirm()` is unreliable. Both `media/chat.js` (conversation rename/delete) and `media/management.js` (account rename, agent/account delete) called these directly. Fixed by moving every prompt/confirm to the extension host's native `vscode.window.showInputBox`/`showWarningMessage`) the webview now just posts a bare identifying message (`{type:'renameSession', sessionId}`, no client-supplied title) and the host does the actual dialog, mirroring the pattern already proven reliable for `configureAgent`/`signIn`/`disconnectAccountFlow`. Audited every other visible control (history open/new/search/back; agent create/edit/save/cancel/duplicate/delete; account add/rename/reauthenticate/disconnect; chat send/stop/agent-select/model/reasoning/history/settings): all route through `postMessage` → a `handleMessage` case → a domain-store call → `postState()`, with no other prompt()/confirm() usage found.
- **Message alignment** (`.message.user` had `margin-left: 20px` + a distinct background/padding; `.message.assistant` had neither. Unified to one left-aligned box model (plain Codex-chat look, not chat bubbles)) user/assistant now differ only in the author label. Added `flex-shrink: 0` to `#send`/`#stop` so they stay positioned correctly as the sidebar narrows.
- **Delegate button removed from the main composer** (`#delegate`/`#delegate-form` deleted from `chatWebviewHtml.ts`/`chat.js` (zero prior test coverage on either, confirmed before removing). Internal delegation (`Orchestration.delegate`, `requestDelegationApproval`, `tests/unit/orchestration/delegate.test.ts`) is completely unchanged. Manual delegation now reachable via a new `orpheus.delegateTask` command (Command Palette, and a "Delegate Task" entry in the existing settings QuickPick)) native QuickPick/InputBox dialogs, same pattern as `configureAgent`.
- **`approvalPolicy` was being used as delegation authorization (a real conflation bug, now fixed.** New `Agent.delegationAuthorization?: 'allow'|'ask'|'deny'` field, completely independent of Codex's native `approvalPolicy`/`permissionMode`. `permissions.evaluateDelegatedAction` now reads `delegationAuthorization` (defaulting to `'ask'`, never `'allow'`, when unset) fail-closed). Exposed as its own clearly-labeled control in the management page's agent form, separate from "Approval policy." An approval dialog (Codex-native or this one) is never treated as having also checked workspace trust, account authorization, or session boundaries: those stay separate, independently-enforced checks.

### Continued (genuinely new capability, verified against the real protocol before building)

- **Agent-initiated delegation via a real dynamic tool** (ran `codex app-server generate-ts` and confirmed a genuine model-callable tool loop exists at the app-server JSON-RPC layer (not just CLI/TOML MCP config): `ServerRequest`'s `item/tool/call` method + `ThreadStartParams.dynamicTools`. Wired a `delegate_to_agent` tool (`codexAdapter.ts`'s `DELEGATE_TOOL_SPEC`, only advertised when a handler is actually configured) never claims a capability it would reject): the model can call it directly; `ChatViewProvider.handleAgentToolCall` resolves the calling agent/session via the same reverse-threadId lookup `requestApproval` already uses (never inferring from the currently-displayed conversation), runs `Orchestration.delegate` for real (permission re-evaluation + a second independent thread), and returns the delegated agent's response as the tool's result: this is the "delegation result routing" the tool-call's return value itself provides. Not regex-parsed free text.
- **Dynamic agent awareness in existing conversations** (verified `TurnStartParams.additionalContext` field (`AdditionalContextEntry{value, kind, name?}`, `kind:'application'` for this use) lets a thread's context be refreshed without recreating it. `codexAdapter.ts` now tracks the last-sent roster text per thread and only resends `additionalContext` on `turn/start` when the roster actually changed since that thread's last turn) never on every turn.

### Still explicitly open (flagged, not silently marked done)

- Persistent task lifecycle (status transitions, retries): delegation is still single-hop/synchronous, no async task-tracking need yet.
- The remaining permission layers from the originally-specified 7-layer delegation check (global/workspace/account/session/provider/task): still no configuration surface anywhere in this codebase; only the receiving-agent's own `delegationAuthorization` is real.
- Nothing in this pass is claimed live-provider-verified: the cwd fix, the dynamic tool, and the additionalContext refresh are all fixture/unit-tested only (130 passing, 1 gated-skip). See the F5 acceptance checklist below for what the user still needs to exercise live.

### Manual F5 acceptance checklist

_Superseded by "Consolidated F5 acceptance checklist" at the top of this file; kept below for its itemized detail._

Check off during the next F5 walkthrough: do not assume any of these pass from automated tests alone:

**Workspace/chat**

- [ ] Opening a real repo folder, an agent's first turn uses that repo's root (or its git root) as cwd, not "/".
- [ ] "Change" in the workspace bar lets you pick a different folder/root; it persists across messages in that conversation.
- [ ] With no folder open, Orpheus offers a "Use as workspace" folder picker instead of silently defaulting anywhere.
- [ ] Your submitted message appears immediately, before "Working…"/streaming starts.
- [ ] Cancelling or a failed turn still leaves your message visible, exactly once.

**History**

- [ ] Open, Rename, Delete, New conversation, Search, and Back all work via the history icon's list.

**Agent management**

- [ ] Create, Edit, Save, Cancel, Duplicate, Delete all work and refresh both the management page and the chat agent picker.

**Account management**

- [ ] Add account (sign-in), Rename, Reauthenticate, Disconnect all work.

**Chat**

- [ ] Send/Stop, agent/model/reasoning selection, and inline Approve/Deny on a real Codex approval request all work.
- [ ] `Orpheus: Delegate Task` (Command Palette or Settings) runs a real delegation end to end.
- [ ] Ask an agent to delegate a task to a teammate by name: confirm the model actually calls `delegate_to_agent` (not just producing text claiming it did) and the real response comes back.

## Claude takeover: conversation history, team awareness, independent threads, delegation

Continuing on top of the accepted management page/editor-toolbar icon/per-agent permissions/inline approvals milestone (preserved, unchanged below). This pass:

### Built this pass

- **In-webview conversation history** (replaces the QuickPick picker): `src/ui/relativeTime.ts` (pure relative-time formatting, unit-tested), `src/ui/historyState.ts` (pure title derivation/sort/search, unit-tested), `Session.title`/`SessionStore.rename`/`.remove` (new, mirrors `AccountStore.rename`/`AgentStore.remove`'s exact pattern), a new `view: 'chat'|'history'` + `sessions?` field on `ChatRenderState`, and a `#history-list` section in `chat.js`/`chat.css` with back/search/rename/delete: all reusing the existing `SessionStore`/`FileStorage` persistence, no second persistence mechanism. The `orpheus.history` command/icon is unchanged; its behavior now shows this list instead of a QuickPick.
- **Automatic team awareness** (new scope, no prior design decision existed anywhere in docs for this. Founded `src/context/context.ts`'s `buildAgentIntroduction(self, teammates)`: a short self-identity/role block plus (only when teammates exist) a compact roster of other **configured and currently-connected** agents and one line on the delegation convention. Injected **once per Codex thread** via `developerInstructions` on `thread/start`) never resent per turn (`Orchestration.runTurn` only computes it when `existingThreadRef` is `undefined`) (so it structurally can't become a repeated large-context injection. Always computed fresh from `AgentStore.list()`/`CodexAdapterRegistry.isConnected` at the moment a new thread starts, so renames/edits/deletes/disconnects are automatically reflected for every subsequent new thread with no caching/invalidation logic. "Currently executing" status is deliberately **not** part of this static text (it would go stale instantly and isn't useful baked into persisted instructions)) out of scope for this pass, flagged not forgotten.
- **Independent agent contexts (confirmed, not rebuilt.** `Session.providerThreadRefs`/`participatingAgentIds` were already keyed by `agentId`, so two agents on one account already got independent threads structurally; this pass added the missing test coverage (`tests/unit/orchestration/handlePrompt.test.ts`: two-agents-one-session independent threads, switching-agents-doesn't-reuse-another's-thread) rather than new production code. Account-level quota sharing (one `CodexAdapterRegistry`-cached process per account, shared by every agent on it) was already correct) confirmed, not rebuilt either.
- **Manual agent-to-agent delegation** (founded `src/permissions/permissions.ts` and implemented `Orchestration.delegate(sessionId, fromAlias, toAlias, taskDescription)`, matching the exact signature and request trace `docs/architecture.md` already specified (and never built) Phase 5 was entirely unchecked before this pass). Real orchestration, not a simulated persona: delegation is a literal second `submitPrompt` call against the receiving agent's own independent thread, routed through the same `runTurn` helper `handlePrompt` uses. `evaluateDelegatedAction(toAgent)` is honestly scoped to the **one** permission layer with a real config source today (the receiving agent's own `approvalPolicy` (`'never'` → allow; otherwise → ask)) the other six layers from the originally-specified 7-layer check (global/workspace/account/session/provider/task) have no configuration surface anywhere in this codebase yet; implementing them now would mean faking enforcement for settings that don't exist, so they're documented as not-yet-built rather than stubbed as silently-passing. The "ask" path reuses the **same** inline `pendingApprovals` UI built for Codex-native approvals (no second approval system) via a new `ChatViewProvider.requestDelegationApproval`. A new optional `SessionHistoryEntry.delegatedBy` field records provenance. The only loop-prevention needed in v1 is a self-delegation check: true chained/circular delegation is structurally impossible today since delegation is single-hop and UI-triggered only (no agent-initiated delegation exists yet); flagged as a future concern, not solved speculatively.
- **Delegation trigger UI**: a "Delegate" composer button opens a small inline form (target-agent select + task textarea) in `chat.js`/`chatWebviewHtml.ts`: deliberately manual/explicit, not NLP-parsed from free text, per "keep the initial implementation minimal."

### Explicitly NOT verified yet (fixture/unit-tested only)

- The in-webview history list's actual on-screen behavior (open/rename/delete/search/back, the relative-time client-side duplicate in `chat.js`): manual-F5-verified only, same as the rest of the webview layer.
- `buildAgentIntroduction`'s actual effect on a real Codex thread's behavior, never run against a live account; only the generated text's content is unit-tested.
- A real end-to-end delegation round trip against a live account, including the inline delegation-approval banner and the native-modal fallback.
- Everything above compiles, type-checks, lints, and passes 112 automated tests (1 gated real-provider test skipped, as always); see "Test results" below. None of this is claimed "live-provider-verified."

### Recommended next task

With the user present: F5, open a conversation, rename/delete a couple of test conversations to confirm the list UI, create two agents on the same account, confirm each gets its own introduction text (and that a second agent's intro mentions the first), then trigger a real delegation from one to the other and confirm the inline approval banner (if the receiving agent's policy isn't `never`) and the resulting history entries. After that: cross-provider delegation and the remaining global/workspace/account/session/provider permission layers are the next concrete triggers, not yet founded.

## Claude takeover: editor-toolbar icon, management page, inline approvals, per-agent permissions

Taking over from Codex, which built the sections below (chat UI, native approval modal, corrected RPC shapes: all preserved, still working per the user's own confirmed F5 walkthrough with a real account). This milestone adds:

### Built this pass

- **Editor-toolbar icon**: `orpheus.openChat` now carries `icon: media/orpheus-icon.png` (the real logo: editor-title icons render as-is, unlike the auto-recolored Secondary-Sidebar container icon) plus a new `menus["editor/title"]` entry (`group: navigation`, no `when`, visible in every editor). Secondary Side Bar stays the default chat location; VS Code's own placement persistence is unchanged.
- **Dedicated management editor-tab panel** (`src/ui/management/{managementProtocol,managementState,managementWebviewHtml,managementPanelProvider}.ts` + `media/management.{js,css}`): opens via `orpheus.manageAgents` or the repurposed `orpheus.configureAgent` command, using `vscode.window.createWebviewPanel` (an editor tab, not a sidebar view). Agents section: list, create, edit, duplicate, delete-with-confirmation, full form (alias, display name, role, account, model/reasoning-effort from the live `listModels()` catalog, custom instructions, permission mode, approval policy, network access toggle). Accounts section: list, sign in (new account), rename, reauthenticate, disconnect, agent count, quota (via `readQuota()` when connected). All CRUD delegates directly to `AgentStore`/`AccountStore`/`performSignIn`/`performReauthentication`/a shared disconnect helper: no reimplemented business logic in the webview layer.
- **Domain-module additions** (reused by both the management page and the existing commands): `AgentStore.update`/`remove`, `AccountStore.rename`, `signInFlow.performReauthentication`.
- **`performReauthentication`** (`signInFlow.ts`): re-runs SIWC sign-in for an _existing_ account. Verifies the newly authenticated identity's `subject` (JWT `sub`) matches the account's existing identity before touching anything (throws and leaves old credentials/account completely untouched on a mismatch (never silently swaps which ChatGPT account backs an Orpheus account). Validates the new tokens actually connect (a disposable probe `CodexAdapter`, isolated temp `codexHome`, immediately disposed) _before_ persisting) a failed probe also leaves old credentials untouched. Only then: save, disconnect the live adapter, reconnect.
- **Per-agent permission configuration, verified against the real protocol, not guessed**: ran `codex app-server generate-ts --experimental` against the pinned `0.177.4` binary and read the actual generated `SandboxPolicy`/`SandboxMode`/`AskForApproval`/`NetworkAccess` types before writing any of this (this caught a real mistake before it shipped: `AskForApproval`'s real values are `untrusted | on-request | {granular:{...}} | never` (**no `on-failure`**, which an earlier draft of this plan had guessed), and `workspaceWrite`'s `SandboxPolicy` object requires `writableRoots`/`excludeTmpdirEnvVar`/`excludeSlashTmp`, not just `networkAccess`. `Agent` gained `permissionMode?: 'readOnly'|'workspaceWrite'`, `approvalPolicy?: 'untrusted'|'on-request'|'never'`, `networkAccess?: boolean` (independent of permission mode) `workspaceWrite` never auto-enables network access). `PromptOptions` gained the same three fields. `codexAdapter.ts`'s `submitPrompt` derives `sandbox`/`sandboxPolicy`/`approvalPolicy` from these with today's exact hardcoded values as defaults (backward-compatible for agents saved before this field existed). No silent escalation on resume/switch: `Orchestration.handlePrompt` re-resolves the `Agent` fresh on every call, so an edited agent's current config is re-sent every turn, never carried forward stale.
- **Inline chat approvals, redesigned for correctness, not just convenience**: new pure `src/ui/approvalRegistry.ts` (`ApprovalRegistry` (no `vscode` import, independently unit-tested) tracks _multiple_ simultaneous pending approvals (never a single overwritable field), each tagged with `accountId`/`agentId`/`agentAlias`/`sessionId`/`threadId` resolved by scanning **all** sessions' thread refs (never inferring solely from the currently displayed conversation). `ChatViewProvider.requestApproval` tries the inline chat UI first, reveals the chat view, falls back to the pre-existing native modal if the webview can't be shown, and fails closed (denies) if neither can be shown) never hangs, never defaults to approve. Cleanup: cancelling a turn denies its pending approvals (`rejectAll` by `threadId`); disconnecting an account denies its pending approvals (`rejectApprovalsForAccount`); extension disposal denies everything (`rejectAllApprovals`). Duplicate/stale `resolveApproval` messages are silently ignored (`ApprovalRegistry.resolve` returns `false`, never throws). `CodexAdapterRegistry`'s factory now takes `accountId` so the approve callback knows which account issued a request without guessing.
- **Chat polish**: client-side `@mention` autocomplete in the composer (matches the pre-existing server-side `@alias ` parsing (no protocol change), a `provider` field on `AgentSummary`/`AgentDetail` (text badge, not a fake icon set) only one provider exists today), and history-rendering resilience for a deleted agent (already handled correctly by the existing `agent?.alias || 'Agent'` fallback in `chat.js`: confirmed, not re-implemented).
- `@types/vscode` bumped from `^1.90.0` to `^1.106.0` to match `engines.vscode` (was mismatched).

### Explicitly NOT verified yet (fixture/unit-tested only)

- The `workspaceWrite` sandbox mapping's exact runtime behavior: the _shape_ is verified against the real generated protocol types, but no live turn has actually run with `permissionMode: 'workspaceWrite'` against a real account yet.
- `performReauthentication`'s identity check and probe-before-persist ordering: unit-tested against fakes only; never run against a real second SIWC browser round trip.
- The inline approval UI's actual on-screen behavior, the native-modal fallback path, and the editor-toolbar icon's appearance: webview/DOM behavior, manual-F5-verified only, same as the rest of this project's UI layer.
- The management page's forms/CRUD flows end-to-end in a real Extension Development Host.

### Recommended next task

With the user present: F5, open the management page from the new editor-toolbar icon or `Orpheus: Manage Agents & Accounts`, create a second agent on an already-connected account with `permissionMode: workspaceWrite`, send a prompt that would trigger a real approval request, and confirm the inline banner appears, resolves correctly, and the native-modal fallback still works if the chat view is closed. After that: Phase 4 (independent provider threads per the two-alias-one-account case) and Phase 5 (manual delegation): per the user's explicit instruction not to indefinitely defer these.

## Takeover verification: 2026-12-13 (historical: Codex)

This section supersedes the historical handoff below. No commits or pushes were
made. The staged work present at takeover was preserved.

### Verified and corrected

- Read the required specifications, constitution, architecture, security and
  capability documents and inspected the recent commits and staged implementation.
- Baseline: compile/typecheck/lint/format passed; 41 tests passed and one live test
  was skipped. These passing fixtures did **not** prove provider compatibility.
- Generated the exact protocol with the installed `@openai/codex@0.177.4`
  (`app-server generate-ts`, output in `/private/tmp/orpheus-codex-protocol`).
  Corrected `result.thread.id`, structured turn input, `result.turn.id`,
  `item/agentMessage/delta`, turn-status handling, `initialized`, resume and
  cancellation. Streaming buffers are installed before turn submission so early
  notifications are retained. Agent instructions, model, reasoning and workspace
  are now forwarded. Default model/reasoning choices come from `model/list`.
- Corrected SIWC runtime configuration: the previous adapter merely exported
  `ACCESS_TOKEN` and could use ambient native authentication. It now selects the
  documented `openai_chatgpt_plan` Responses provider explicitly. Each account gets
  an isolated runtime home under extension storage. Inherited API keys are removed.
  The real adapter refuses to start without an isolated home.
- Native command/file approval requests are answered with their original RPC IDs,
  after a modal user decision. Dismissal denies. Permission-profile grants are
  denied; unknown requests return a protocol error. No unrestricted execution or
  session-wide grant is exposed. The user chose read-only sandboxing with
  on-request escalation. Workspace Trust gates execution and approval.
- User approved adding `jose@6.3.1` (MIT): ID-token signature, issuer, audience,
  expiry, subject and nonce validation; explicit plan-usage scope checking;
  issued-client-ID validation; stable per-installation host identity. Tokens stay
  in SecretStorage. The loopback listener rejects invalid state without consuming
  the valid attempt and closes on errors or a five-minute timeout. Expired tokens
  refresh before the next connection/turn, and the process restarts with the new
  token. Failed connect/disconnect races dispose the process.
- Chat UI: bottom composer; theme variables; original logo; attributed messages;
  native history/new-chat/settings title actions; persistent independent chats;
  agent picker and model/reasoning catalog pickers; submission guard; connection
  state; cancellation. Leading `@alias` addresses another configured agent.
- User approved raising minimum VS Code to **1.106** and using the supported
  `secondarySidebar` contribution. User moves are respected. `Orpheus: Open Chat`
  focuses the contributed view. The Activity Bar placeholder SVG was retained;
  the original color logo is displayed in the chat and extension manifest.
- Latest completed suite: **55 passing, one skipped** (56 total). This includes
  a CJS bundle binary-resolution regression and an **offline real-binary**
  initialization/account-read probe using an isolated home and invalid test token.
  No inference or ambient account was used. OAuth rejection tests use generated
  local signing keys; approval tests use the fixture process.
- Compile, typecheck, lint and formatting passed at that checkpoint. Packaging
  passed (~139.52 MB); final archive inspected for the Secondary Side Bar manifest,
  original logo, license notices and executable Codex binary. OAuth loopback tests
  need loopback access outside the execution sandbox.
- F5 launch/task configuration is valid and its compile task runs. An equivalent
  Extension Development Host was launched via the VS Code CLI. Host logs show
  Orpheus activation. `jose` triggers VS Code's navigator migration warning; no
  Orpheus activation failure was found. Debugger attachment/breakpoints have not
  been manually verified.

### Current interactive blocker and next actions

The user could not find the new sidebar icon. Asked them to run **Orpheus: Open
Chat** in the Development Host via Cmd+Shift+P. Await that result before declaring
UI/live authentication verified. The Secondary Side Bar may be collapsed or a
previous user layout may retain the view elsewhere.

1. Verify the view opens, complete explicit browser sign-in, configure an agent,
   select a model, and send a simple prompt.
2. Verify streaming, cancellation, a follow-up turn, and resume after reload.
3. Exercise an actual native approval with the user; fixture coverage alone is
   insufficient to claim runtime security experimentally verified.
4. Complete T026 before claiming Story 1 done. Continue Story 2 isolation/context
   evaluation and then the specified delegation tasks in dependency order.

**Still incomplete:** real OAuth/inference/approval walkthrough; token-refresh live
verification; reauthorization of a saved registration and remote session revocation;
US2 E2E and US3 delegation/context/permission policy. Disconnect still removes the
local account and its credentials; referenced agent records remain but are hidden
from the chat picker. The live test file is still a gated scaffold, not an
implemented real-provider test. Composition-root/webview automation remains absent.
Other-platform packaging is not verified. Do not mark any of these complete.

## Historical handoff from the previous development session

The sections below describe the state before takeover. In particular, placeholder
protocol methods and claims of end-to-end usability below are superseded above.

## Current state (as of this entry)

Orpheus is now usable end-to-end inside the F5 Extension Development Host: composition-root wiring in `extension.ts`, an Activity Bar chat webview, SIWC sign-in/disconnect commands, and an agent-configuration command are all built and wired together. `npm run typecheck && npm run lint && npm test` all pass (41 passing, 1 explicitly skipped). `npm run package` succeeds; `.vsix` contents inspected (139.49 MB; see "Test results"). F5 debugging is wired (`.vscode/launch.json`/`tasks.json`). See `tasks.md` checkboxes in `specs/001-orpheus-foundation/tasks.md` for granular status.

**Not yet verified**: the actual real-account walkthrough (sign in, configure an agent, send a prompt, see a streamed response, cancel, disconnect) requires the user's own interactive browser-based SIWC sign-in; see "External blockers" and "Recommended next task" below.

## Completed

- Discovery, specification, architecture, constitution, roadmap, PoC plan (`docs/`, `.specify/memory/constitution.md`, `specs/001-orpheus-foundation/{spec,plan,tasks}.md`).
- GitHub Spec Kit adopted (`specify init --here --integration claude --force --ignore-agent-tools`, pinned to v1.5.0).
- Toolchain: `package.json`, `tsconfig.json`, `eslint.config.js`, `.prettierrc.json`, `esbuild.js`, `.vscodeignore`, `.vscode/launch.json` + `.vscode/tasks.json` (F5 launches an Extension Development Host; `preLaunchTask` runs `npm run compile`).
- Provider-independent foundation: `src/storage`, `src/accounts`, `src/agents`, `src/sessions`, `src/providers/provider.contract.ts`, `src/extension.ts`.
- `Orchestration.handlePrompt`/`cancel`, unit-tested against an in-memory fake Codex adapter.
- **The real Codex provider adapter** (`src/providers/codex/{binaryResolver,jsonRpcClient,codexAdapter,codexAuth}.ts`) (Option A: `@openai/codex` (npm, pinned `0.177.4`) for platform-binary distribution, Orpheus's own NDJSON JSON-RPC client talking directly to `codex app-server`. See "Codex integration mechanism) resolved" below for the full story.
- `src/accounts/secretStore.types.ts` + `src/accounts/codexCredentialStore.ts`: Codex OAuth tokens live in VS Code `SecretStorage`, never in the plain-JSON `storage` module.
- Fake-process integration test tier: `tests/fixtures/codex/fakeAppServer.ts` + `tests/integration/providers-codex/{jsonRpcClient,codexAdapter}.test.ts`, exercising the real client/adapter code against realistic NDJSON traffic.
- Real-provider integration tier scaffolded and gated: `tests/integration/providers-codex/liveCodex.test.ts`, skipped unless `ORPHEUS_LIVE_CODEX=1`.
- Unit test of `activate()`/`deactivate()` (explicitly labeled as a unit test of those functions, not a VS Code Extension Host test): `tests/unit/extension/activation.test.ts`; required changing `extension.ts`'s `vscode` import to type-only so it runs without the real `vscode` module.
- Packaging verified: `npm run package` → `.vsix` extracted and inspected directly: native `codex` binary present at the exact path `binaryResolver.ts` resolves, executable bit intact, installation-path-agnostic.
- Documentation corrections after the Claude-deferral/tech-stack-acceptance decisions, and again after the Codex-integration-mechanism research (stale cross-provider/Claude references and outdated option counts fixed across `architecture.md`, `security.md`, `technical-feasibility.md`, `provider-capabilities.md`, `roadmap.md`, `spec.md`, `plan.md`, `tasks.md`).
- `.gitignore` split so `.claude/skills/` (shared Spec Kit scaffolding, reviewed) stays committed while `.claude/settings.local.json` and similar stay private.
- Root `AGENTS.md`/`CLAUDE.md` pointing to the constitution and this file.
- `package.json`'s `repository` field set to the actual `origin` remote (`https://github.com/ozgen/orpheus.git`): needed by `vsce package` to resolve README's relative links; confirmed with the user rather than invented.
- **Composition root** (`src/extension.ts`): wires `storage → accounts/agents/sessions → CodexAdapterRegistry → orchestration`, registers the Activity Bar webview view (`orpheus.chatView`) and three commands (`orpheus.signIn`, `orpheus.disconnectAccount`, `orpheus.configureAgent`). `vscode` is now a _value_ import here (not type-only): this file makes real `vscode.*` API calls, which is why it's no longer covered by a direct unit test (see "Testing strategy" below).
- **`src/providers/codex/codexAdapterRegistry.ts`** (new): caches one connected `CodexAdapter` per account (one spawned app-server process per account: account/session isolation), lazily connecting and de-duping concurrent `ensureConnected` calls for the same account. `Orchestration`'s `AdapterResolver` is synchronous, so callers (the webview handler, the sign-in command) must `await ensureConnected(accountId)` before anything reaches `Orchestration`.
- **`src/providers/codex/signInFlow.ts`** (new): `performSignIn`: runs the SIWC flow, saves tokens, creates the `Account`, connects the registry; rolls back (deletes tokens + account) if connecting fails after the account was created, and never creates an account at all if the OAuth step itself fails. Both `signIn` and `randomId` are injectable so this is unit-testable without a real OAuth round trip.
- **`src/ui/`** (new module): `chatProtocol.ts` (typed `HostMessage`/`WebviewMessage` shapes (the webview always re-renders from a full `ChatRenderState` snapshot the host posts; it never accumulates deltas itself), `chatState.ts` (pure `applyStreamEvent` reducer, no `vscode` import, unit-tested), `chatWebviewHtml.ts` (pure HTML-string builder, no `vscode` import) callers resolve webview URIs and pass plain strings in), `chatViewProvider.ts` (the `vscode.WebviewViewProvider` implementation: real `vscode` value import, glue only, not unit-tested; correctness here is the F5 manual-verification step's job).
- **`media/chat.js` / `media/chat.css`** (new, plain JS/CSS, not bundled): the webview's client-side half. Deliberately dumb: DOM rendering only, no state accumulation, no build step (the webview iframe can't `require`/import the `vscode` module at all, only `acquireVsCodeApi()`). Lives under `media/` (not `src/ui/media/`) specifically so it ships in the `.vsix` without needing a `.vscodeignore` change (`src/**` is already excluded there).
- **`media/orpheus-activitybar.svg`** (new): a minimal monochrome placeholder mark for the Activity Bar icon (VS Code recolors activity-bar icons via `currentColor`, so the existing full-color `orpheus-icon.png`/`orpheus-icon_v0.png` can't be reused directly (they'd render as a solid-color blob). This is a first-pass placeholder, not a final design decision) worth a human visual pass before release.
- **`THIRD_PARTY_LICENSES.md`** (new, repo root): reproduces the full Apache License 2.0 text and attributes `@openai/codex@0.177.4`, since that npm package ships no separate `LICENSE` file in its tarball (verified directly). `.vscodeignore` needed no change: it has no broad `*.md` exclude, so this file ships in the `.vsix` automatically (confirmed by inspection). Added to `.prettierignore` to keep the verbatim license text byte-identical.
- **`package.json` `contributes`**: added `viewsContainers.activitybar`, `views.orpheus` (the `orpheus.chatView` webview), and the three commands above. `activationEvents` intentionally left as `["onStartupFinished"]`: contributed commands/views activate implicitly on the targeted `engines.vscode` (`^1.90.0`), so no new activation events were needed.
- Agent configuration (`orpheus.configureAgent`) is a native `showQuickPick`/`showInputBox` wizard, not a webview form: kept the one webview's scope to exactly prompt/stream/cancel/history/errors as specified, and gets VS Code's native styling for free.

## Explicitly NOT done yet

- **No live round trip against a real Codex account.** `thread/start`, `turn/start`, `turn/interrupt`, `thread/resume`, `thread/compact/start`, and the approval-response RPC are implemented per docs prose and exercised only against the fake fixture server (never claim these "experimentally verified" until the real-provider test tier actually runs. Deliberately not probed live during development (would invoke the agent / consume real usage on the user's account)) see "Codex integration mechanism" below for what _was_ live-probed (read-only).
- The SIWC OAuth/PKCE sign-in flow (`codexAuth.ts`) is implemented and now wired to a real command (`orpheus.signIn`), but **still not yet exercised against a real browser round trip**: requires the user's own interactive sign-in. This is the single blocking step for every other "not yet verified" item below.
- **Token refresh is not wired.** `codexAuth.refreshTokens` exists but nothing calls it; an expired/invalid token currently surfaces as a connect-time error (shown in the webview's error banner), prompting manual re-sign-in. No expiry tracking or retry policy implemented: deliberate scope cut, not an oversight.
- **No cascade cleanup on account disconnect.** Disconnecting an account removes it from `AccountStore` and wipes its credentials, but any `Agent` records still pointing at that `accountId` are not deleted: they become unusable (the registry throws "no stored credentials" if selected). No UI currently filters these out of the `configureAgent`/chat agent pickers beyond what naturally happens when the account no longer appears in `accounts.list()`.
- **No native permission/approval UI.** `CodexAdapter.resolvePermissionRequest` exists (calling the unverified placeholder RPC `permission/respond`), but nothing in `codexAdapter`/`jsonRpcClient` currently listens for an _incoming_ permission-request notification from the app-server, so there is no live trigger to wire a UI prompt to yet. Building a UI for this now would mean inventing an unverified protocol shape; deferred until a live session reveals the real notification method name.
- **No model discovery wired.** `model/list` is mentioned in `codexAdapter.ts`'s comments as a live-verified-but-unexercised RPC; the agent-configuration wizard takes `model` as free text, not an enumerated choice.
- No `permissions/` or `context/` modules, not founded yet; `context` founds the moment a concrete trigger (independent threads, delegation, etc.) is actually hit during implementation, not before.
- Claude and Copilot adapters: Phase 2, out of scope for this MVP (Claude: resolved FR-008, deferred entirely; Copilot: pending GitHub ToS text review).
- Multi-platform packaging: only `darwin-arm64` (this dev machine) has been verified. Other platforms would need their own `npm install`+`vsce package --target` runs, not attempted.
- The Activity Bar SVG icon is a placeholder geometric mark, not a reviewed brand asset.
- Only one fixed session (`"default"`) exists per the chat view: multiple persistent/named sessions are a later increment (tasks.md Phase 4+).

## Testing strategy: a deliberate coverage change this milestone

`tests/unit/extension/activation.test.ts` (the direct `activate()`/`deactivate()` unit test) was **removed**, not just updated. Reason: `extension.ts` now makes real `vscode.commands.registerCommand`/`vscode.window.registerWebviewViewProvider` calls, which requires a _value_ import of `vscode` (`import * as vscode from 'vscode'`) at module scope. Node's `node:test` runner has no real or mocked `vscode` module on its resolution path, so merely _importing_ `extension.ts` now throws before any test body runs: there is no way to preserve a "unit test of activate/deactivate, not an Extension Host test" for this file without inventing new mocking infrastructure (a hand-written fake `vscode` module wired into Node's module resolution), which was deliberately not done to avoid overengineering a one-file test.

Coverage for the logic `extension.ts` now orchestrates was moved into the pieces it wires together, each already independently unit-tested without touching `vscode`: `CodexAdapterRegistry` (`tests/unit/providers-codex/codexAdapterRegistry.test.ts`), `performSignIn` (`tests/unit/providers-codex/signInFlow.test.ts`), and the webview's state reducer (`tests/unit/ui/chatState.test.ts`). `extension.ts`'s actual wiring (and all of `chatViewProvider.ts`/`chatWebviewHtml.ts`/`media/chat.js`/`media/chat.css`) is only exercised by the manual F5 walkthrough (see "Recommended next task"), not by `npm test`. This is a real, intentional reduction in automated coverage of the composition root itself, flagged here rather than silently absorbed.

## Architectural decisions made during implementation

- Toolchain: TypeScript, esbuild (bundler), ESLint + Prettier, `@vscode/vsce` (packaging), Node's built-in `node:test`/`node:assert` via `--experimental-strip-types` (no test-framework dependency). Target **Node 22 LTS** for `engines.node`: nothing in this toolchain requires more than 22.6+.
- `providers/provider.contract.ts` is provider-agnostic and was built before any real adapter existed: the seam that let `orchestration` be implemented and tested independently of the transport decision.
- **Node's `--experimental-strip-types` does not support TypeScript constructor parameter properties**: type-_stripping_, not a real transform. All classes in `src/` use explicit field declarations + constructor-body assignment instead.
- Relative imports in `src/`/`tests/` carry explicit `.ts` extensions, required by Node's native TS support (`tsconfig.json`'s `allowImportingTsExtensions` + `moduleResolution: bundler`).
- `package.json` intentionally does NOT set `"type": "module"`: would break `esbuild.js`/`eslint.config.js`'s `require()` calls and risk the bundled CJS `dist/extension.js` being misinterpreted. The cosmetic `MODULE_TYPELESS_PACKAGE_JSON` test-run warning is expected and harmless.
- `extension.ts` imports `vscode` as `import type * as vscode` (type-only): keeps the file unit-testable without the real `vscode` module; revisit once real API calls (not just type annotations) are needed.
- `npm audit` reports 8 moderate, dev-only transitive vulnerabilities (`@vscode/vsce`'s `cheerio` chain; `esbuild`'s dev-server CORS issue, which we never expose). Not force-fixed to avoid an unplanned breaking esbuild bump.
- `CodexAdapter`'s constructor takes an injectable `resolveProcessSpec` (defaults to the real binary; tests inject the fake fixture's `{command, args}`): the seam that lets the real `jsonRpcClient`/`codexAdapter` code be integration-tested without a live binary.

## Codex integration mechanism: resolved (Option A)

Full comparison in `docs/technical-feasibility.md` §"Codex integration mechanism" (five options, A to E) and `docs/architecture.md`. Summary of what happened and why:

1. First evaluated reusing the user's already-installed, already-authenticated Codex VS Code extension directly: **not officially supported** (no exported API, no URI handler, no documented session-sharing mechanism).
2. Investigated a direct-Responses-API path (bypassing any Codex binary): technically works for raw inference, but has no persistence, no quota API, and critically **no sandboxing/file-editing/shell-execution/approval system**, meaning Orpheus would have to build the entire agentic loop itself. Ruled out as a default.
3. Compared `@openai/codex-sdk` against raw app-server by reading the SDK's **actual shipped `.d.ts`** (not docs prose): confirmed it is a materially thinner wrapper: no interactive approval callback, no account-level quota read, no compaction control, no model/reasoning discovery method, no first-class SIWC auth option.
4. **Selected Option A**: depend on `@openai/codex` (not `@openai/codex-sdk`) purely for its npm `optionalDependencies`-based platform-binary distribution, and have Orpheus's own code speak app-server's JSON-RPC protocol directly: full capability parity, no global CLI, no custom downloader.
5. Built it, and **live-probed the real installed binary read-only** (`initialize`, `account/read`, `account/rateLimits/read`, `model/list` (explicitly never `thread/start`+`turn/start`, which would invoke the agent) to get real response shapes instead of guessing from docs prose. This caught a real error: `account/rateLimits/read`'s actual shape (`rateLimits.primary.usedPercent`/`windowDurationMins`/`resetsAt`) does not match the earlier docs-prose-derived guess (`used`/`limit`/`remainingPercent`)) corrected in `provider.contract.ts` and `docs/provider-capabilities.md` §2a/2b.
6. **Important side-finding, flagged to the user and confirmed before proceeding**: this dev machine already has an ambient authenticated ChatGPT Plus session at `~/.codex` (likely shared with the installed VS Code extension's own config). Orpheus's `codexAuth.ts` deliberately does **not** rely on this: it implements its own SIWC OAuth/PKCE flow for explicit account isolation, per the user's explicit choice.

## Test results

- `npm run typecheck`: clean.
- `npm run lint`: clean.
- `npm run format:check`: clean.
- `npm test` (**41 passing, 1 skipped** (the gated live-provider test). Breakdown: `agents` (4), `sessions` (2), `orchestration`/fake (3), `providers-codex/binaryResolver` (6), `providers-codex/codexCredentialStore` (4), `providers-codex/codexAdapterRegistry` (5, new), `providers-codex/signInFlow` (3, new), `ui/chatState` (4, new), `providers-codex` fake-process integration) `jsonRpcClient` (4) + `codexAdapter` (6), `providers-codex/liveCodex` (1, skipped). The prior `extension` activation unit test (2 tests) was removed this milestone; see "Testing strategy" above.
- `npm run compile` (succeeds (one pre-existing, harmless esbuild warning: `import.meta` is empty in the CJS bundle for `binaryResolver.ts`'s `createRequire(import.meta.url)` call) not introduced this milestone, not a runtime issue since the real extension host always provides a real `import.meta.url` at the point that line actually runs).
- `npm run package` (succeeds; `.vsix` contents inspected directly. Confirms `THIRD_PARTY_LICENSES.md`, `media/chat.js`, `media/chat.css`, and `media/orpheus-activitybar.svg` are all included, and the native Codex binary is still present at its resolved path. **Package size: 139.49 MB** (61 files)) effectively unchanged from the prior ~139 MB measurement, since the native Codex binary dominates size; the new UI assets added only a few KB. Not optimized: tracked as an open item, not addressed this milestone.
- Real-provider tier: **0 of the documented-only RPCs verified live.** Only the four read-only handshake RPCs (`initialize`, `account/read`, `account/rateLimits/read`, `model/list`) were live-probed in a prior milestone, with the user's explicit sign-off on scope (read-only, no `thread/start`+`turn/start`). This milestone adds the UI/commands to reach those RPCs for real, but does not itself exercise them live.

## External blockers

- **The actual F5 walkthrough with a real account** (sign in via `orpheus.signIn`, configure an agent, send a prompt, see a streamed response, cancel, disconnect) requires the user's own interactive SIWC browser sign-in. This is the next step and cannot be simulated or scripted.
- Real-provider testing of `thread/start`/`turn/start`/`turn/interrupt`/`thread/resume`/`thread/compact/start`/approval-response requires that same live sign-in (or explicit approval to use the ambient `~/.codex` session, which was declined in favor of explicit isolation), not scheduled yet.
- GitHub's Generative AI Services Terms / Marketplace Terms of Use text could not be retrieved during discovery research (404s): gates Phase 2 Copilot work, not current work.
- Multi-platform `.vsix` packaging (5 of 6 platform binaries) untested: only `darwin-arm64` verified on this machine.

## Recommended next task

**With the user present**: press F5, open the Extension Development Host, confirm the Orpheus Activity Bar icon appears, run `Orpheus: Sign in with ChatGPT` and complete the real browser-based SIWC sign-in, run `Orpheus: Configure Agent` to create an agent against that account, then send a prompt from the chat view and confirm a real streamed response, cancellation, and disconnect all work. This is the first opportunity to upgrade `thread/start`/`turn/start`/`turn/interrupt`/`thread/resume`/`permission/respond`'s method names from "documented-prose-derived" to "experimentally verified" (or to catch and fix a wrong one, the same way `account/rateLimits/read`'s shape was corrected earlier). After that: wire token refresh, cascade-cleanup on disconnect, and (if a real approval request is observed during the live test) the permission-request UI hook.
