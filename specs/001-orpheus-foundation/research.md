# Foundation research

Provider evidence and historical proposals consolidated from the original investigations.
Current requirements are in spec.md; accepted implementation decisions are in plan.md.
Historical proposals below do not authorize implementation. Later findings supersede earlier claims.

## Decision status

- Accepted targeted correction (2026-12-20): fix Copilot runtime selection in the F5 host. Its inspector reports Linux x64 / Node 24.22.3 / Electron 43.8.13 without `process.report` libc data. Pinned SDK 2.0.14 interprets missing `glibcVersionRuntime` as musl (`dist/runtimeArtifacts.js`), selects `@microsoft/copilot-sdk-linuxmusl-x64`, and fails with the reported destroyed-stream error on Ubuntu/glibc. Removing `process.report` in an isolated, unauthenticated SDK startup reproduces the exact message; ordinary Node and a clean VS Code test host succeed. Explicitly select the same installed SDK runtime using `detect-libc@2.1.2`, already installed and used by official `@github/copilot@1.0.127`. Declare that Apache-2.0 dependency directly, preserve explicit `COPILOT_CLI_PATH`, and retain independent account homes, native authentication and existing permissions. Unknown Linux libc must produce a clear error. The bundled adapter regression starts the real runtime without `process.report` and reproduces the exact stream error when the explicit selector is removed. Native auto-login is disabled for this test; explicit runtime overrides and all eight supported platform/architecture combinations are covered. A clean VS Code 1.150.0 test host also starts the pinned SDK before the fix, while the actual F5 host exposes no libc report data. A subsequent optional inspector-based startup probe did not return a result and is not acceptance evidence. No runtime redistribution, credential reuse, authentication or inference was performed. Fresh interactive sign-in remains open after reloading the compiled extension.

- Accepted (2026-12-20): restore native Codex login and chat with the existing credential isolation. A real `0.177.4` binary driven by synthetic credentials and a loopback TLS backend reproduces T079's exact workspace-requirements error when thread configuration defines custom profiles without a retained default. Adding `default_permissions` beside those profiles permits native streamed turns. The production-adapter regression verifies restart/resume and a real sandboxed tool reading an allowed file while receiving a credential-file permission denial; removing only the selection reproduces the error. The [runtime reload](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/app-server/src/config_manager.rs) rebuilds session layers without the original typed overrides; its [configuration loader](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/core/src/config/mod.rs) rejects a custom catalog without a default. T079's claim that isolation requires redesign is superseded by this targeted correction. Keep independent homes, deny maps, native user/workspace checks, approval gates and existing SIWC behavior. No ambient credentials, real authentication or live inference are used for offline verification. Fresh browser/F5 and native platform acceptance remain separate checks.
- Accepted: four existing provider adapters, native authentication boundaries and provider-specific permission ceilings.
- Rejected and reverted: global extension-host ownership and activation blocking. Old ownership records are inert.
- Deferred: conversation-level coordination implementation, broader discovery visibility, additional providers and orchestration.
- Spike only: transient socket metadata mutex; eight macOS tests passed. Windows/Ubuntu and SecretStorage consistency remain unverified. No database or migration approved.

## Cross-platform CI stabilization

Windows sandbox follow-up, 2026-12-20: [run 50689924204](https://github.com/ozgen/orpheus/actions/runs/50689924204), head `e316e1ad48f5925c3b16b81a79f80429d7358c04`, passes macOS and Ubuntu. Windows completes 572 tests with 570 passed, one failed and one live-provider skip. Only the native filesystem boundary test fails, with `CreateProcessWithLogonW failed: 1326`; the new native routing and Copilot startup regressions pass. Pinned Codex uses fixed [machine-wide user names](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/windows-sandbox-rs/src/setup.rs#L54), [resets their passwords and saves per-home credentials](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/windows-sandbox-rs/src/setup_provisioning/sandbox_users.rs#L86), and [locks setup only](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/windows-sandbox-rs/src/setup_mutex.rs). Separate test-file workers can therefore reset a sandbox account after another home caches its credentials and before its command logs on. Accepted fixture correction: consolidate the native routing case into `codexProtocol.test.ts`, keeping all Windows setup/execution tests sequential in one worker. Retain every test and permission assertion; do not retry failed logons, skip Windows, relax sandbox policy or serialize unrelated files. Linux x64 / Node 24.24.0 verification: 67 discovered files, all 572 tests retained, 571 passed and one existing live-provider skip. Typecheck, lint, formatting and compile passed. This does not close the required hosted Windows rerun.

Accepted targeted corrections, 2026-12-20. Sources: [PR workflow run](https://github.com/ozgen/orpheus/actions/runs/50678075761), [same-commit push run](https://github.com/ozgen/orpheus/actions/runs/50678070974), and [earlier formatting failure](https://github.com/ozgen/orpheus/actions/runs/50677868162). Head: `ebe3358183d47ed205c83f5b9c9b562238737690`.

| Platform                          | Observed failure and classification                                                                                                                                                                                                                                                                                                                                                             | Correction / verification limit                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Windows Server 2025, Node 24.24.0 | All six `mcpBridge.test.ts` cases each timed out after 60 seconds; the step expired after 10 minutes. Fixtures passed filesystem socket paths to Windows instead of named pipes. Two `mcpServerHost.test.ts` cleanup cases treated pipes as directories; the first leaked its listener on assertion failure.                                                                                    | Native named pipes, awaited token/data/close events, platform signal assertions and cleanup hooks. Verify endpoint removal/rotation through pipe connections on Windows.                                                                                                                                                                                                                                                                                                                                                                                              |
| Windows executable/path fixtures  | Logs also identify six Claude registry cases, two Claude executable-resolution cases, bundled activation, Codex binary resolution, explicit-cwd propagation, three native Codex protocol cases and real SIWC initialization. POSIX shebang scripts, missing `.exe` names, native separators/canonical paths and unawaited native-process deletion are confirmed fixture defects in these paths. | Run fixture scripts through Node in the existing VM harness; use native executable names/path assertions and await native shutdown. Enable the previously skipped Antigravity lifecycle and descendant-tree checks. Directory symlinks specify their type. Correct the application's workspace-label separator. Native Windows rerun is still required.                                                                                                                                                                                                               |
| Windows timing cases              | `offline Claude truncated` failed in the PR run; queued steering and unrelated-agent cancellation failed in the push run. The timeout prevented end-of-suite error stacks.                                                                                                                                                                                                                      | A deterministic regression reproduces Claude's real exit-before-close shutdown defect against the original code and passes with the fix. Steering waits for fixture readiness instead of a fixed polling budget; cancellation rejection is observed before cancellation. Exact attribution of the old failures remains unverified until the hosted rerun.                                                                                                                                                                                                             |
| macOS 26.7.3 arm64, Node 24.24.0  | `pinned runtime enforces experimentalApi=true for dynamic tool registration` failed with `ENOTEMPTY` removing the runtime `.tmp` directory. The identical PR commit passed in another run.                                                                                                                                                                                                      | Fixture deletion raced the still-running child after synchronous `dispose()`. Await existing `close()`/`shutdown()` APIs. Local host: macOS 27.0 arm64, originally Node 25.4.0; verification uses the exact hosted Node 24.24.0 version.                                                                                                                                                                                                                                                                                                                              |
| Ubuntu 26.04.1 x64, Node 24.24.0  | Coverage test step exited 1; Codecov and packaging were skipped. LCOV was the only reporter, so the logs contain no failing-test details.                                                                                                                                                                                                                                                       | Ordinary Linux reproduction identifies `pinned native conversation profile reads its directory and denies an unrelated repository`: `bwrap: execvp .../codex: No such file or directory`. Its minimal filesystem policy hid Codex's own sandbox helper. Permit only the helper and portable reader files in this fixture; retain the unrelated-repository denial. The reader uses an empty in-scope OpenSSL configuration. No application permission policy was relaxed. This reproduction is evidence of a fixture defect, not proof of every hosted Ubuntu failure. |

Node coverage instrumentation and LCOV generation both succeed locally on macOS and Linux. TAP now prints individual failures immediately alongside LCOV; a separate CI check rejects missing/malformed source coverage. Only the Codecov upload has `continue-on-error` and a three-minute timeout; failed tests and reports remain fatal. The action also explicitly sets its documented [`fail_ci_if_error: false`](https://github.com/codecov/codecov-action/blob/v7/action.yml). No observed run reached authentication/upload, so no Codecov service or token failure is claimed.

Verification: Node 24.24.0 / npm 11.21.3; `npm ci`, lint, whole-tree format, typecheck, compile, `npm test`, `npm run test:cov`, `npm run package` and actionlint 1.7.12. Ordinary/coverage suites: 550 tests, 547 passed, three existing skips; independent recursive enumeration matches all 64 discovered files. A temporary two-file suite verifies discovery across unit/integration paths containing spaces/Unicode, immediate failure diagnostics, LCOV generation and exit status 1 on test failure. No force-exit, new dependency or platform exclusion was added. Linux ran in Debian bullseye arm64 with nested namespaces permitted for the real sandbox; initial default-container namespace denial was an environment limitation, not an application workaround or hosted acceptance.

Release review: [current runner labels](https://github.com/actions/runner-images#available-images) support the six selected native targets. Tests share `scripts/test.mjs`, Node 24 and existing timeouts. Prepare validates main/tag/target inputs; native packaging validates version, the matching Codex binary, exclusion of other platform binaries and license; publication retains OIDC, target-specific failure accounting and a fatal final failed-target check. Three ShellCheck SC2129 findings were corrected by grouping output redirects. Input rejection, all/single/deduplicated target selection, partial-publish accounting and final failure were exercised with publication stubbed. Real darwin-arm64 packaging with vsce 4.1.1 and the existing VSIX validator passed. The repository's vsce 3.9.2 package command and release-pinned 4.1.1 are intentionally distinct: [Trusted Publishing requires vsce 4+](https://code.visualstudio.com/api/working-with-extensions/publishing-extension#publish-with-github-actions-and-trusted-publishing). No release, tag, commit, push or live publication occurred.

GitHub API configuration check: `production` exists with a custom deployment policy permitting branch `main`; no repository `CODECOV_TOKEN` secret is configured. This does not establish a tokenless-upload failure, because no observed run reached Codecov. Marketplace Trusted Publishing configuration was not accessed.

Open: hosted Windows full-suite completion (including the old failures without stacks), hosted Ubuntu failure attribution after readable output, Codecov upload/authentication, the other five native packages and real OIDC publishing. All remain acceptance work; local/container or stub results do not close them.

Follow-up evidence, 2026-12-20: at head `25e32e01d4204034c884889922178f3e520aba51`, [PR CI](https://github.com/ozgen/orpheus/actions/runs/50680831715) and [push CI](https://github.com/ozgen/orpheus/actions/runs/50680830103) pass on Ubuntu/macOS. Windows completes all 550 tests: 542 passed/five failed and 544 passed/three failed respectively, with three existing skips. Both fail Claude's truncated frame and two native Codex protocol cases. The PR run also reports a session JSON replacement `EPERM` during isolated cancellation and a concurrent UI execution timeout.

Accepted targeted corrections: validate Claude's truncated trailing frame at process closure, avoiding a signal after stdout EOF while Windows has not yet delivered process exit; genuine cancellation failures still reject. Retry only Windows replacement sharing errors (`EPERM`, `EACCES`, `EBUSY`), at 50 ms intervals for at most one second, retaining atomic rename and temporary-file cleanup. Persistent and unrelated failures remain fatal; the destination is never deleted. The native Codex fixtures now select `windows.sandbox="elevated"` and await successful `windowsSandbox/setupStart` completion. The pinned runtime's [command parameters](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/app-server-protocol/schema/typescript/v2/CommandExecParams.ts) do not accept `permissionProfile`; remove that ignored field and retain the configured default permission profile. An unconfigured Windows sandbox had allowed the negative read probe to succeed. The [official sandbox documentation](https://learn.chatgpt.com/docs/windows/windows-sandbox) confirms that unelevated mode cannot enforce denied reads; [setup API](https://learn.chatgpt.com/docs/app-server#windows-sandbox-setup-windowssandboxsetupstart). No application permission policy changed.

Follow-up local verification: Linux x64, Node 24.24.0; 65 files, 554 tests passed, three existing skips. Seven new regressions cover truncated-output closure, transient replacement failures, bounded permanent failure, unrelated errors and unchanged Unix failure handling; five fail against the original implementation. Lint, whole-tree formatting, typecheck, compile and VSIX packaging passed. Provider/IPC tests require execution outside the outer development sandbox; no authentication or inference was used. Hosted Windows verification remains pending.

The [next hosted run](https://github.com/ozgen/orpheus/actions/runs/50683483324), head `a44d223`, confirms all Claude/storage tests pass; Windows has only two native protocol failures (552 passed, three skipped). The pinned elevated sandbox also rejects minimal-read profiles: its [validator](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/windows-sandbox-rs/src/resolved_permissions.rs) requires effective root-read access and supports explicit denied subtrees. Accepted fixture correction: verify minimal-read thread creation fails closed on Windows, then retain both allowed-file and denied-repository command assertions using the supported root-read/explicit-deny policy. The dynamic-tool-only smoke test uses a named read-only protocol profile. This does not establish Windows conversation-only isolation or relax the application's minimal-read profile. macOS additionally reports `ENOTEMPTY` inside `.tmp/plugins-clone-*/.git/hooks` after app-server closure; disable the runtime's unrelated `features.plugins` in these offline protocol tests so a background clone cannot outlive fixture cleanup. Ubuntu passes. Adjusted protocol cases, lint and typecheck pass locally; hosted verification is pending.

At `f16e960`, [hosted PR CI](https://github.com/ozgen/orpheus/actions/runs/50683883188) passes macOS and Ubuntu. Windows passes 553 tests, with three existing skips and one failure: the private-file probe is correctly denied with `EPERM`, but Windows surfaces this as JSON-RPC `-32603` (`sandbox denied exec error`) instead of a normal nonzero command result. The uncommitted fixture correction requires that precise Windows error, exit status 1, empty stdout and the expected denied-file path; Unix retains its exit-code/empty-stdout assertions. No assertions are skipped and no production permissions change. Further commits/pushes are stopped at the user's request; hosted validation of this final assertion remains pending.

<a id="public-preview-p0"></a>

## Public preview p0

Historical source: `docs/public-preview-p0.md`. Preserve its dates and verification limits.

### Public preview P0: ownership and credential filtering

**Historical P0 report:** the global ownership gate and its provider lifecycle
integration were selectively reverted on 2026-12-20 to restore working F5 behavior.
Old ownership records are ignored without deletion. Credential filters, the Add
account label and diagnostic findings remain. See [current restoration results](../../DEVELOPMENT.md).
The behavior and acceptance checklist below describe the rejected implementation,
not current production safeguards. Coordination work is stopped; multi-window
recovery, persistence, revocation and repository-write races remain unresolved.

#### Ownership boundary

Activation acquires a filesystem reservation before recovery or construction of
stores/provider registries. A second host registers only inactive UI/commands. It
cannot recover tasks, refresh accounts, authenticate, claim queues or mutate grants.
The existing single-instance serialization, admission revalidation, revocation and
repository writer map therefore remain within one active composition root.

Reservations use atomic directory creation and append-only generations. A generation
is reusable only through its clean-release marker. Release drains pending file/secret
writes and fences later callbacks. An old release never deletes a successor's lock.
PID and random token are diagnostic metadata, not recovery authority.

An unclean generation blocks the entire boot epoch. macOS uses the native kernel
boot-session UUID; Ubuntu uses the kernel boot ID; Windows queries native OS
LastBootUpTime in UTC through system PowerShell/CIM. There is no timeout takeover,
PID liveness test, heartbeat expiry, lock-deletion command or credential inspection.
Failure to establish native ownership leaves the window inactive.

#### Graceful cleanup correction

The original irreversible `providerStarted()` flag was too broad: executable
selection, status, quota and login set it without regard to process completion.
It also hid that disposal was fire-and-forget. It is now replaced by tracked async
provider operations and awaited resource cleanup.

Deactivation fences new work, cancels pending operations/approvals/authentication,
waits for admitted operations, shuts down registries/adapters/MCP and drains file/
secret writes. Short-lived command failures do not themselves poison ownership.
Native terminal login waits for VS Code's terminal-close event. Completed native
status/quota/login checks can release ownership normally; no OS restart is required.
Adapter references remain available for cleanup even after registry disconnection
or failed initialization. Cleanup failures are retained and cannot be hidden by
calling shutdown again. Failed cleanup does not prevent other cleanup attempts.

The existing Antigravity process cleanup was extracted into a small shared helper,
not a process supervisor. Codex and Claude use owned POSIX process groups; cleanup
awaits process close. Windows uses native tree termination while the parent remains
available; an already-exited parent or failed tree termination is treated as
uncertain. Copilot retains its SDK stop and MCP shutdown promises. These mechanisms
do not claim an OS sandbox or permission enforcement beyond existing provider gates.

**Crash safeguard retained:** unexpected host termination writes no clean marker.
Unfinished or rejected cleanup also cannot release ownership. A verified OS restart
is still required for these cases; PID reuse and elapsed time never authorize takeover.
Previously retained generations from the initial implementation are not silently
cleared by this fix. Do not delete reservation files to bypass the safeguard.

This scope does not coordinate distinct storage directories, VS Code profiles,
remote hosts or external tools. Writer reservations are not an OS sandbox.

#### Credential environments

Codex and Claude filter ambient credential/backend/directory overrides without
case-sensitive gaps. Copilot reuses its provider-local filter for device login and
SDK inference. Windows collapses duplicate environment key names, including PATH.
Native HOME, OS profile and D-Bus/session variables remain. Explicit account paths
and credentials are applied after filtering. Claude login uses `strictEnv` and the
same filtered native environment; terminal inheritance cannot restore removed keys.
Antigravity's existing allowlist, native authentication, entitlement and billing
policy are unchanged. No credential contents were accessed or copied.

#### Verification

Positive regressions cover real simultaneous claim processes, killed owners,
surviving fixture descendants, PID metadata reuse, stale release, in-flight writes,
inactive composition-root behavior, history preservation, one queue claim,
concurrent grant/revocation and all three OS environment branches. The fixture
processes perform no provider authentication, inference or repository writes.

Review verification: the complete offline suite passed with 537 tests and three
existing skips (live Codex and two disabled native-account tests). After the final
shutdown-order correction, 93 focused provider/activation/ownership tests passed. Compile, typecheck, lint and changed-file formatting checks are recorded in
DEVELOPMENT. Whole-tree formatting retains the feasibility-document warning.

Native macOS boot identity and subprocess behavior were exercised. Changed boot
identity is injected in recovery tests; an actual reboot was not performed. Windows
and Ubuntu live behavior, including native boot-query stability across clock/timezone
changes and OS restart, remains outstanding. Do not equate injected-platform tests
with native platform acceptance.

#### Precise F5 acceptance

Close hosts running pre-P0 code before testing; old versions do not honor this
reservation. Use the same VS Code profile/global-storage directory in both hosts. Keep existing
accounts and authentication. Do not delete ownership files or enable paid fallback.

1. Start two F5 hosts together. Exactly one shows the normal interface. The other
   shows the inactive explanation. In the inactive host try chat, Management,
   sign-in, history and delegation commands: each explains inactivity, with no
   auth terminal, provider startup, metadata update or task recovery.
2. Close the active host normally, including an ordinary F5 stop/restart or
   extension-host reload. Reload the inactive host: it becomes active. Repeating an old dispose/release must not
   unlock or overwrite this new owner. Confirm stored history is retained.
3. Run a permitted task in the active host, then open a second host. The task
   remains running, its queue is not paused and no plan is marked interrupted by
   the second activation. Only the active host may submit or claim queued work.
4. From the active host exercise two independent read-only agents and the existing
   same-repository writer-conflict scenario. Do not widen any provider permission
   mode to make delegation pass. Verify the second host cannot start another writer.
5. In an already authorized delegation scenario, revoke the directed grant in the
   active host while its child runs. Verify cancellation and subsequent refusal/
   renewed approval. Try a simultaneous different grant update: revocation persists.
6. Refresh account status and quota; close normally and reload in the same boot.
   Repeat after native authentication, waiting for the terminal to close, and after
   a normal provider turn/cancellation. Each must release when cleanup completes.
   A failed executable lookup or initialization with no surviving runtime must also
   permit reload. No additional authentication or OS restart should be requested.
   Inject a cleanup rejection or leave cleanup genuinely unfinished in a fixture:
   verify the generation remains reserved and no successor starts. Do not bypass
   the failure by retrying disposal or removing a lock.
7. Force-stop a development host only in a disposable test profile/workspace.
   Reopening in the same OS boot must remain inactive, including while a fixture
   descendant survives. Restart the OS; reopen one host. It acquires a new boot
   generation, recovers interrupted work and never silently replays queued tasks.
8. Check ordinary native status/chat using only existing authorized subscription
   settings. On Windows, use synthetic mixed-case credential variables in an
   isolated fixture terminal; confirm none reaches the fixture runtime, exactly
   one PATH is retained and the intended native account directory is used. Do not
   test fallback by supplying a real API key or inducing paid usage.

Repeat native acceptance on macOS, Ubuntu and Windows. Record platform/runtime,
results and any retained-owner reason. Existing open provider F5 checks remain open.

<a id="antigravity-acp-poc"></a>

## Antigravity acp poc

Historical source: `docs/antigravity-acp-poc.md`. Preserve its dates and verification limits.

### Antigravity ACP proof of concept

Updated: 2026-12-17. **Scoped macOS PoC passed; the authorized permanent
integration now enables only the restricted conversation profile below.** Original feasibility findings and existing
capability-table changes are preserved in [Claude's report](research.md#antigravity-feasibility).
Implementation scope: [integration plan](research.md#antigravity-integration-plan).

#### Security continuation and production adapter

The results below this section record the earlier scoped PoC. Further native
1.5.32 tests found that strict process-only overrides before `acp` did not gate a
file read. Native CLI preference deny rules blocked `read_file` and `command`,
but `search_web` still executed without a permission RPC. Those controls alone
cannot establish Orpheus's offline/read-only ceilings. The failing file-read
assertion is retained in the experiment; it must not be reported as a pass.

The supported native custom-agent mechanism resolved the narrower profile:
`mainAgent: true`, `subagent: false`, `excludeDefaultComponents: true`, empty
`tools` and customization dependencies, selected by `--agent` with
`--include-default-customizations=false`. Native file, terminal, web, MCP and
subagent tools were unavailable in live requests. Internal `manage_task`
bookkeeping remains. This verifies tool removal, not OS-level network or
filesystem sandboxing.

Production writes only Orpheus-owned execution settings under
`~/.gemini/orpheus-<storage-hash>/cli/settings.json` and the main-agent definition
inside an Orpheus-owned conversation directory. `--app-data-dir` and
`--cli_dir_name` select those settings while retaining normal HOME and native
Google authentication. This is not a credential namespace. Existing native
settings and credential contents are not read or modified. Nonempty global
hooks/MCP/agent configuration or global agent/plugin directories block this
profile without changing their contents.

Owned settings disable AI credit overages (`useG1Credits: false`) and direct API
model-provider selection. The supported settings file demonstrably enforced
native deny rules in the same runtime; the failed process-only ACP override is
not used as the production billing boundary. Fresh Google OAuth, unchanged
identity, CLI 1.5.32, positive validated quota and Starter `free-tier` ACP metadata
are required before each inference path. A changed policy or unexpected tool
blocks execution. Native slash commands, tuning and broader permissions are
rejected; all unexpected approval requests are cancelled. Production does not
connect MCP or permit delegation.

The production adapter, using the official SDK and existing provider contract,
passed a separate live macOS run: concurrent streamed replies with two native
session IDs, independent markers, denied tool availability, cancellation after
a text chunk with native acknowledgement, process restart/history recovery and
eight context notifications. Weekly quota changed from 92.76319742202759% to
91.56799912452698%. Authentication persisted; the runtime and saved settings were
not modified. No API billing or additional credits were enabled.

Quota exhaustion and expired-auth admission have regression coverage with
fixtures. Actual quota exhaustion was not forced, and paid Google One tiers
were not live-tested. These results establish the restricted Starter profile,
not every plan/configuration. Windows/Ubuntu live verification is outstanding.

Final production verification: **504 tests passed, three skipped**. The skips
are the gated live Codex test and two existing disabled native Codex auth cases.
Typecheck, lint, build, changed-file formatting and diff checks passed. Eight
isolated experiment regressions also passed. The sandboxed full run could not
use local sockets/native processes; the permitted full run passed. The preserved
original feasibility report still has formatting warnings. A real VS Code
visual/authentication walkthrough was not run.

Sources: Google's [custom agents](https://antigravity.google/docs/subagents/),
[permissions](https://antigravity.google/docs/permissions/),
[CLI reference](https://antigravity.google/docs/cli/reference/) and
[AI credits](https://antigravity.google/docs/cli/credits/).

#### Environment and SDK

Original, unmodified Google CLI **1.5.32**, macOS arm64, installed with Google's
inspected official installer under `/private/tmp/orpheus-antigravity-poc/runtime`.
The installer verified the release SHA-512. Binary SHA-256 was rechecked after
live testing and remains:
`1eb7aa7b5e2129b4a4996fef0f45466c6e371a3745833c6e1a222c8116b4c2c5`.
No runtime patching, global installation or binary redistribution.

Test workspace: `/private/tmp/orpheus-antigravity-poc/native-single-account/workspace`.
Authentication uses normal native HOME and the OS credential store. The runtime
alone handles credentials. The earlier disposable-HOME attempt lacked a default
macOS Keychain; successful normal-environment sign-in resolved the blocker. No
credential relocation or separate macOS user is part of v1.

Evaluated and used **`@agentclientprotocol/sdk` 2.15.0**, Apache-2.0, stable ACP v1.
Its typed client, NDJSON stream, request/notification handlers and connection
lifecycle worked against the real binary. No custom JSON-RPC client is needed.
The [isolated experiment](../../experiments/antigravity-acp/README.md) evaluated the
dependency before it was added to the authorized production implementation. Native runtime licensing/distribution remains a
separate finding; Orpheus must depend on the user's own executable.

#### Live results

| Check                      | Actual result                                                                                                                                                                                                                                                       |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Detection/version          | Configured native executable resolves and reports `1.5.32`.                                                                                                                                                                                                         |
| Authentication persistence | Native Google OAuth status succeeds across independent CLI/ACP processes, including runtime restarts. No additional login or account switch was performed by the PoC.                                                                                               |
| Entitlement                | ACP reports `Antigravity Starter Quota`, tier ID `free-tier`; this is native plan quota, not evidence of a paid Google One plan.                                                                                                                                    |
| Models/reasoning           | Plain `models` succeeds. ACP exposes Gemini 4 Hydrogen model/effort variants and `configOptions` for `model`, `thought_level`, `mode`. Reported thought values: `low`, `medium`, `high`, `xhigh`; tested native default was `high`. `models --json` is unsupported. |
| Inference/streaming        | Concurrent real prompts in two sessions produce streamed `agent_message_chunk` events and `end_turn`.                                                                                                                                                               |
| Session isolation          | Separate native session IDs preserve their own random marker on recall; neither reply contains the other marker. One native account was used.                                                                                                                       |
| Cancellation               | `session/cancel` after the first text chunk returns `stopReason: cancelled`. A process kill was not counted as cancellation.                                                                                                                                        |
| Recovery                   | After restarting ACP, `session/load` replays history and a new streamed reply recalls the original marker.                                                                                                                                                          |
| Denied permission          | Native `write_file` request was cancelled. Runtime reported permission denial; filesystem inspection confirmed the canary was absent.                                                                                                                               |
| MCP invocation             | One user-approved `list_teammates({})` call reaches the existing Orpheus host, succeeds, and returns `[]` through ACP to the model. The probe exits 0.                                                                                                              |
| MCP identity               | Host is bound to the native session and fixture account/agent/local session. Positive identity resolution returns exactly one match; wrong-account and wrong-thread lookups return none.                                                                            |
| No tool file changes       | Test workspace remains empty after the approved read-only MCP call. No other native tool request was approved.                                                                                                                                                      |

#### MCP evidence and boundary

The approved retry used native session
`6410047b-1f70-4115-87e7-ea3946108d45` and tool call
`call_12066948968043294010`. The native request named `call_mcp_tool` with
`ServerName: orpheus`, `ToolName: list_teammates`, and empty arguments. The user
approved this specific operation; only the native `allow_once` option was selected.
No persistent or unrestricted grant was issued.

The existing host logged receipt and success under fixture account `poc`. ACP
reported the same session/tool ID as `completed`, with both content and
`rawOutput` equal to `[]`. The model's streamed answer reported the empty roster,
then completed the turn. This establishes invocation and response delivery,
not just tool discovery or a model claim.

The fixture's agent/local session are `poc`, bound to the native session above.
It reuses the existing provider discriminator only as test metadata; no Codex
adapter or other provider executes. Native identity checks reuse
`resolveThreadIdentity`; production must bind real Antigravity records instead.
The previous permission timeout denied the call and failed its assertion. The
successful retry consumed one explicit user approval; no timeout bypass was used.

ACP `session/load.mcpServers` accepted the existing stdio bridge configuration.
No `--ide-mcp-port`, TCP transport, source-provider change or new collaboration
framework was required. Cross-provider task execution itself was not tested;
other-provider execution was disabled in the fixture.

#### Quota and context schemas observed

`usage --json` returns `status: SUCCESS`, `command.name: usage` and structured
`command.data.groups[].buckets[]`. Observed bucket fields include `id`, `name`,
`window`, `remaining_fraction`, `reset_time`. Weekly quota began at fraction 1;
it was 0.9774479866027832 after the core suite and 0.9692000150680542 before the
approved MCP retry. The post-retry native check returned 0.9556800127029419
(about 95.57% remaining); status and model discovery still exited 0. These are
native quota figures, not credit balances or costs.

ACP `usage_update` reports `used` and `size` (observed size 1048576). Per-turn
usage is in `_meta.antigravity.turnUsage`; prompt replies also carry `usage`.
Observed token fields: `inputTokens`, `outputTokens`, `cachedReadTokens`,
`cachedWriteTokens`, `thoughtTokens`, `totalTokens`. Do not substitute turn totals
for active context occupancy or infer a token-accounting formula.

#### Earlier safeguards and remaining gates

Every launch requests process-only `useG1Credits: false`, empty `modelProvider`,
strict tool review and terminal sandboxing. The portable environment allowlist
excludes API credentials, ADC/project switches and endpoint overrides. Native
Google OAuth and observed structured quota are checked before inference actions;
missing, malformed, unsuccessful, exhausted or unknown quota shapes fail closed.
No saved native settings or credential contents were read/edited/copied by the
PoC. No credits, API keys, account switching or automatic login were enabled.

The normal-quota tests do **not** prove credit-exhaustion/expired-auth fallback,
OS sandbox enforcement, arbitrary permission-ceiling compatibility or effective
billing under every native configuration. Model/effort discovery does not verify
per-session setters. These remain explicit implementation/release gates, not
assumed capabilities. The one-account scope is accepted; independent credential
isolation is unsupported until a documented mechanism exists.

#### Earlier verification and review

- Live core suite and approved MCP retry: exit 0. Native permission denial,
  timeout denial, one-time approval, response delivery and bound identity were
  observed; the test workspace is empty.
- Eight PoC regressions passed in the preceding run, including quota rejection,
  platform environment/path cases and real POSIX process teardown. Executable
  code was unchanged for the approved retry.
- All 47 existing MCP tests passed in the preceding run, including token rotation,
  forged metadata, caller identity, bridge teardown and delegation gates. The
  actual Antigravity retry adds provider-level read-only invocation evidence.
- Syntax, targeted formatting and diff checks passed. Full production tests were
  not rerun because production code is unchanged.
- Windows/Ubuntu authenticated live tests, native cleanup/sandbox behavior and
  permanent adapter regression coverage remain outstanding. See the
  [portability checklist and separate existing-provider findings](research.md#antigravity-portability).

The [integration plan](research.md#antigravity-integration-plan) reuses the official SDK,
`ProviderAdapter`/`AdapterRegistry`, existing approvals and delegation boundaries.
At this earlier checkpoint, no permanent implementation, commit, stash, reset or
push was made. The authorized implementation is described above.

<a id="conversation-ownership-correction-plan"></a>

## Conversation ownership correction plan

Historical source: `docs/conversation-ownership-correction-plan.md`. Preserve its dates and verification limits.

### Conversation ownership: P0 architectural correction

Work stopped by owner request on 2026-12-20. Preserved as investigation evidence;
not authorization for further work. The global activation gate has been removed.
See [DEVELOPMENT](../../DEVELOPMENT.md) for the restoration and unresolved risks.

Status: direction accepted; full implementation unapproved, 2026-12-19.
The authorized [coordination spike](research.md#coordination-feasibility-spike) reports
primitive-level results and remaining proof gates. No production correction is implemented.
The owner rejects extension-wide exclusion. This proposal replaces that policy;
it does not remove its safeguards or begin P1.

#### Findings from the working implementation

- `extension.ts` acquires `ExecutionOwnership` before constructing any service.
  A foreign owner gets only inactive UI. Its guarded storage/secrets and shutdown
  tracking all inherit one host-wide lifetime. This is the wrong product boundary.
- `SessionStore` writes whole conversation JSON documents. Its `mutate()` queue
  is local; `recoverInterruptedTasks()` still scans every conversation. Moving
  only the activation check would restore the previously reproduced races.
- New chats already have UUIDs. The initial/legacy `default` conversation and
  `workspaceState` selection can lead multiple windows to the same conversation.
  Opening history currently has no ownership/viewing distinction.
- Account rename/binding updates and agent updates read then replace documents.
  Alias uniqueness and the one-Antigravity-account check also span records and
  are not cross-process transactions.
- Delegation grants occupy one SecretStorage document. Its `exclusive()` queue,
  pending admissions and change guards are local. Revocation aborts local work;
  another host notices only if it explicitly revalidates. Claude native-execution
  grants have a separate, similarly local persistence boundary.
- Provider registries cache adapters by account. Codex reuses an account home,
  Copilot reuses `COPILOT_HOME`, Claude reuses `CLAUDE_CONFIG_DIR`, and Antigravity
  retains native Google authentication plus an owned execution profile. Different
  Orpheus conversation IDs do not isolate those shared native files.
- `repositoryWriters` is local to one orchestration. Its canonical-path/overlap,
  unrestricted-writer and ancestor-handoff checks must remain, with cross-host
  reservations added before execution.

#### Proposed boundaries

| Resource               | Ownership / coordination                                                                                                     | Other windows                                                                  |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Extension host         | No exclusive global activation lease. Each host has a random identity and tracked lifecycle.                                 | Fully active: Management, history, new conversations and eligible execution.   |
| Conversation JSON      | One writer/executor lease per immutable conversation ID, held across its outstanding work.                                   | Read-only snapshots and local drafts; explicit ownership indicator.            |
| Global accounts/agents | Short cross-process read/update/write transactions, including uniqueness checks.                                             | Concurrent requests serialize; execution does not hold a metadata transaction. |
| Authorization          | Serialized versioned publication plus durable revocation/invalidation barriers and cross-host cancellation acknowledgements. | No cached grant can bypass a newer barrier or revision.                        |
| Repository writes      | Durable task reservations, admitted under a short cross-host overlap-check gate.                                             | Nonconflicting work can proceed; conflicting writes are refused.               |
| Native runtime state   | Lease for the actual shared runtime directory/profile, separate from account identity and conversation ownership.            | Parallel use only where the native runtime's concurrent behavior is verified.  |

Supported coordination scope remains one local OS user and the same Orpheus
storage/coordinator namespace. Do not claim coordination with external editors,
other user profiles, network filesystems or remote machines. If different storage
roots must coordinate the same repository, that requires an explicit namespace
extension; it must not be silently claimed by a storage-local lock.

#### Conversation acquisition, viewing and release

Reuse P0 atomic reservation creation, random owner/generation tokens, native boot
identity, append-only clean release, mutation fencing and awaited cleanup. Change
the scope key from the entire storage directory to `conversation/<id>`.

Acquire before **any** conversation mutation: creation, title/delete, history,
permissions, thread references, quota/context snapshots stored on the conversation,
queue actions, steering, retry, compaction state, plans and execution. Guard both
normal UI and MCP/internal/background paths. Read-only viewing must never acquire
an execution adapter or mutate participation, recovery state or thread bindings.
SessionStore's existing local mutation queue remains inside the lease.

A window may own several conversations while their tasks run. Switching views
must not release an active background conversation. Idle ownership may be released
after its callbacks/writes drain; a subsequent mutation reacquires and rereads state.
Do not require a separate host for every agent: all agents in one conversation use
its owning host and the existing orchestration.

Show a stable, non-sensitive window label and “Owned by another window — read only”.
Disable host-validated Send, queue controls, permissions, rename/delete, plan edits/
approval/start/cancel and other mutations there. Keep history reading, draft editing,
copying and New conversation available. No cross-host cancel/steer forwarding is
introduced; users act in the owning window. A metadata revocation is a separate
security operation and can originate in any authorized window.

Opening an unowned conversation is read-only until a mutation needs ownership.
New conversations get UUIDs; preserve the existing `default` record as history.
If another window owns the selected/default conversation, show it read-only and
provide New conversation. Never silently create a replacement or merge transcripts.
Window-local selection/drafts must not act as a shared ownership authority.

Read-only viewing is a user-interface permission, not new agent discovery authority.
MCP stays bound to its authenticated host/account/thread and owned conversation;
global stored thread references cannot authorize a foreign host's tool calls.
Rotate/invalidate existing MCP generations on handoff. Do not expose foreign
conversation agents, account identities or history through conflict errors or
ownership indicators shown to models. P1 visibility policy remains deferred.

A stale callback needs the conversation ID **and** generation token. Closing or
releasing conversation A cannot fence unrelated conversation B or release B's
runtime. A stale release cannot clear a successor's reservation.

#### Scoped recovery and provider cleanup

Replace startup-wide recovery with `recoverInterruptedTasks(conversationId)` after
that conversation's ownership is safely acquired. Reuse existing transitions:
running/dispatching tasks become interrupted, uncertain steering stays uncertain,
queues pause, and interrupted plan executions pause. Do not replay tasks or plans
automatically. Other conversations remain untouched, including live work elsewhere.

Reuse tracked operations, terminal-close events, process-group/tree cleanup, SDK stop
and MCP cleanup. A shared account runtime cannot be shut down merely because one
conversation closes while another local conversation still uses it. Track active
conversation/task references; release that runtime lease only after its last user
and in-flight metadata/auth operation finish and cleanup succeeds.

Unexpected host death never produces clean conversation/runtime/writer releases.
A dead or reused PID, missed notification or elapsed time does not establish provider
termination. Keep the approved verified-OS-restart fallback for genuinely uncertain
execution resources. Quarantine the affected conversation and its conflicting
resources, not the extension or every saved conversation. A crashed unrestricted
writer can legitimately block other writes because its possible footprint is broad;
it must not disable read-only viewing or independent safe conversations.

#### Global configuration and authorization

A conversation lease is insufficient for shared records. Put cross-process
transactions around the complete read/validate/write operation, not just
`FileStorage.write()`. Reuse atomic replacement for individual JSON files.
Serialize account/agent existence, alias uniqueness, single-native-Google-account
validation, credential-handle metadata and grant mutations. User edits carry a
last-seen revision; reject stale conflicting edits rather than overwrite newer
security configuration. No runtime/native credential contents enter these records.

Keep locks short. Do not hold them across sign-in, provider inference, user prompts
or waits for another host. Use resource IDs and a fixed acquisition order; acquire
lifetime execution resources with fail-fast rollback before any side effect.

Security changes need two stages:

1. Under coordination, publish a durable invalidation/revocation barrier and new
   revision, identifying affected grants/accounts/agents. Block new matching
   admissions before releasing the short transaction.
2. Notify matching conversation owners. They cancel affected tasks, approvals and
   provider operations through existing cancellation paths, then acknowledge
   verified cleanup. Commit/reconcile affected metadata and grants under coordination.
   Report completion only when the change is durable and affected work is stopped.

Publish “revoking / waiting for cleanup” while acknowledgements are outstanding.
If a host crashed, retain the barrier and reservations; do not report success or
re-enable admission because a notification timed out. No process can remove another
host's conversation lease merely to write its JSON. Binding changes instead publish
an invalidation that its owner applies, or that the next owner applies before using
old provider thread references. Avoid cross-host `clearThreadRefsForAgent()` writes
into conversations owned elsewhere.

Watchers are wake-up hints, backed by durable revision checks and periodic rereads.
Check barriers at admission and native tool/approval boundaries; active owners
monitor and cancel affected work. Failure to read or reconcile security state fails
closed for affected execution. A UI click cannot retract a native side effect already
in progress: do not promise instantaneous rollback. A completed revocation must mean
no affected active execution remains, and future admissions cannot use the grant.

SecretStorage propagation must be verified, not assumed linearizable across hosts.
Proposed necessary addition: immutable versioned grant snapshots in SecretStorage,
with an atomically published non-secret revision/digest head and revocation barriers
in coordination metadata. A delayed write to an older snapshot cannot restore a
revoked grant or replace the current head. Reject stale/missing snapshots. Keep
credentials in their current stores and native runtimes. Existing grant snapshots
can be adopted on first coordinated access; do not rewrite all conversations or
move credentials. Validate this protocol before adopting the final file/key format.
Apply the same consistency rules to Claude native-execution authorization and
credential refresh/publication; never revive removed accounts through stale refresh.
Only the versioned committed head authorizes use. An incomplete publication or
revision/digest mismatch blocks affected admission; a reader must not combine
partially published records. Revocation barriers survive interrupted publication
and are not cleared by an older grant snapshot or a cancellation timeout.

#### Repository and native runtime protection

Before a write-capable turn, atomically compare all active writer reservations and
publish the task's reservation. Key it by conversation/owner/generation/task and
canonical workspace identity. Retain the current equal/nested-path conflict tests,
actual effective permission ceiling and conservative unrestricted-writer behavior.
A delegated ancestor exemption requires the existing verified task lineage in the
same owned conversation; aliases or cross-conversation plan metadata do not suffice.
Release only after verified task/native cleanup, not when a stream merely ends.

Use a short admission gate to prevent two simultaneous “no writers” scans from both
succeeding. Read-only execution needs no writer reservation but still requires its
native runtime to enforce that ceiling. Do not claim protection against external
processes or providers whose confinement is not verified.

For shared native state, propose the safe initial rule: exclusive **runtime-directory**
use across hosts where concurrent use is unverified. One host can still multiplex
its owned conversations through the existing account adapter. Another host stays
active and can own conversations, but that particular runtime reports busy; do not
silently route its prompt elsewhere, copy credentials, or change account identity.

Antigravity's multi-session PoC proves an important native concurrency case; it does
not by itself prove race-free cross-host profile provisioning/auth changes. Permit
shared use only for the verified runtime/profile/platform, with exclusive profile/
auth mutation and per-conversation session identity. Keep the single-Google-account,
subscription-only and tool/delegation restrictions. Codex/Copilot/Claude shared-home
concurrency needs targeted verification before allowing separate host processes to
open the same directory. Authentication/rebind/removal must drain users of the
relevant runtime, not stop unrelated provider accounts or conversations.

**Review tradeoff:** this baseline enables multiple active windows and independent
conversations, but does not promise simultaneous same-account execution in different
hosts for every provider. If that is required immediately, verify supported native
session/config separation first. A local forwarding service or invented credential
isolation is not part of this proposal.

#### Implementation order and proof gates

1. **Coordination spike, no policy relaxation.** Reuse the P0 scoped reservation
   primitive. Prove metadata/admission transactions with two real processes and
   deliberate crashes at every publish boundary. Distinguish short mutation gates
   from lifetime execution leases. Do not replace global inactivity with a global
   lock that becomes permanently stuck after a short metadata writer crashes.
   Establish safe gate recovery using an OS-lifetime exclusion primitive or verified
   kernel process identity plus recoverable publication. PID-only checks, second-
   resolution start times and timeout expiry are insufficient. If no portable,
   dependency-free primitive satisfies this, stop for review rather than invent one.
2. **Shared security and resources.** Add serialized global mutations, immutable
   authorization publication/barriers, cross-host cancellation acknowledgements,
   writer reservations and native-runtime leases. Keep the old activation gate until
   these protections pass concurrent-process tests.
3. **Conversation scoping and UI.** Enforce conversation lease/generation in stores,
   orchestration, MCP and UI. Scope recovery and resource cleanup. Only then remove
   the extension-wide inactive path and enable read-only foreign conversations.
4. **Acceptance.** Run the existing suite plus the matrix below on macOS, Windows
   and Ubuntu. Native/authenticated checks stay explicit and outside ordinary CI.
   No P1 discovery/instruction/packaging/orchestration work is included.

Required regression matrix:

- Two hosts active; independent conversation create/execute; shared/default history
  read-only in the non-owner; no UI or forged-message mutation bypass.
- Same-conversation simultaneous acquisition, queue claim, title/plan/history writes,
  approval/cancel/retry and stale callback/release: exactly one writer.
- Per-conversation clean release/reacquire and recovery; A's crash cannot interrupt
  B. Surviving descendants and uncertain cleanup retain only affected reservations.
- Concurrent aliases/account creation, edits/remove/rebind and token refresh; delayed
  SecretStorage writes; grant+revoke interleavings cannot restore trust or lose updates.
- Revocation during a child/approval/tool call, lost watcher notification, stopped
  owner, host crash and coordinator crash: no false completion or stale admission.
- Equal/nested/symlink/case-sensitive-vs-insensitive repository identities, unrelated
  repositories, unrestricted writers and delegated lineage across windows.
- Shared native runtime busy handling, safe same-host reuse, last-user shutdown,
  metadata/auth mutation versus inference, failed initialization and credential/billing
  fallback refusal. Concurrent same-account cross-host inference only where verified.

#### Approval and current status

Review the boundaries, runtime-busy tradeoff and shared-security publication protocol
before implementation. The short-gate recovery spike is a prerequisite, not a claim
that the current P0 primitive already solves it. No new dependency, database, backend,
general-purpose coordinator or bulk persistence migration is proposed.

Only this plan and documentation pointers change in this investigation. Existing
source changes remain intact. No new runtime tests were run for this documentation-
only proposal; previously reported tests validate the global P0 implementation,
not this proposed multi-window design. Existing ownership tests remain useful and
must be adapted to scoped resources without dropping their crash/security assertions.

<a id="technical-feasibility"></a>

## Technical feasibility

Historical source: `docs/technical-feasibility.md`. Preserve its dates and verification limits.

### Technical Feasibility

**Claude reassessment (2026-12-16):** The Claude subscription and licensing conclusions below need the narrower interpretation in [Claude Code third-provider feasibility](research.md#claude-code-feasibility). This report records current hosting conditions, remaining approval questions and the smallest proposed adapter path. It does not authorize implementation or change the constitution's distribution constraint.

Synthesis of `docs/provider-capabilities.md` against the functional requirements in the product brief. Each requirement is marked **Feasible now**, **Feasible with caveats**, or **Blocked/Unsupported today**.

#### What docs-only research cannot tell us

Per the approved research scope, this phase used official documentation only: no CLI installs, no app-server sessions, no SDK calls were executed. That means:

- Every row tagged **[D]** is what the vendor's docs _claim_; none of it has been exercised against a live account.
- Several specific mechanics (SIWC-token scoping of `account/rateLimits/read`, VS Code's Chat Session Item Controller API's actual stability in 1.150, Copilot CLI's token-level streaming under `-p`) are flagged **[A]** precisely because docs-only research could not settle them.
- The PoC plan (`docs/poc-plan.md`) exists specifically to convert the highest-risk **[A]** rows into **experimentally verified** facts before anything beyond the PoC is built.

#### Provider integration: overall feasibility

| Requirement                                                                       | Codex                                                                                                                                                                                                             | Claude Code / Agent SDK                                                                                                                                                                  | Copilot                                                                                                                                                                                                                                                                                                                                                             |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Use existing subscription, no new paid API key                                    | **Feasible** (SIWC explicitly sanctions this for open-source local apps                                                                                                                                           | **Blocked without prior Anthropic approval**) docs explicitly prohibit offering claude.ai login/limits in a third-party product                                                          | **Feasible**: Copilot SDK/CLI run on the user's entitlement by design                                                                                                                                                                                                                                                                                               |
| Programmatic prompt submission + streaming                                        | **Feasible** (app-server JSON-RPC, `codex exec --json`                                                                                                                                                            | **Feasible**) `claude -p`/Agent SDK, NDJSON streaming                                                                                                                                    | **Feasible**: Copilot SDK session events; CLI JSONL (token-level streaming via CLI unconfirmed)                                                                                                                                                                                                                                                                     |
| Multiple agents sharing one account                                               | **Feasible with caveats** (no account-level agent-identity primitive; achievable in Orpheus's own layer (see Architecture) by scoping conversation/system-prompt context per alias, all billed to the one account | **Feasible with caveats**) same approach; Claude Code's subagents are roles within one session, not separate top-level identities, so Orpheus's alias layer still does the identity work | **Feasible with caveats**: same pattern; `--agent=`/`.agent.md` give named roles, not account multiplexing                                                                                                                                                                                                                                                          |
| Multiple accounts per provider                                                    | **Feasible with caveats** (one app-server/CLI process per `ACCESS_TOKEN`/`auth.json`; no in-protocol switch                                                                                                       | **Feasible**) `CLAUDE_CONFIG_DIR` per account is a documented, clean mechanism                                                                                                           | **Feasible, best-supported**: SDK `account.list`/`setActive` is the only first-party, in-protocol multi-account primitive found across all three providers                                                                                                                                                                                                          |
| Usage/quota visibility for adaptive routing                                       | **Feasible with caveats** (`account/rateLimits/read` is documented, scoping under SIWC unverified                                                                                                                 | **Blocked for quota**) only client-side cost _estimates_, explicitly not billing data, no plan-quota read; rate limits only observable as reactive errors                                | **Feasible**: SDK `account.getQuota` + REST billing endpoints                                                                                                                                                                                                                                                                                                       |
| Native context compaction                                                         | **Feasible** (`/compact`, auto-compact thresholds, app-server `thread/compact/start`                                                                                                                              | **Feasible**) `/compact`, Agent SDK auto-compact                                                                                                                                         | **Feasible**: CLI `/compact`, SDK `history.compact()`/`clearContext()`                                                                                                                                                                                                                                                                                              |
| Permission modes / interceptable approvals                                        | **Feasible** (app-server exposes three distinct approval-request RPCs                                                                                                                                             | **Feasible**) 6-step evaluation chain, hooks, `canUseTool`, documented pitfalls (auto-approved calls bypass `canUseTool`)                                                                | **Feasible via SDK** (`onPermissionRequest`): **not feasible from inside the editor's own Copilot session**, which exposes no interception API                                                                                                                                                                                                                      |
| Execution cancellation                                                            | **Feasible** (`turn/interrupt`                                                                                                                                                                                    | **Feasible**) SDK `interrupt()`, SIGINT                                                                                                                                                  | **Feasible**: SDK `abort`                                                                                                                                                                                                                                                                                                                                           |
| Session persistence / resumption                                                  | **Feasible**, all three                                                                                                                                                                                           | **Feasible**, all three                                                                                                                                                                  | **Feasible**, all three                                                                                                                                                                                                                                                                                                                                             |
| Parallel execution                                                                | **Feasible** (multi-thread app-server                                                                                                                                                                             | **Feasible**) independent processes, VS Code side-by-side                                                                                                                                | **Feasible with a hard constraint**: SDK: "concurrent access to the same session is undefined", Orpheus must own a session lock                                                                                                                                                                                                                                     |
| Native VS Code extension registration/interop (`@mention` in the unified chat UI) | **Blocked** (extension closed-source, no documented API                                                                                                                                                           | **Blocked**) no exported API; deep link only pre-fills, doesn't submit                                                                                                                   | **Blocked for the originally envisioned mechanism**: Chat Participants API deprecated, unsupported in the Copilot harness, removed Feb 2027. **Feasible via a different mechanism**: contribute tools/skills/agents/MCP/models into Copilot's surfaces, and/or register Orpheus's own sessions in VS Code's native chat UI via the Chat Session Item Controller API |

#### Key architectural implication

**None of the three providers' official VS Code extensions exposes an API another extension can call into.** The only documented machine interfaces are out-of-process: Codex app-server (JSON-RPC 2.0 over stdio/WebSocket), Claude Code CLI/Agent SDK (subprocess wrapping the `claude` binary), Copilot SDK/CLI (subprocess or in-process library wrapping the `copilot` binary). Orpheus's unified chat surface is therefore necessarily **Orpheus's own UI**, built on VS Code's extension/chat-contribution APIs, that supervises these provider processes, not a thin client that joins the providers' own chat UIs. This single fact should anchor the architecture doc.

#### License/GPLv3 compatibility: summary

| Component                               | License                                                      | GPLv3-compatible to depend on?                                                                  |
| --------------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| Codex CLI, SDK, app-server              | Apache-2.0                                                   | Yes: one-way compatible                                                                         |
| Codex IDE extension                     | Proprietary (closed source)                                  | N/A, not a dependency, not bundled                                                              |
| Claude Code CLI                         | Proprietary (no license grant)                               | **Depend on the user's own install only, never vendor/bundle**                                  |
| Claude Agent SDK                        | Mixed/unreconciled, but wraps the proprietary CLI regardless | Same as above                                                                                   |
| Copilot Chat extension                  | MIT                                                          | Yes, but the Marketplace binary is non-redistributable regardless, not a dependency we'd bundle |
| Copilot SDK                             | MIT                                                          | Yes                                                                                             |
| Copilot CLI binary                      | Unstated                                                     | **Treat as proprietary until confirmed; depend on user's own install only**                     |
| VS Code Extension API / `@types/vscode` | MIT (source); binary proprietary                             | Yes for the API surface/types; never bundle the VS Code binary                                  |
| GitHub Spec Kit                         | MIT                                                          | Yes; not a runtime dependency regardless: contributor-side tool only                            |

**Working rule for Orpheus (carried into the constitution):** every provider integration is implemented as "shell out to / link against the user's own separately-installed, separately-licensed tool." Orpheus's own codebase never vendors a provider CLI/SDK binary, and GPLv3 governs only Orpheus's own source.

#### GitHub Spec Kit: adoption feasibility

- **Mechanism**: `uv tool install specify-cli` (Python 3.11+ toolchain), then `specify init --integration claude` / `codex` / `copilot` (or `--integration none`). Not a runtime dependency of the shipped extension: contributor/scaffolding tool only.
- **Multi-agent integration note relevant to Orpheus's own dev workflow**: `claude` and `codex` integrations are documented as "multi-install safe" and coexist automatically in one repo; adding `copilot` alongside them requires `--force` because it is not declared multi-install safe. This affects how _Orpheus's own contributors_ use Spec Kit day-to-day: it is unrelated to whether Orpheus-the-product can orchestrate Copilot (it can, via the SDK).
- **Constitution** lives at `.specify/memory/constitution.md`; **spec/plan/tasks** at `specs/<NNN-feature>/{spec,plan,tasks}.md`. Both can be hand-authored now in the exact template shape and dropped in later with zero rework, which is what this discovery phase does (see `.specify/memory/constitution.md` and `specs/001-orpheus-foundation/spec.md`, written by hand in this phase).
- **Version churn risk**: 1.0.0 → 1.5.0 in ~4 months; the project's own changelog says it "records broad evolution, not every feature or breaking change." Recommendation: when actually adopting (running `specify init`), pin an exact release tag and commit the full generated `.specify/` tree, rather than relying on `specify init --here --force` to stay current.
- **Decision needed from the user**: whether to adopt Spec Kit's CLI-driven workflow at all now that the constitution/spec can be hand-maintained in its shape without the CLI. See completion report for this as an explicit open decision.

#### Technical stack: decided

- **UI framework**: a VS Code webview-based chat view: the only documented way to present a custom chat surface inside VS Code, since no provider extension exposes an API to piggyback on (see "Key architectural implication" above).
- **Persistence technology**: flat JSON/JSONL files under the extension's own global storage URI for Phase 1, matching the pattern every provider already uses for its own session storage; an embedded database (e.g. SQLite) remains a later option once query needs (search, archive, cross-session lookups) are concrete.
- **Process supervision**: Node's `child_process`, consistent with how every provider's own CLI/SDK is actually invoked.
- **Testing**: Node's built-in `node:test`/`node:assert` via `--experimental-strip-types` (Node 22.6 LTS+), no added framework dependency.

#### Still genuinely unresolved

- **Third-party harness registration with VS Code's Agent Host**: the architecture (Agent Host + Agent Host Protocol, MIT) is adapter-based, but the docs did not specify a public mechanism for registering a _new_ harness, as opposed to consuming the existing Copilot/Claude/Codex harnesses already wired in. Unresolved; worth a direct question to the VS Code team before assuming Orpheus can appear as a fourth harness rather than a consumer of the other three.

#### Codex integration mechanism: Option A selected and implemented

A later implementation session re-examined this specifically, because the user already has the official Codex VS Code extension installed and authenticated and asked whether Orpheus could reuse it directly, rather than requiring any separately-installed CLI.

**Finding 1 (direct reuse of the installed extension is not officially supported.** Re-checked against `learn.chatgpt.com/docs/codex/ide` and `/docs/app-server`: no exported API via `activate()`, no documented `vscode://` URI handler/deep link usable by another extension, and no documentation of whether the extension bundles the app-server binary in a way a third party could detect or reuse. This confirms and sharpens the original discovery finding (§"Key architectural implication") rather than reversing it. OpenAI has described a single "App Server" architecture powering the CLI, the VS Code extension, the web app, and third-party IDE integrations (JetBrains, Xcode)) suggesting the app-server protocol is the real cross-surface integration point: but nothing documents how a third party obtains that binary without either the CLI or the SDK below.

**Finding 2: a third path exists beyond "install the CLI": direct Responses API access via Sign-in-with-ChatGPT (SIWC).** Verified against `developers.openai.com/siwc/token-sharing-open-source{,/models-and-inference,/preview-limitations}`:

- A SIWC access token **does** authorize direct calls to `POST https://api.openai.com/v1/responses` (not just the app-server), with streaming (`stream: true`) and model discovery (`GET /v1/models`, filtered by `visibility: "list"`) confirmed.
- Explicitly **excluded** under this token: image generation, file search, Code Interpreter, native computer use, hosted MCP/connectors, Responses `tool_search`, audio/video input, Files upload API, transcription API, and several standard Responses parameters (`background`, `conversation`, `max_output_tokens`, `metadata`, `temperature`, etc. are listed as omit-required).
- **No conversation persistence**: "WebSocket continuation can reference only responses from the same authenticated connection; it does not provide persistent conversation storage": every request is effectively stateless, full history must be resent by the caller.
- **No usage/quota or rate-limit documentation** for this token at all.
- **No sandboxing, no file-editing tool, no shell-execution tool, no approval/permission system**: those are implemented by the Codex CLI/app-server _on top of_ the same underlying model, not by the Responses API itself. Plain client-defined tool/function-calling is not on the documented exclusion list, so it's likely available, but Orpheus would own executing whatever a tool call requests.

**The SDK is not "the same capabilities, a nicer API."** A first pass concluded the SDK and raw app-server expose identical capabilities since they share a runtime (the user correctly pushed back, and this was verified against the actual shipped `@openai/codex-sdk@0.177.4/dist/index.d.ts` (downloaded from the npm tarball, read directly) not docs prose):

| Dimension                           | Raw app-server                                      | `@openai/codex-sdk` TS API (verified from the shipped `.d.ts`)                                                                |
| ----------------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Interactive permission/approval     | Three approval-request RPCs, answerable per-request | **Gap**: `ThreadOptions.approvalPolicy` only sets a static policy upfront; no callback to intercept and answer a live request |
| Account-level rate-limit monitoring | `account/rateLimits/read`                           | **Gap**: SDK's `Usage` type is per-turn token counts, not account-level quota; no quota-read method                           |
| Context compaction                  | `/compact`, `thread/compact/start`                  | **Gap**: no compaction method anywhere in the type surface                                                                    |
| Cancellation                        | `turn/interrupt`                                    | **Present**: `TurnOptions.signal?: AbortSignal`                                                                               |
| Model/reasoning discovery           | `model/list` (enumerable)                           | **Partial**: can _set_ `model`/`modelReasoningEffort`; no discovery/listing method                                            |
| Concurrent threads                  | Multiple threads per app-server process             | **Likely present**: `Codex.startThread()` returns independent instances, no documented restriction                            |
| Session resumption                  | `thread/resume`                                     | **Present**: `Codex.resumeThread(id)`                                                                                         |
| Custom tool registration            | `mcp_servers` config (external process)             | **Gap as a first-class SDK feature**: no `defineTool`-style API                                                               |
| Sign-in-with-ChatGPT auth           | `ACCESS_TOKEN` env var                              | **Not first-class**: `CodexOptions` only names `apiKey`; SIWC would need the generic `env`/`config` passthrough               |

**Five options were on the table; Option A is selected and implemented:**

| Option                                                                                                                   | Binary dependency                                                                                                                           | Agentic loop (file edit, shell exec, sandbox, approvals)                                    | Auth                                                                                                                      | Persistence                          |
| ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| **A: `@openai/codex` (npm, binary distribution only) + Orpheus's own raw JSON-RPC client → `codex app-server` directly** | Platform binary via npm `optionalDependencies` (verified: six `@openai/codex-{linux,win32,darwin}-{x64,arm64}` packages); no global install | **Full parity with app-server** (same binary, same protocol)                                | Orpheus's own SIWC OAuth/PKCE flow (`src/providers/codex/codexAuth.ts`); cannot inherit the installed extension's session | Reused (Codex threads)               |
| B (`@openai/codex-sdk` (npm)                                                                                             | Same npm-managed distribution as A                                                                                                          | **Materially thinner**) see gap table above                                                 | Own OAuth/SIWC; `apiKey` is the SDK's only first-class auth option                                                        | Reused (Codex threads)               |
| C: separately-installed `codex` CLI, user-run                                                                            | Yes, user-managed                                                                                                                           | Full parity                                                                                 | Own sign-in via the CLI's own flow                                                                                        | Reused (Codex threads)               |
| D (Orpheus hand-manages the app-server binary (download/version/platform-detection itself)                               | Legally viable (Apache-2.0) but redundant) Option A gets the same npm-managed distribution for free                                         | Full parity                                                                                 | Same as A                                                                                                                 | Reused                               |
| E (direct Responses API via SIWC                                                                                         | None                                                                                                                                        | **None) Orpheus would build its own** (tool execution, sandboxing, permissions, compaction) | Own SIWC sign-in                                                                                                          | **None: stateless, Orpheus owns it** |

Option A was chosen and built: `src/providers/codex/{binaryResolver,jsonRpcClient,codexAdapter,codexAuth}.ts`. Verified facts behind it:

- `@openai/codex`'s own `bin/codex.js` shim spawns the native binary with `stdio: "inherit"` (read directly from the npm tarball): unusable for JSON-RPC, so `binaryResolver.ts` mirrors the shim's own platform-resolution logic and spawns the native binary itself with piped stdio.
- The real binary (installed locally, `0.177.4`, `darwin-arm64`) was handshake-probed read-only (`initialize`, `account/read`, `account/rateLimits/read`, `model/list` (never `thread/start`+`turn/start`, which would invoke the agent) to get real response shapes rather than relying on docs prose. `account/rateLimits/read`'s actual shape (`rateLimits.primary.usedPercent`/`windowDurationMins`/`resetsAt`) differs from this doc's earlier docs-prose-derived guess (`used`/`limit`/`remainingPercent`)) corrected in `provider.contract.ts`'s `QuotaInfo` and in `docs/provider-capabilities.md` §2a.
- `thread/start`, `turn/start`, `turn/interrupt`, `thread/resume`, `thread/compact/start`, and the approval-response RPC remain **documented-but-not-live-verified**: implemented per docs prose, flagged inline in `codexAdapter.ts`, and exercised only against the fake fixture server (`tests/fixtures/codex/fakeAppServer.ts`) so far. Not claimed as "experimentally verified" until the real-provider test tier actually runs with the user present for sign-in.
- Packaging verified: `npm run package` produces a `.vsix` whose contents (inspected directly) include the native `codex` binary at the exact path `binaryResolver.ts` resolves, with its executable bit intact after extraction (the resolution logic is installation-path-agnostic (uses `require.resolve` relative to the adapter module's own location). **Package size is large (~139 MB)**, driven by `@openai/codex-darwin-arm64`'s bundled voice assets, `ripgrep`, and a `codex-code-mode-host` binary beyond the `codex` binary itself) under the commonly-cited (undocumented-officially) ~200 MB/platform Marketplace limit, but worth a future look at trimming or at per-platform `vsce package --target` builds rather than one universal package.

Building a custom agentic loop against the raw Responses API, or Orpheus writing its own sandboxing/shell-execution framework, is ruled out regardless of option (Options E and D respectively): neither was built.

<a id="antigravity-portability"></a>

## Antigravity portability

Historical source: `docs/antigravity-portability.md`. Preserve its dates and verification limits.

### Antigravity portability

Current scope: one native Google account with independent ACP sessions. The
authorized production adapter uses native authentication and execution settings
on all three platforms. No credential relocation or copying.

#### Production continuation

The adapter uses native path operations, a normalized environment allowlist,
shell-free subprocesses, native ACP cancellation, POSIX process groups and
Windows `taskkill` cleanup. No macOS credential-store API is used. Unit coverage
exercises Windows/Ubuntu path and environment branches; SDK subprocess fixtures
exercise streaming, cancellation, recovery, authorization denial and teardown on
the test host. Windows/Ubuntu live verification remains outstanding.

Production uses a native custom main agent with default executable components
removed and Orpheus-owned CLI settings selected through supported ACP flags.
Normal native HOME/credential storage is retained. The owned policy disables AI
credits and API model-provider selection; original process-only ACP overrides
were insufficient. Fresh OAuth/quota and verified entitlement gate inference.
Tools/MCP/delegation stay disabled. See the [security continuation](research.md#antigravity-acp-poc).

#### Platform contract

| Platform | Native credential storage                                               | Executable discovery                                      | Live verification                                                     |
| -------- | ----------------------------------------------------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------- |
| macOS    | Apple Keychain, owned by `agy`                                          | Configured native binary; PATH; `~/.local/bin/agy`        | CLI `1.5.32`; core suite and approved read-only MCP invocation passed |
| Windows  | Windows Credential Manager, owned by `agy`                              | Configured `.exe`; PATH; `%LOCALAPPDATA%\agy\bin\agy.exe` | Outstanding                                                           |
| Ubuntu   | Secret Service through the user's D-Bus/keyring session, owned by `agy` | Configured native binary; PATH; `~/.local/bin/agy`        | Outstanding                                                           |

Sources: Google's [authentication](https://antigravity.google/docs/install/?tab=cli),
[installation](https://antigravity.google/docs/getting-started/) and
[keyring troubleshooting](https://antigravity.google/docs/cli/troubleshooting/)
guides. These establish documented mechanisms, not successful Windows/Ubuntu
tests. Never call Keychain APIs or `security` as a production admission gate.
Let the runtime establish authentication or return its own error.
The official [Windows installer](https://antigravity.google/cli/install.ps1) was
downloaded and inspected, not executed; it confirms `agy.exe` under
`LOCALAPPDATA\agy\bin`.

#### Original PoC changes

Keep platform helpers local to the experiment. Follow the existing Claude
resolver's explicit-path/PATH/native-location ordering, file validation and
no-fallback-on-invalid-configuration behavior. Support the documented native
Windows executable directly without shell wrappers. Keep configurable paths
machine-local in permanent implementation, as with `orpheus.claudeExecutablePath`.

Retain native home, PATH and OS profile/session metadata. Preserve Windows
SystemRoot/APPDATA/LOCALAPPDATA and Ubuntu D-Bus/XDG variables. Construct an
environment allowlist, with case-insensitive key normalization on Windows, so
API keys, ADC/project switches and provider endpoint overrides are not inherited.
Do not replace native HOME, XDG storage roots or Keychain configuration.

Use the OS temporary directory for the workspace and native path operations.
POSIX mode bits do not certify Windows ACLs; Windows temporary-directory access
must be checked live. Workspace containment is separate from runtime sandboxing.

Launch without a shell. Cancel turns through ACP `session/cancel`, requiring its
native terminal response. Keep process teardown separate: POSIX process groups
for detached workers; Windows `taskkill /PID <pid> /T /F` for forced cleanup of a
running runtime tree. This follows [Node's subprocess semantics](https://nodejs.org/api/child_process.html)
and [Microsoft's taskkill reference](https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/taskkill).
Neither a killed process nor a timeout counts as successful ACP cancellation.
Windows parent-crash/orphan behavior remains a live acceptance check; no Job
Object or new process-management dependency is introduced in the PoC.

Reuse `createMcpServerHost`, `mcpBridge.ts` and `SocketTransport`: Unix sockets on
macOS/Ubuntu and named pipes on Windows. Do not add a TCP variant just for ACP.

On every platform, request process-only `useG1Credits: false` and empty
`modelProvider`, exclude ambient API credentials, and check native status/quota
before inference. These are admission prerequisites, not proof of effective
billing. Stop if subscription-only use cannot be established. Native configuration
fallback and actual override enforcement remain live checks. See Google's
[credit fallback documentation](https://antigravity.google/docs/cli/credits/).

#### Permanent implementation acceptance

- Regression coverage on macOS, Windows and Ubuntu runners: explicit paths with
  spaces/non-ASCII characters, PATH separators/casing, documented native install
  locations, invalid configured paths without fallback and shell-wrapper refusal.
- Environment coverage: native profile/session preservation, mixed-case Windows
  API credentials removed, one PATH key, no credential-directory overrides.
- Real subprocess tests per OS: startup failure, streamed UTF-8/NDJSON, EOF, crash,
  cancellation acknowledgement, deadlines and worker/bridge cleanup. Include
  paths with spaces and Windows executable/named-pipe behavior.
- Existing MCP identity, token rotation, connection teardown and delegation
  ceiling regressions, exercised through the Antigravity adapter after review.
- Native authenticated live checks on Windows and Ubuntu: sign-in persistence,
  subscription tier/quota schema, models/effort, parallel session/history
  isolation, cancel/recovery, denied permissions, OS sandbox enforcement and MCP.
- No Windows/Ubuntu live result may be inferred from injected-platform tests on
  macOS. No multi-account capability until a documented mechanism exists.

#### Existing provider follow-ups (separate scope)

- `claudeEnvironment()`, Codex's adapter and Copilot's auth/adapter launchers copy `process.env`
  into a plain object and delete uppercase credential names only. Mixed-case
  variants can survive that deletion; Node passes Windows environment keys case
  insensitively. Add focused billing/token-isolation regressions before fixing
  these providers. This is a code-level risk, not a demonstrated billed request.
- Codex `JsonRpcClient.dispose()`/request timeout, Claude auth-status abort and
  Copilot device-login abort signal only the immediate child. Verify runtime
  descendants/bridges are reaped on Windows and Ubuntu; no orphan leak is claimed
  without a real process test.

No unrelated provider code is changed by this PoC.

#### Earlier verification

- macOS `1.5.32` with the portable launcher: version exit 0; `login --status`,
  plain `models` and `usage --json` each exit 1, authentication required. No
  inference or new sign-in was performed during this preflight.
- Seven experiment regressions passed on macOS. Windows/Ubuntu environment and
  candidate-path branches are injected-platform tests, not native platform runs.
  A test caught and corrected Windows drive-relative PATH acceptance; configured
  drive-relative paths are also rejected. Configured paths with spaces and
  non-ASCII characters were validated without executing discovery fixtures.
- All 47 existing MCP tests passed on macOS. Named-pipe execution on Windows and
  Linux Secret Service/native-runtime operation remain outstanding.
- No production provider code, native credential store or saved settings changed.
  Syntax/formatting/diff checks passed. Full production tests were not run because
  production code is unchanged; native authenticated tests are blocked at status.

#### Authenticated macOS continuation

After the owner completed native sign-in in normal HOME, the same portable
launcher and original `1.5.32` runtime confirmed Google OAuth and Starter Quota.
Concurrent streaming, independent session markers, native cancellation, denied
writes and restart/history recovery passed. Native structured quota, model/effort
options and context/turn usage are now observed. The cross-platform environment
and process code remains; no Keychain gate was reintroduced.

The original runtime connected through ACP stdio MCP definitions to the existing
host/bridge. The first permission request expired and was denied. On the explicit
one-time user-approved retry, `list_teammates({})` executed once, returned `[]`
through ACP and was reported by the model. Session/account identity checks passed,
and the native test workspace remained empty. No unrestricted grant, alternate
TCP transport or permanent adapter was added. Windows/Ubuntu live
verification and credit-exhaustion/expired-auth fallback remain outstanding.

Eight experiment regressions now pass, including structured quota admission
rejection. The earlier 47 MCP regressions remain local macOS infrastructure
results. See the [PoC report](research.md#antigravity-acp-poc) for the current result table.

The finalized [PoC report](research.md#antigravity-acp-poc) and
[minimal permanent integration plan](research.md#antigravity-integration-plan) are ready
for review. Security and platform gates remain explicit; implementation has not
started.

<a id="antigravity-integration-plan"></a>

## Antigravity integration plan

Historical source: `docs/antigravity-integration-plan.md`. Preserve its dates and verification limits.

### Antigravity v1 integration scope

Status: authorized and implemented, 2026-12-17. Evidence:
[PoC report](research.md#antigravity-acp-poc) and [portability](research.md#antigravity-portability).

#### Included

- Internal ID `antigravity`; user-facing label **Gemini (Antigravity)** in Add
  account, Management and chat. No Gemini API adapter.
- One native Google account with multiple independent agents/ACP sessions.
  Account metadata persists; native credentials remain runtime-owned. Account
  removal retains native Google authentication. Native login requires confirmation.
- Native executable discovery and application-scoped configurable path. Use
  native OS authentication and credential storage on macOS, Windows and Ubuntu.
- Official ACP TypeScript SDK 2.15.0 with existing `ProviderAdapter`,
  `AdapterRegistry`, account/agent/session stores and orchestration. Streaming,
  native cancellation, history recovery and reported context usage are enabled.
- Native authentication status, plain `models`, supported `usage --json` and
  structured quota UI. Model availability does not imply verified tuning.

#### Execution boundary

Enable only conversation execution under the tested native custom-agent profile
and Orpheus-owned execution settings. Remove default executable components;
reject file/terminal/web/MCP/delegation tools. Deny every unexpected native
permission request. Keep broader modes, network tools, per-session model/effort
setters, steering and compaction disabled. Existing global executable
customizations block this profile; do not rewrite them.

Revalidate native Google OAuth identity, exact execution policy, original runtime
version and positive quota before prompts/retries. ACP must report the verified
Starter (`free-tier`) entitlement. Pin AI credit overages off in the owned native
settings, select no API provider and exclude ambient API credentials/ADC/project
and endpoint switches. Unknown versions/tiers, unavailable or exhausted quota,
changed authentication and unexpected tools block execution. Do not retry with
paid credits or API credentials. Binding/executable changes invalidate old thread
references and authorization; pending connections cannot survive an account stop.

The settings directory isolates execution configuration, not credentials. It
retains normal HOME and native OS credential storage. No Keychain client, copied
credential, extra OS user or multi-account isolation mechanism is introduced.

#### Deliberately unavailable

Production MCP collaboration and delegated execution remain disabled. The
explicitly approved read-only PoC proved existing host/bridge compatibility and
identity/one-time authorization; broader permission ceilings are unverified.
Future support must reuse that cross-platform transport and existing admission
and approval boundaries. Do not introduce a separate transport or approval path.

Only CLI 1.5.32 and Starter entitlement were live-verified on macOS. Broader
permissions, OS sandbox enforcement, other runtime versions/plans, actual quota
exhaustion and Windows/Ubuntu authenticated operation require further tests.
Cross-platform path/environment and official-SDK subprocess regressions are
included; they do not substitute for native OS live verification.

<a id="antigravity-feasibility"></a>

## Antigravity feasibility

Historical source: `docs/antigravity-feasibility.md`. Preserve its dates and verification limits.

### Google Antigravity: fourth-provider feasibility

Reviewed: 2026-12-17. Documentation review only (`antigravity.google/docs/cli/acp/`, `/docs/ide/extensions/acp/`, `/docs/cli/reference/`, `/docs/faq/`, `/terms/`, `/docs/cli/commands/usage`), plus inspection of Orpheus's existing provider contract and the three implemented adapters. No install, no authentication, no CLI execution, no code changes.

**Verdict: a viable fourth-provider candidate via its official ACP interface, with fewer open questions than Claude had, and none of them legal.** Unlike Claude's still-unresolved "hosting vs. SDK product" classification (`docs/claude-code-feasibility.md`), Antigravity's own Terms explicitly name and permit the exact integration shape Orpheus needs: wrapping the unmodified harness in a third-party UI via ACP, and using it as a subagent from another harness. What remains are narrow, answerable technical gaps (account isolation, exact ACP/quota schemas, CLI distribution), not a standing permission question. This report does not implement anything or change `ProviderAdapter`.

#### Confirmed permission basis

Antigravity's [Terms](https://antigravity.google/terms/) state that "running the unmodified Antigravity harness through its supported interfaces — such as wrapping it with a third-party user interface (e.g., via agent client protocol), calling it as a tool or subagent from another harness" is permitted, alongside "custom agents, MCP servers, skills, rules, hooks, plugins, or supported prompt extensions." This covers both halves of what Orpheus needs: a third-party chat surface over ACP, and agent-to-agent delegation through Orpheus's own MCP tools (`list_teammates`/`delegate_task`/`propose_plan`/`get_plan`).

The same Terms prohibit: using Antigravity entitlements/credentials (e.g. OAuth tokens) directly inside third-party software outside the official runtime; modifying or bypassing the runtime, or repurposing it as a raw model proxy; and sharing, pooling, or reselling entitlements across users. All three match Orpheus's existing posture for Claude/Codex/Copilot already — spawn the user's own unmodified binary, never touch its credential store, never pool accounts.

Per the [FAQ](https://antigravity.google/docs/faq/), personal Google Accounts — including the free tier — can use Antigravity on any individual plan, with Google One AI Pro/Ultra raising quota; no API key is required for subscription use. This is the same "no new paid key needed" shape as Claude Pro/Max and Codex's ChatGPT sign-in.

#### Documented technical fit

Full 20-dimension table in [`docs/provider-capabilities.md` §6](../../docs/provider-capabilities.md). Summary of what's confirmed vs. open:

| Concern                                        | Status                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Native auth / subscription                     | **Confirmed.** `agy login` / `agy acp --login` OAuth for personal Google Accounts and Gemini Enterprise; credentials cached and reused between CLI and ACP.                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Third-party ACP + agent-to-agent orchestration | **Confirmed**, explicitly, by name — see above. The one question Claude's process couldn't close is already closed here.                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ACP channel                                    | **Confirmed to exist**: `agy acp` is a stdio JSON-RPC server; JetBrains/Android Studio/Zed install it natively from the ACP Registry. **Open**: exact method names (`session/new`/`session/prompt`/`session/cancel`/`session/request_permission` or equivalent) aren't enumerated on the fetched pages — needs direct schema confirmation (ACP is Zed's open cross-vendor protocol; Google's implementation should conform to it, but must be checked, not assumed).                                                                                                            |
| Model / reasoning-effort discovery             | **Confirmed and well-documented**: `agy models [--json]`, `--model`/`/model`, `--effort low..max`/`/effort`. Better-documented than Claude's (no catalog command there).                                                                                                                                                                                                                                                                                                                                                                                                        |
| MCP integration                                | **Confirmed, same direction as today's architecture**: `--ide-mcp-port` lets the agent consume the _editor's_ MCP server — i.e. Orpheus stays the MCP server, Antigravity's agent is the client, exactly like Claude/Codex/Copilot today. No redesign of `mcpServerHost.ts` needed in principle; **open**: whether a TCP port specifically is required or whether ACP's own session parameters can carry MCP server definitions instead (cheaper to adopt if so).                                                                                                               |
| Quota retrieval                                | **Confirmed to exist, better than Claude's dead end**: `agy usage`/`agy quota --json` (CLI v1.5.22+) reports per-model-group remaining quota (percent or count) and reset time, structurally close to Codex's `account/rateLimits/read`. **Open**: exact JSON field names — treat as "needs live verification once installed," the same caveat Codex's quota shape carried before a live check corrected it. Also: unavailable when signed in via `GEMINI_API_KEY`, which independently argues for excluding that path.                                                         |
| Independent account isolation                  | **Open — the main technical gap.** No documented env var/flag equivalent to `CLAUDE_CONFIG_DIR`/`CODEX_HOME` was found for relocating `agy`'s credential/config store (`~/.gemini/antigravity-cli/settings.json`) per account. Until this is confirmed, Orpheus cannot claim independent multi-account support for this provider.                                                                                                                                                                                                                                               |
| Paid-usage / credential-fallback prevention    | **Risk identified, same shape as Claude's `AMBIENT_CREDENTIAL_ENV_VARS` fix.** A `modelProvider: "gemini"` setting plus `GEMINI_API_KEY` env var switches to direct pay-per-token billing, bypassing subscription login and losing `agy usage` visibility entirely. An adapter must strip/pin this off before every spawn. Full list of other ambient Google-credential env vars (ADC-style: `GOOGLE_APPLICATION_CREDENTIALS`, `GOOGLE_GENAI_USE_VERTEXAI`, `GOOGLE_CLOUD_PROJECT`, etc.) is unconfirmed from the fetched pages — needs the full config reference, not guessed. |
| CLI distribution / license                     | **Open.** Binary is `agy`; install method and license weren't stated on the fetched reference page. Doesn't block the integration shape (Orpheus only ever spawns the user's own separately-installed binary, same as Claude/Codex/Copilot), but the capabilities-matrix licensing row needs a real citation before it's written as fact.                                                                                                                                                                                                                                       |

#### Smallest recommended integration (for a future, separate implementation plan)

Depend on the user's own separately-installed `agy` executable, same as the other three providers. A new `src/providers/antigravity/` module would mirror the existing shape with no core redesign:

- `antigravityRuntime.ts` — PATH/standard-location detection and `--version` gating, modeled directly on `claudeRuntime.ts`'s `resolveClaudeExecutable()`/`readClaudeVersion()` (not Codex's npm-bundled-binary resolver, since `agy` isn't distributed that way).
- `acpClient.ts` — a JSON-RPC-over-stdio client against the ACP schema, modeled on `codex/jsonRpcClient.ts`'s pending-request/abort-signal shape, spawning `agy acp` per session.
- `antigravityAdapter.ts` — implements `ProviderAdapter`: `submitPrompt`/`streamResponse` over ACP prompt/update messages, `cancel` over ACP's cancellation method, `resolvePermissionRequest` over ACP's permission-request flow, `listModels` via `agy models --json`. `readQuota` capability starts `false` until the `agy usage --json` schema is live-verified — the same caution Claude's `readQuota: false` used while its own quota question was open.
- `antigravityAdapterRegistry.ts` — implements `AdapterRegistry`. Cannot claim independent per-account isolation until the config-directory question above is resolved; if no such mechanism exists, the registry must say so rather than assume it.
- Composition-root wiring in `src/extension.ts` (same shape as the other three), a `provider: 'antigravity'` discriminator threaded through `agentPermissions.ts` and `delegationAuthorization.ts`'s `delegationSecurity()`.
- No authorization gate analogous to Claude's `nativeExecutionAuthorization.ts` is assumed necessary by default — there is no unresolved legal classification driving that gate here. Whether any consent UI is still warranted (e.g. around the ACP permission-request flow, or first-time paid-usage confirmation) is a decision for the actual implementation plan, not asserted here.

This mirrors the existing `ProviderAdapter`/`AdapterRegistry` contract (`src/providers/provider.contract.ts`) without new abstractions: the registry/capability-flag pattern already accommodates a provider that under-implements some methods (quota, resume) and strongly implements others (model/effort discovery).

#### Required before implementation

1. Confirm an account-isolation mechanism for `agy` (config/credentials directory override) exists and how to invoke it — without this, multi-account support for this provider cannot be offered.
2. Confirm the full ambient-credential-env-var list to strip (beyond `GEMINI_API_KEY`) from Antigravity's own config/CLI reference docs.
3. Confirm `agy`'s install/distribution method and binary license.
4. Confirm the ACP method/schema names Antigravity actually implements (cross-reference the published ACP spec, or probe a live install, the way Codex's quota shape was corrected in `docs/provider-capabilities.md` §2b).
5. Confirm whether MCP wiring goes through `--ide-mcp-port` specifically or through ACP session parameters, to decide whether `mcpServerHost.ts` needs a TCP-port variant for this provider.
6. Live-verify `agy usage --json`'s actual field names once installed.

None of these are showstoppers, and none require asking Google for permission — the permission question Claude's process had to leave open is already answered in Antigravity's own published Terms.

<a id="claude-anthropic-clarification-request"></a>

## Claude anthropic clarification request

Historical source: `docs/claude-anthropic-clarification-request.md`. Preserve its dates and verification limits.

### Clarification request for Anthropic

Send as-is through [Anthropic's contact channel](https://claude.com/contact-sales) or to an existing Anthropic representative. Not sent yet — this file is the ready-to-send text; background and implementation detail live in [claude-native-f5.md](research.md#claude-native-f5) and are intentionally not repeated here.

Status update: `claude-native-f5.md`'s authorization boundary now cites Anthropic's published hosting-provision carve-out as the basis for enabling native execution, so sending this is no longer a precondition for that gate. It remains worth sending for an explicit, Orpheus-specific confirmation on the record.

---

> Subject: Scope confirmation for a VS Code extension that launches the user's own Claude Code CLI
>
> Orpheus is a local, GPLv3 VS Code extension with no mandatory backend and no inference resale. For Claude specifically, it would only ever launch the user's own, separately installed, unmodified Claude Code executable — never a bundled copy.
>
> - **Authentication:** users authenticate directly in the executable's own native terminal flow (`claude auth login`); every native authentication method stays available, including an existing Pro/Max subscription. Orpheus never extracts credentials, implements its own OAuth, or requires an API key.
> - **Billing:** users pay under their own existing agreement with Anthropic. Orpheus does not intermediate or resell usage, and does not fall back to any other payer automatically.
> - **Integration surface:** Orpheus drives the CLI through its documented print-mode (`-p`) streaming, explicit session resume, and cancellation, and additionally runs a local MCP server so a user can authorize delegation between Claude and the other coding-agent providers Orpheus supports, all inside one unified chat UI.
>
> Does this fall within the published runtime-hosting provision — including Pro/Max usage — or does Orpheus's unified-chat/MCP integration require separate approval under the SDK's third-party subscription restriction? Please confirm the permitted scope and any required agreements or additional conditions.

---

Record the written reply and any agreement it names in `src/providers/claude/claudeAccess.ts`'s authorization comment alongside the existing citation. No approval is inferred from silence or from how a third-party implementation behaves.

<a id="public-preview-stabilization-plan"></a>

## Public preview stabilization plan

Historical source: `docs/public-preview-stabilization-plan.md`. Preserve its dates and verification limits.

### First public preview stabilization plan

Work stopped by owner request on 2026-12-20. Preserved as investigation evidence;
not authorization for further work. The global activation gate has been removed.
See [DEVELOPMENT](../../DEVELOPMENT.md) for the restoration and unresolved risks.

Status: approved with refinements, 2026-12-19. Baseline: `e39e8cb`.
P0 implementation and verification: [ownership and credential filtering](research.md#public-preview-p0).
P1 implementation remains deferred for owner review. No active CI workflow or dependency change.

The preview should stabilize the four existing providers before adding providers
or orchestration features. Execution ownership is the first blocker.

#### Evidence and classification

The investigation follows the constitution, architecture, foundation spec/plan/tasks,
DEVELOPMENT and the [F5 discovery proposal](research.md#antigravity-f5-diagnostics).
The original foundation plan explicitly assumed one VS Code window. Activation
currently does not enforce that assumption.

##### Confirmed defects in the investigated baseline

P0 now prevents the cross-host cases through exclusive activation and corrects
credential filtering. Low-level stores remain single-instance components; they
are not advertised as independent cross-process transaction services.

| Finding                                              | Evidence                                                                                                                                                                                                      | Consequence                                                                                                                                          |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Another host interrupts live tasks                   | `extension.ts` starts `recoverInterruptedTasks()` unconditionally. `SessionStore` has no execution-owner check. Probe 1 reproduces the transition.                                                            | Opening a second window marks live work interrupted and pauses queues/plans. It does not stop the original provider.                                 |
| Concurrent session changes lose data                 | `FileStorage.write()` uses atomic rename, but `SessionStore.mutate()` serializes only one store instance. Probe 2 synchronizes two reads and loses one history entry.                                         | Atomic replacement does not make read/update/write transactional. History, thread bindings, plans and security settings share this pattern.          |
| Queue claims are not exclusive across hosts          | Two stores both return the same queued task as `dispatching` in probe 3. No owner or claim token is persisted.                                                                                                | Two hosts can dispatch the same task. Existing reservation checks do not establish claim ownership.                                                  |
| Cross-host revocation does not cancel admitted work  | Probe 4 revokes through another authorization instance; the admission signal remains active. An explicit subsequent `validate()` correctly denies it.                                                         | Local pending/admission sets do not notify another running host. Pre-dispatch revalidation is not ongoing revocation.                                |
| Concurrent grant changes can undo revocation         | Probe 6 forces two authorization instances to read the same synthetic grant document. A later grant write restores the revoked grant; `decision()` returns `allow`.                                           | The per-instance `exclusive()` queue does not protect shared SecretStorage read/update/write.                                                        |
| Repository writer reservations are local             | Probe 5 holds one fake provider turn open while a second orchestration submits an overlapping `workspaceWrite` turn.                                                                                          | `repositoryWriters` protects one orchestration instance, not all windows. No real repository write was executed.                                     |
| Generated tool names disagree                        | Probe 7 compares a Copilot introduction with registered MCP tools. `context.ts` names `delegate_to_agent`; MCP exposes `delegate_task`. Copilot also appends a conflicting instruction with the correct name. | The provider receives contradictory collaboration instructions. Codex MCP and Claude share the same introduction path.                               |
| Approved-plan description is stale                   | `propose_plan` says tasks must be delegated individually afterward. `startPlanExecution()` and the chat action implement sequential execution after an explicit user start.                                   | Approval remains inert, but the advertised next step is incomplete. `PlanTask` also retains an obsolete “no execution path reads dependsOn” comment. |
| Environment filtering retains mixed-case credentials | Probe 8 passes a synthetic `Anthropic_Api_Key` through `claudeEnvironment()`. Codex/Copilot launch paths also delete only exact uppercase names.                                                              | The sanitizer defect is reproduced. Windows credential fallback or billed usage was not exercised.                                                   |
| Declared Node minimum is too low                     | README/package root say 22.6+. Installed/locked Copilot SDK requires `^20.19.0                                                                                                                                |                                                                                                                                                      | >=22.12.0`; locked ESLint visitor keys requires `^20.19.0 |     | ^22.13.0 |     | >=24`. | The documented development minimum does not satisfy the locked dependency tree. |

The original investigation reproduced eight observations without authentication or inference.
P0 observations are now positive regressions under `tests/unit/storage`,
`tests/unit/extension` and `tests/unit/permissions`. The two P1 findings ("Generated tool
names disagree", "Approved-plan description is stale") are fixed per `tasks.md` T154/T155,
with regression coverage in `context.test.ts`, `handlePrompt.test.ts` and
`orpheusMcpTools.test.ts`. `crossWindow.probe.mjs`'s "CONFIRMED: MCP introduction names an
unregistered handoff tool" diagnostic below is now superseded by that fix (its no-argument
`buildAgentIntroduction` call no longer names a tool at all, so it no longer confirms
anything and should not be relied on):

```sh
node --experimental-strip-types --test experiments/public-preview/crossWindow.probe.mjs
```

The remaining diagnostic expects the deferred tool-name defect. Passing means
reproduction, not correctness. The positive P0 regressions use disposable files,
synthetic grants and fake providers. Two independent objects model separate hosts; a real two-process
and two-window acceptance run is still required. Convert each applicable observation
to an acceptance regression with the opposite expectation during implementation.

##### Potential risks, not demonstrated incidents

- Account/agent stores and Claude native workspace grants also lack cross-host
  transaction coordination. Lost updates or stale state are plausible; no real
  user account or credential was touched to reproduce them.
- Security-change hooks and configuration cancellation operate on local objects.
  Cross-window account removal, rebinding and permission narrowing need acceptance.
- Provider descendants may survive timeout, abort or host crash. Verify cleanup
  before allowing another owner to recover work or reuse a repository reservation.
- Separate VS Code profiles/storage roots or external tools can operate on the
  same repository. The current writer map is not an OS filesystem lock or sandbox.
- Packaging may differ from source execution because platform binaries and dynamic
  runtime loading are not all included by `.vscodeignore`/esbuild.

##### Missing verification

- Windows and Ubuntu native authentication, credential-store persistence,
  subprocess cleanup, MCP named pipes/Unix sockets and provider permission behavior.
  Injected-platform tests on macOS do not close these checks.
- Existing open F5 tasks: account/reload/isolation, cancellation and approvals,
  quota/context UI, queue/steering, revocation and sequential-plan recovery. Keep
  the valid open items in `tasks.md`; do not infer completion from fixture coverage.
- Minimum supported VS Code's embedded Node compatibility with bundled SDK code.
  A system Node upgrade does not upgrade the extension host.
- Actual quota-exhaustion and expired-native-auth billing fallback behavior. No
  exhaustion, paid credits or API usage was induced in this investigation.

#### Proposed implementation order

##### P0. Establish one execution and persistence owner

**Approved preview policy:** one active Orpheus extension
host per shared global-storage directory. Other windows show an explicit inactive
state and cannot mutate Orpheus state or launch providers. This enforces the
foundation's original single-window scope and avoids a cross-window execution
coordinator. Simultaneous active windows remain deferred.

Use a small local filesystem ownership mechanism with existing Node APIs. Acquire
ownership before recovery, account initialization, grant mutation or provider startup.
Gate all mutation paths, including background metadata refresh, previews that expire
grants, queue draining, plan actions and native authentication launches. A UI-only
execution check is insufficient. Leave the existing stores and authorization flow
in place behind the owner boundary.

Persist an owner identity and generation for recovery/claims. Fence stale callbacks
and releases so an old host cannot mutate a new owner's state. Release only after
provider and MCP cleanup. A slow heartbeat or elapsed timeout alone must not permit
takeover; uncertain ownership fails closed. Crash recovery must account for surviving
provider processes before replay or retry. Specify and test the stale-owner protocol
before implementation; do not silently delete a lock when its owner cannot be verified.

This policy protects hosts sharing that storage, not separate profiles, remote
hosts, external editors or arbitrary OS processes. Document that boundary. Broader
repository coordination needs a separate reviewed design if simultaneous ownership
across storage scopes becomes a requirement.

Acceptance: real child-process contention; second activation does not recover or
write; no lost updates/double claims; no concurrent grant writer; owner-window
revocation cancels the admitted child; graceful release and crash recovery; stale
completion cannot release/overwrite another generation; no overlapping writers
within the supported scope. Retain all existing single-host security tests.

If simultaneous active windows are required for the preview instead, this phase
must expand to cross-process transactions, owner-scoped claims, revocation delivery
and canonical overlapping repository reservations. Do not implement only a recovery
check and describe multi-window safety as solved.

##### P0. Close credential-environment gaps

Make narrow changes in each existing provider launcher. Reuse Antigravity's tested
case-normalization principles without extracting a new generic service. Remove
ambient credential/backend overrides case-insensitively on Windows; preserve native
profile/session variables and one effective PATH key. Cover auth and inference
launches, inherited duplicates and runtime-directory overrides with synthetic values.
Do not extract native credentials, relax authentication checks or add billing fallback.

Acceptance: no forbidden key reaches a Windows fixture child; macOS/Ubuntu behavior
and existing native authentication remain intact. Distinguish this test from proof
of a provider's own saved-credential fallback behavior.

##### P1. Align collaboration instructions with actual tools

Resolve the active collaboration mechanism from actual adapter/MCP readiness, not
only the Codex setting. Generate the correct handoff instruction for dynamic tools,
MCP or disabled collaboration. Reuse the current introduction/roster builders and
shared delegation path. Do not edit user-authored instructions or stored transcripts.
Check resumed-thread handling so changed generated guidance is delivered safely.

Review every generated roster, adapter-added instruction, tool description and plan
comment together. Explain proposal → user review/approval → explicit Start execution;
approval grants no execution authority. Describe sequential dependencies, pause,
resume/cancel and interrupted-task retry accurately. Do not advertise parallelism,
replanning or agent-controlled approval/start. Preserve the implemented coordinator
self-task path without turning it into an authorization exemption.

Acceptance: contract tests compare advertised names/capabilities with each actual
transport, including Codex MCP failure/fallback, Copilot, Claude and restricted Gemini.
Plan tests prove approval alone starts nothing and user-started tasks retain current
per-task authorization, ceilings and cancellation.

##### P1. Separate discovery, availability and eligibility

Reuse host-bound account/thread/session identity, immutable agent IDs and the
existing directed authorization/permission checks. Do not use global MCP enablement,
session participation, a missing grant or an alias in instructions as metadata consent.

**Visibility design remains deferred.** The owner prefers simple user-controlled,
workspace-scoped visibility, not another directed grant subsystem. Keep existing
`list_teammates` eligible-only behavior for compatibility until that policy/API is
reviewed. Reuse the current identity and delegation authorization infrastructure; do not equate
an execution grant with a new discovery grant or invent an automatic migration.

For authorized peers only, return minimal identity (alias/provider), cached
availability (`ready`, `unavailable`, `unknown`) and a separate eligibility result
(eligible, approval required, blocked) with a sanitized reason. Do not connect or
authenticate to answer discovery. A disconnected transport is not proof of provider
unavailability. Unknown or invalid state must never produce execution eligibility.
Omit unauthorized peers entirely, including counts, placeholders and exclusion reasons.
Never return account identities, credentials, instructions, history or native IDs.

Retain current execution revalidation and permission intersections. In the recorded
five-agent case, `@rev`/`@coder` have a read-only/no-network inherited ceiling:
Codex receivers support it; Claude/Copilot receivers do not; Gemini delegation is
disabled. The caller itself is omitted. Grants are directional, not reciprocal or
transitive. Authorized discovery may explain those distinctions; it must not make
the blocked receivers executable or require agents to be recreated.

Acceptance: five-agent matrix, reverse/transitive denial, visibility denial with
zero metadata leakage, approval-required vs blocked, unavailable vs unknown, stale
snapshots followed by execution revalidation, and identical MCP/generated guidance.
Fix the separately recorded misleading “Needs reauthentication” and development-host
labels using actual provider readiness reasons.

##### P1. Complete provider and package acceptance

| Provider             | Preserve                                                                                                                                                                                 | Required before claiming public-preview support                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Codex                | SIWC or restored native login, pinned app-server protocol and credential-protection profiles (T160).                                                                                     | Real cancel/resume/approval/queue/plan checks; account refresh/remove/rebind; MCP/dynamic parity; packaged native binary startup on each target OS/architecture. Verify descendant cleanup.                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Copilot              | Existing device login/SDK/MCP and strict receiver-ceiling refusal.                                                                                                                       | OneAuth/platform-runtime distribution resolved (2026-12-22): the bundled CLI binary is spawned via RuntimeConnection.forSpawnedStdio instead of the in-process FFI runtime; the OneAuth-bearing package is never resolved on that path and stays permanently excluded from the VSIX (verified against the SDK's own spawn logic, plus an unauthenticated and an authenticated PoC). Remaining: inspect actual VSIX contents and clean-machine startup on the other five release targets (only darwin-arm64 is locally verified); verify native cancellation/auth persistence and callback limits. Do not widen default permissions to make restricted delegation pass. |
| Claude               | Separately installed unmodified CLI, native auth, scoped native-execution consent, development-host gate.                                                                                | Retain the recorded published authorization basis without claiming Orpheus-specific approval. Complete T144/T145 and expiry/fallback/isolation checks. A public-build gate change needs separate approval and acceptance; no OS sandbox or quota/model discovery claim.                                                                                                                                                                                                                                                                                                                                                                                                |
| Gemini (Antigravity) | Official ACP SDK, one native Google account/many sessions, CLI 1.5.32 Starter gate, owned restricted profile, fresh identity/quota, AI credits off and ambient API credentials excluded. | Windows/Ubuntu native acceptance, policy integrity and cancellation/recovery. Exhausted/unknown entitlement must block admission. Actual expiry/exhaustion fallback remains unverified. Keep native executable tools, production MCP/delegation, tuning, steer and compact disabled.                                                                                                                                                                                                                                                                                                                                                                                   |

Use disposable workspaces and explicitly authorized native sessions for live checks.
Do not alter existing saved authentication/settings or induce paid fallback to test it.
A source-only or development-only provider must remain labeled as such in the preview;
passing unit tests does not clear a packaging or live-security gate.

##### P1. Add ordinary CI after portable fixture corrections

There is no current GitHub Actions workflow. Proposed matrix: one Node 24 job on
each of macOS, Ubuntu and Windows, with the existing npm commands. No provider
secrets, live sign-in, Marketplace publishing or real inference.

Draft only; activate after review:

```yaml
name: CI
on: [push, pull_request]
permissions:
  contents: read
jobs:
  checks:
    strategy:
      fail-fast: false
      matrix:
        os: [macos-latest, ubuntu-latest, windows-latest]
    runs-on: ${{ matrix.os }}
    env:
      ORPHEUS_LIVE_CODEX: '0'
    steps:
      - uses: actions/checkout@v6
      - uses: actions/setup-node@v7
        with:
          node-version: '24'
          cache: npm
      - run: npm ci
      - run: npm run compile
      - run: npm run typecheck
      - run: npm run lint
      - run: npm run format:check
      - run: npm test
```

GitHub documents [Node setup and matrix testing](https://github.com/actions/setup-node)
and the [Node CI sequence](https://docs.github.com/en/actions/tutorials/build-and-test-code/nodejs).
Pin reviewed action release SHAs when implementing. The draft has not run on GitHub.

Before enabling: replace unguarded POSIX executable fixtures in activation/metadata
checks with portable fixture launches. The Antigravity lifecycle test explicitly
skips Windows today; add equivalent Windows coverage rather than counting that skip
as acceptance. Exercise Windows named pipes and termination as real processes.
Quote both test globs in the existing npm test script so Node, rather than the shell,
selects files consistently; [Node documents this portability requirement](https://nodejs.org/api/test.html#running-tests-from-the-command-line).
Do not skip failing security tests to obtain a green matrix.

##### P2. Reconcile documentation and dependency metadata

- Agree the development Node floor. Proposed supported range: `^22.13.0 || >=24`,
  with Node 24 for the minimal matrix. Verify the minimum separately before claiming
  it tested. Align README, package/lock root metadata and foundation tooling notes.
  Independently verify VS Code 1.106's embedded runtime against runtime dependencies;
  change the VS Code minimum only if required by actual compatibility evidence.
- Replace the outdated roadmap's future-provider list with current four-provider
  boundaries, this stabilization order and explicitly deferred work. Preserve
  completed feasibility reports as evidence, not current instructions.
- Reconcile architecture/security/spec summaries with later amendments: implemented
  security code, Claude scoped native authorization, Gemini restricted ACP,
  current MCP tools and approved sequential execution. Keep valid open acceptance
  tasks open; label superseded historical statements rather than treating them as policy.
- Correct README's “Copilot CLI/SDK are proprietary” wording: the SDK declares MIT;
  native CLI and embedded OneAuth redistribution are separate questions. Audit
  the actual bundle/license inventory rather than inferring it from npm metadata.
- Update untrusted-workspace manifest text that mentions only Codex/Copilot. Repair
  the two missing prompt-queue-plan links. Resolve the pre-existing formatting
  warning in `antigravity-feasibility.md` without changing its findings.

#### Verification from this investigation

macOS, Node 25.4.0, npm 11.7.0:

- Eight isolated diagnostic probes reproduced the listed behaviors.
- `npm run compile`, `npm run typecheck` and `npm run lint` passed.
- Offline suite: **518 passed, 3 skipped**, using
  `ORPHEUS_LIVE_CODEX=0 node --experimental-strip-types --test --test-concurrency=1 tests/unit/**/*.test.ts tests/integration/**/*.test.ts`.
  The initial restricted run failed on local-socket/native-process permissions;
  the completed rerun allowed those test facilities. Skips: live Codex and two
  disabled native-Codex account tests.
- Whole-tree formatting remains blocked only by the existing
  `docs/antigravity-feasibility.md` warning. New/edited artifacts are checked separately.
- No Windows/Ubuntu, Node 24/minimum-Node, packaged VSIX or live provider acceptance
  was run. No authentication, credential contents or existing saved settings were accessed.

#### Review decisions and release gate

The owner approved one active host per shared storage and conservative crash recovery
after a verified OS restart. Simultaneous multi-window execution remains deferred. Approve metadata visibility separately
before broadening discovery. Source/development-only provider restrictions remain in force. Node 24 is approved
as the CI baseline; CI and package implementation remain outside this P0 milestone.

Implement in that order, with targeted tests alongside each fix. Release requires
owner/crash/revocation regressions, accurate tool contracts, the three-OS offline
matrix, a truthful provider capability/package inventory and live acceptance for
all advertised OS/provider configurations. Unsupported combinations remain gated.

Deferred: additional providers, multi-window coordination, Gemini multi-account or
broader tools, native Codex re-enablement, parallel plan dispatch, adaptive routing,
replanning, workflow engines and broad architectural refactoring.

<a id="poc-plan"></a>

## Poc plan

Historical source: `docs/poc-plan.md`. Preserve its dates and verification limits.

### Minimal Technical Proof-of-Concept Plan

Purpose: convert the highest-risk **[A]**-tagged (Assumption/Unresolved) findings in `docs/provider-capabilities.md` into experimentally verified facts, and prove the core architectural bet in `docs/architecture.md`, before any MVP implementation work is scoped in detail. This plan describes what the PoC validates and how: it is not itself an implementation and should not be started without separate approval, per the discovery-phase restriction on production code.

#### Scope (deliberately minimal, matches the product brief's instruction)

1. **One provider integration**: Codex, via the app-server. Chosen because it's the only provider with an explicit, documented, open-source-sanctioned subscription-orchestration path (SIWC), removing the legal/ToS uncertainty that would otherwise gate even a throwaway spike.
2. **Multiple logical agents using the same account**: two Orpheus-level agent aliases, both bound to one Codex account, proving the agent/account separation has no provider-native blocker.
3. **Independent sessions**: two separate chat sessions, each with its own provider thread reference, proving sessions don't bleed state into each other.
4. **Prompt execution**: a real round trip: prompt in, streamed response out, via the app-server protocol, not the CLI's interactive mode.
5. **Basic delegation**: one agent handing a task to the other within a session, with only task-relevant context passed, not the full transcript.

#### Specific unresolved questions this PoC should settle

From `docs/provider-capabilities.md` §2 (the corrected app-server section):

- Does `account/rateLimits/read` return meaningful data when authenticated via a SIWC `ACCESS_TOKEN` (as opposed to a native ChatGPT-login session)? This was flagged as unresolved by docs alone.
- Does a single app-server process reliably support multiple concurrent threads (one per Orpheus agent alias) without cross-talk, as the docs imply but don't explicitly stress-test?
- Does `turn/interrupt` cleanly cancel a thread's in-flight turn without corrupting that thread's resumability?

From `docs/architecture.md`:

- Does the "session holds a reference to the provider's native thread" model actually work end-to-end across a process restart (app-server relaunch), or does something about thread resumption require the original process?

#### What the PoC explicitly does NOT need to answer

- UI framework choice (a bare CLI harness or minimal test script driving the app-server is sufficient for this PoC: no VS Code extension UI needs to exist yet).
- Persistence technology choice (in-memory or a flat file for the PoC's own bookkeeping is fine).
- Claude or Copilot integration (deferred per the roadmap).
- Automatic/adaptive routing (only manual delegation is in scope).

#### Success criteria for the PoC

- A single authenticated Codex account drives two independently addressable agent aliases.
- Two sessions run without state leaking between them.
- A prompt submitted to one alias streams back a response attributable to that alias.
- A manually delegated task reaches the second alias with task-relevant context only, and the second alias's response completes the delegated task within the same session.
- Each of the "specific unresolved questions" above is answered with an observed result (pass/fail/unexpected-behavior), not left as a docs-only assumption.

#### Explicit restrictions carried over from the discovery phase

No dependency installs beyond what's strictly needed to run the PoC itself (the Codex CLI, since the app-server ships with it) are made without the user's separate approval to actually start building. This plan is a proposal for what Phase 0 of the roadmap should do, not an authorization to begin it.

<a id="claude-code-feasibility"></a>

## Claude code feasibility

Historical source: `docs/claude-code-feasibility.md`. Preserve its dates and verification limits.

### Claude Code: third-provider feasibility

Reviewed: 2026-12-16. Documentation and code inspection only; no implementation, installation, authentication, inference, or credential access.

**Implementation follow-up, 2026-12-17:** [Native CLI preparation](research.md#claude-native-f5) is approved and guarded; it does not resolve the authorization question below. Only executable/version detection has run against the original runtime. Authentication and subscription inference remain blocked; all live F5 acceptance is open.

**Separate OAuth design:** [Platform OAuth assessment and plan](research.md#claude-platform-oauth-feasibility) distinguishes official public-client identity sign-in from linked API billing. This is not permission to reuse subscription tokens or clear the native gate. Linked-billing use with Claude Code has its own explicit authorization requirement.

**Verdict: a viable runtime-hosting candidate, with a specific integration-scope question still open.** The previous blanket subscription blocker is too broad. Hosting the original runtime has an express permission path. Orpheus's unified chat and delegated execution still need clarification against the SDK restriction before implementation. This report does not change FR-008 or approve a provider implementation.

**Confirmed hosting conditions.** Anthropic permits products to preinstall or run Claude Code under its Commercial Terms, provided the binary remains unmodified and all built-in authentication methods remain available. End users authenticate themselves; the host cannot pay for, resell, or intermediate their usage. The policy expressly includes users signing into hosted binaries with their own subscriptions. It does not impose separate prior approval for hosting that satisfies those conditions. [Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance#can-customers-offer-claude-code-in-their-products).

**Remaining boundary.** The Agent SDK overview still requires approval for third-party products offering claude.ai login or subscription limits. Its programmatic CLI documentation also describes `claude -p` as SDK usage. Keeping the binary intact is therefore insufficient evidence that every custom harness qualifies as hosting. Treat Orpheus's custom chat plus automated MCP delegation as an unresolved classification, not confirmed permission or a confirmed prohibition. Subscription-backed SDK product use requires Anthropic's approval unless Anthropic confirms this exact hosting arrangement is covered. [SDK overview](https://code.claude.com/docs/en/agent-sdk/overview#get-started), [programmatic CLI](https://code.claude.com/docs/en/headless).

The host's Commercial Terms obligations and the user's subscription agreement are separate. Commercial Terms permit customer-facing products but retain use restrictions, including competing products and resale. Consumer Terms restrict automated access except where expressly permitted; the hosting permission must not be generalized into permission to automate Claude's web service. Free/open-source distribution does not itself exempt Orpheus. [Commercial Terms, A.1 and D.4](https://www.anthropic.com/legal/commercial-terms), [Consumer Terms, §3](https://www.anthropic.com/legal/consumer-terms).

**Documented technical fit.** These are documented mechanisms, not results from an Orpheus PoC:

| Concern                  | Official mechanism and Orpheus implication                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Native authentication    | Run the original `claude` login/setup in a user-controlled terminal. `claude auth status` reports status without exporting tokens. Keep only the runtime-directory handle in Orpheus; never parse credentials, Keychain entries, or browser sessions. [Authentication](https://code.claude.com/docs/en/authentication), [CLI reference](https://code.claude.com/docs/en/cli-reference).                                                  |
| Existing subscriptions   | Pro/Max/Ultra and Team/Enterprise sign-in are documented, subject to entitlement and administrator policy. No new API key is technically required for native subscription use. [Authentication](https://code.claude.com/docs/en/authentication).                                                                                                                                                                                         |
| Independent accounts     | One `CLAUDE_CONFIG_DIR` per account isolates settings, history, subscription login and associated Keychain entry. Keyless Console logins are an explicit isolation exception; do not promise equivalent isolation for them. Separate directories are not an OS security boundary. [Authentication](https://code.claude.com/docs/en/authentication#log-in-with-multiple-accounts).                                                        |
| Submission and streaming | `claude -p` with `--output-format stream-json --verbose --include-partial-messages`; translate text/tool/result/error events into `StreamEvent`. Inspect results as well as exit status. [Programmatic CLI](https://code.claude.com/docs/en/headless).                                                                                                                                                                                   |
| Independent sessions     | Assign a UUID with `--session-id`, persist it as the provider `threadRef`, and resume that exact ID with `--resume`. Avoid “most recent” continuation for agent identity. [CLI reference](https://code.claude.com/docs/en/cli-reference).                                                                                                                                                                                                |
| Cancellation             | SIGINT ends a turn; SIGTERM exits 143 with the turn unfinished. SDK `interrupt()` is available for streaming input. Verify process cleanup and cancellation of pending approvals; never record a killed process as completed work. [Programmatic CLI](https://code.claude.com/docs/en/headless#stop-a-run-with-sigterm).                                                                                                                 |
| Permissions              | CLI `--permission-prompt-tool` routes non-interactive approvals to an MCP tool; SDK exposes `canUseTool`. Auto-approved operations can bypass the callback. A prompt bridge alone does not enforce a ceiling. [CLI reference](https://code.claude.com/docs/en/cli-reference), [SDK permissions](https://code.claude.com/docs/en/agent-sdk/permissions).                                                                                  |
| Model selection          | `--model` and `--effort` select supported settings. SDK `supportedModels()` provides discovery; the CLI model picker is not a documented JSON catalog command. Start CLI `listModels: false`; do not invent catalog entries or effort support. [CLI reference](https://code.claude.com/docs/en/cli-reference), [TypeScript reference](https://code.claude.com/docs/en/agent-sdk/typescript).                                             |
| MCP collaboration        | Load Orpheus's existing local stdio bridge through `--mcp-config`. MCP provides tools, not cross-provider authorization. Reuse Orpheus consent, directed grants, task ownership, cancellation and writer reservations. [MCP](https://code.claude.com/docs/en/mcp), [CLI reference](https://code.claude.com/docs/en/cli-reference).                                                                                                       |
| Quota and costs          | No independent account-quota read was established: keep `readQuota: false`. However, current `rate_limit_event` messages can report status, utilization and reset time. The previous “retry events only” finding is incomplete. Cost estimates are not remaining subscription allowance. [TypeScript reference](https://code.claude.com/docs/en/agent-sdk/typescript#sdkratelimitevent), [costs](https://code.claude.com/docs/en/costs). |
| Compaction and steering  | Preserve runtime auto-compaction. Initially leave explicit compaction and steering disabled until their exact programmatic behavior meets the existing contract; a native command or queued prompt alone does not establish that. [Programmatic CLI](https://code.claude.com/docs/en/headless).                                                                                                                                          |

**Permission compatibility is the main engineering gate.** Claude's Bash sandbox is off by default, covers shell tools, and excludes built-in file tools, hooks and local MCP servers. Anthropic explicitly says it is not a security boundary. File-tool directory restrictions add controls but exclude shell commands, MCP and hooks. Neither `plan` nor `acceptEdits` establishes equivalence to Orpheus's `readOnly`/`workspaceWrite`/network policies. [Sandboxing](https://code.claude.com/docs/en/sandboxing), [file-tool restrictions](https://code.claude.com/docs/en/permissions#block-file-tool-reads-and-writes-outside-the-working-directories).

Use the existing `canEnforceDelegation` gate to reject any unproven inherited tuple. Do not copy Copilot's unrestricted tuple as an assumed Claude policy or relax caller permissions to make delegation work. Permission hooks used as enforcement must also block on failure; current command hooks support `onFailure: "block"` from v2.1.295. Project startup hooks execute under `-p` without an interactive trust dialog, so Orpheus's existing Workspace Trust gate remains necessary. [Hooks](https://code.claude.com/docs/en/hooks#block-the-action-when-a-hook-fails), [programmatic startup](https://code.claude.com/docs/en/headless#start-faster-with-bare-mode).

For approval UI integration, prefer a host-side `PermissionRequest` hook bridge with runtime-supplied request context over exposing an ordinary agent-callable tool that could approve its own requests. The MCP prompt-tool option is documented, but its protection against direct agent invocation needs verification before adoption. A bridge must correlate the live request and accept decisions only from the user; unknown, stale, cancelled or failed requests cannot grant permission. [Hook inputs and decisions](https://code.claude.com/docs/en/hooks#permissionrequest), [prompt-tool result contract](https://code.claude.com/docs/en/errors#permission-prompt-tool-returned-an-invalid-result).

**Smallest recommended integration, after scope confirmation.** Depend on the user's separately installed, original `claude` executable. Add a Claude adapter and account registry using existing patterns, with one account directory and one active subprocess per native session. Start with one prompt per process, explicit session resume, streamed output and SIGINT cancellation. Use documented CLI flags; do not reproduce the runtime or depend on undocumented extension/control interfaces. Do not use `--bare`: it excludes subscription login and hooks. [Programmatic CLI](https://code.claude.com/docs/en/headless).

Preassign the session UUID and bind the existing `createMcpServerHost(..., boundThreadId)` to it before the first turn, as Copilot already does. Claude need not supply Codex's `_meta.threadId`. Persist the binding through `onThreadReady`; recreate the bridge and reapply permissions on resume. This is a proposed reuse of inspected code, pending real validation. Keep collaboration unavailable until identity, approvals, cancellation and an enforceable permission tuple are proven. Unsupported direct-execution policies must also fail closed.

The current `ProviderAdapter`/`AdapterRegistry`, capability flags, session references and `registryFor()` dispatch accommodate this without a core redesign. Provider ID, account/UI registration and provider-specific permission presentation still need focused wiring. Candidate capabilities are cancellation/resume, with permission resolution enabled only after validation; quota, model enumeration, steering and explicit compaction remain disabled initially. Do not ship a new generic abstraction or SDK dependency for this first path.

**Licensing and distribution.** Claude Code and the TypeScript Agent SDK publish proprietary Commercial Terms notices; the Python wrapper has an MIT license, which does not relicense its runtime. The hosting policy supports preinstallation under conditions, so the old claim of a universal vendor prohibition is overstated. Orpheus nevertheless has its own explicit constitutional ban on bundling proprietary Claude components. Keep the executable outside the VSIX and ship only Orpheus's adapter; do not assert that process separation establishes general GPL compatibility. Bundling requires a separate license review and approved constitutional amendment. [Claude Code license](https://raw.githubusercontent.com/anthropics/claude-code/main/LICENSE.md), [TypeScript SDK license](https://raw.githubusercontent.com/anthropics/claude-agent-sdk-typescript/main/LICENSE.md), [Python SDK license](https://raw.githubusercontent.com/anthropics/claude-agent-sdk-python/main/LICENSE).

Describe factually that Orpheus runs Claude Code; avoid Anthropic logos, endorsement claims, and making the name part of Orpheus's own feature branding. SDK-agent branding has separate restrictions. [Hosting branding rules](https://code.claude.com/docs/en/legal-and-compliance#can-customers-offer-claude-code-in-their-products), [SDK branding](https://code.claude.com/docs/en/agent-sdk/overview#branding-guidelines).

Preserve native authentication choices and administrator controls. Never enable API fallback, usage credits, purchases or overages automatically; exhaustion must surface for the user to resolve. No pooled accounts or rate-limit evasion. Existing user-enabled paid usage can still incur charges, so subscription compatibility is not a promise of zero cost. [Usage credits](https://code.claude.com/docs/en/costs#add-usage-credits-to-your-subscription).

Orpheus hosting does not change the user's data policy: consumer training preferences and account-specific retention still apply, and native transcripts are stored locally in plaintext. Do not claim commercial privacy or zero retention for a consumer subscription. Cross-provider task sharing remains subject to existing Orpheus authorization. [Data usage](https://code.claude.com/docs/en/data-usage).

**Required clarification before implementation.** Ask Anthropic to confirm whether a local GPLv3 VS Code extension may launch a user-installed, unmodified `claude -p`, render its stream in a unified chat, and attach per-session Orpheus MCP delegation, while all sign-in and credential storage remain entirely native. Is this covered hosting, or does it require product-specific approval under the SDK subscription restriction? No inquiry was sent. If approval is required, obtain it; API billing is not an authorized fallback for this task.

**Verification and project status.** Inspected the supplied and installed Global Engineering Rules, constitution, provider research, architecture, security notes, FR-008, DEVELOPMENT handoff, provider contract, Copilot adapter/registry, composition root and MCP identity binding. Existing Claude findings in the capability/feasibility/security documents and FR-008 need reconciliation in an approved implementation plan; historical entries do not establish current permissions. No constitution/spec changes are made here. No runtime tests ran because this is a documentation-only feasibility review. A later authorized PoC must verify fresh native login, two isolated accounts, concurrent distinct sessions, restart/resume, streaming, cancellation, denied writes/network access, approval bridge failures, forged MCP identity and unchanged delegation gates before advertising capabilities.

#### Third-party comparison: 2026-12-17

Static inspection of public source snapshots and documentation; no third-party code was installed or executed. Feima snapshot: `91b8c053d1d5b7b75f019de0c490eca4f0075278`; Universal Chat Provider: `27adf641b44a511478631174ba4e0915cc9386ad`; its CLIProxyAPI dependency was inspected separately at `b2b8f863e3a867de90e219f162b455b4d41f7bae`. These are repository snapshots, not proof of what every installed release ships.

| Project                 | Authentication and communication actually inspected                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Comparison with Orpheus                                                                                                                                                                                                                                                                              |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Feima Copilot           | Native mode calls Agent SDK `query()`, points `pathToClaudeCodeExecutable` at the local binary, inherits native authentication, streams SDK messages and resumes saved sessions. Its separate proxy mode overrides the upstream to use Copilot/BYOK models; that is not Claude subscription reuse. [Guide](https://docs.feimacode.com/guides/use-claude-code-subscription-in-vscode/), [options](https://github.com/feimacode/feima-copilot-llms-extension/blob/91b8c053d1d5b7b75f019de0c490eca4f0075278/src/extension/agents/claude/claudeOptionsBuilder.ts#L145), [query loop](https://github.com/feimacode/feima-copilot-llms-extension/blob/91b8c053d1d5b7b75f019de0c490eca4f0075278/src/extension/agents/claude/claudeParticipant.ts#L359). | Closest runtime-hosting example, but uses the proprietary SDK library and ambient login. Orpheus proposes direct CLI supervision and an explicitly isolated native login per account. Feima's implementation supplies no authorization for Orpheus.                                                  |
| Universal Chat Provider | Registers a model provider backed by CLIProxyAPI. Its management client requests proxy-owned OAuth login. CLIProxyAPI exchanges and stores Claude tokens and sends HTTP requests upstream itself; this is not supervising the original Claude agent runtime. [Login client](https://github.com/maxdewald/vscode-universal-chat-provider/blob/27adf641b44a511478631174ba4e0915cc9386ad/src/cliproxy/api/management-client.ts#L151), [token handling](https://github.com/router-for-me/CLIProxyAPI/blob/b2b8f863e3a867de90e219f162b455b4d41f7bae/sdk/auth/claude.go#L188), [HTTP executor](https://github.com/router-for-me/CLIProxyAPI/blob/b2b8f863e3a867de90e219f162b455b4d41f7bae/internal/runtime/executor/claude_executor_execute.go#L31).   | A model-access proxy, with the consuming client providing the agent workflow. Its token intermediation and advertised account load balancing differ from Orpheus's runtime/account boundaries. Reject this approach for Orpheus.                                                                     |
| Claude Commit 2         | Both the supplied `m0n0t0ny/claude-commit-2` repository and the Marketplace-linked `m0n0t0ny/claude-commit` repository returned 404. Inspected public VSIX **1.0.3**, specifically `extension/out/extension.js`: shell pipeline into `claude --print --model sonnet --output-format json --dangerously-skip-permissions`, inherited environment, buffered output and a 60-second timeout. [Listing](https://marketplace.visualstudio.com/items?itemName=m0n0t0ny.claude-commit-2), [published package](https://marketplace.visualstudio.com/_apis/public/gallery/publishers/m0n0t0ny/vsextensions/claude-commit-2/1.0.3/vspackage).                                                                                                              | Demonstrates one-shot CLI invocation with existing native authentication, not streaming sessions, independent accounts, MCP collaboration or an approval bridge. Do not copy its permission bypass or shell-command construction. The unavailable repository's current source could not be reviewed. |

**Authorization evidence.** No public Anthropic approval, partnership grant, or explicit citation of the runtime-hosting provision was found in the inspected project documentation/source or targeted public searches. This is an evidence limit, not proof that no private agreement exists. Feima and Claude Commit describe native-login reuse; classifying that as reliance on the hosting clause would be our inference, not their documented legal basis. Universal Chat Provider explicitly warns about possible terms violations and suspension, and disclaims Anthropic affiliation. [Marketplace warning](https://marketplace.visualstudio.com/items?itemName=maxdewald.universal-chat-provider).

The published hosting provision applies to the original unmodified runtime and native sign-in; it does not authorize an independent OAuth/token proxy by analogy. The existing SDK subscription restriction remains relevant to Feima's approach and to any SDK variant proposed for Orpheus. None of these projects resolves the specific hosting-versus-product-integration question above. [Anthropic legal conditions](https://code.claude.com/docs/en/legal-and-compliance), [SDK restriction](https://code.claude.com/docs/en/agent-sdk/overview#get-started).

**Useful mechanisms and limits.** Feima uses documented `createSdkMcpServer()`/`tool()` to expose VS Code tools in-process, and `supportedModels()` for discovery. These are supported SDK APIs, not a separate subscription entitlement. The first report already identified SDK model discovery; Feima adds an implementation example, not evidence that a catalog proves account entitlement. Its discovery query sets an extension `CLAUDE_CONFIG_DIR` while native inference inherits the environment, so matching authentication contexts would require validation. [Tool bridge](https://github.com/feimacode/feima-copilot-llms-extension/blob/91b8c053d1d5b7b75f019de0c490eca4f0075278/src/extension/agents/claude/clientToolMcpServer.ts), [model query](https://github.com/feimacode/feima-copilot-llms-extension/blob/91b8c053d1d5b7b75f019de0c490eca4f0075278/src/extension/agents/claude/claudeModelProvider.ts#L89), [official custom tools](https://code.claude.com/docs/en/agent-sdk/custom-tools).

Do not adopt Feima's assertion that `allowDangerouslySkipPermissions: true` makes `canUseTool` the sole approval authority. Current official documentation says the flag enables switching to bypass mode; auto-approved calls still skip `canUseTool`. [Feima comment](https://github.com/feimacode/feima-copilot-llms-extension/blob/91b8c053d1d5b7b75f019de0c490eca4f0075278/src/extension/agents/claude/claudeOptionsBuilder.ts#L207), [official option semantics](https://code.claude.com/docs/en/agent-sdk/typescript#options).

One overlooked official surface is **`claude mcp serve`**: other applications can consume Claude Code's tools over stdio. Anthropic states that this exposes tools only and requires the client to implement confirmation. It is not a conversational agent/session API and cannot replace `submitPrompt`/`streamResponse` while preserving Claude Code's own agent loop. [Official MCP server documentation](https://code.claude.com/docs/en/mcp#use-claude-code-as-an-mcp-server).

**Recommendation unchanged:** use the original user-installed CLI, native account flows, isolated sessions and the existing Orpheus MCP bridge, subject to the recorded Anthropic scope clarification and permission-enforcement validation. No new officially documented subscription authorization mechanism was established by these examples. No credentials were accessed, no inference or runtime tests ran, and no implementation or commit was made.

<a id="coordination-feasibility-spike"></a>

## Coordination feasibility spike

Historical source: `docs/coordination-feasibility-spike.md`. Preserve its dates and verification limits.

### Coordination feasibility spike

Work stopped by owner request on 2026-12-20. Preserved as investigation evidence;
not authorization for further work. The global activation gate has been removed.
See [DEVELOPMENT](../../DEVELOPMENT.md) for the restoration and unresolved risks.

Status: spike complete on macOS, 2026-12-19. Production adoption needs review.
No database, dependency, service installation or persistence migration was introduced.
The current production global lock remains unchanged.

#### Recommendation

Use two different lifetimes rather than a custom transaction engine:

- Reuse scoped P0 reservations for conversation execution and uncertain native
  resources. One conversation owner can run multiple independent agents.
- Consider a kernel-held, exclusive loopback endpoint for **short metadata critical
  sections**, retaining existing atomic JSON replacement. This is the smallest
  dependency-free candidate demonstrated here. It is not yet a production choice:
  endpoint agreement and Windows/Ubuntu verification are prerequisites.

The listener lives in the participating process only while it holds the mutex. It
serves no requests, transfers no application data and introduces no separate daemon
or RPC service. No provider process may run inside the critical section. Losing the
listener permits another metadata writer; it never proves provider cleanup or
permits takeover of a crashed conversation.

Do not build the earlier proposal's general cross-file transaction/recovery engine
on the strength of this result. A mutex serializes cooperating read/update/write
operations; it does not make several JSON files and SecretStorage one transaction.
If atomic multi-entity commits become necessary, seek approval for a disposable
SQLite comparison before implementing custom journaling.

#### Mechanism comparison

| Mechanism                                            | Portability and dependencies                                                                                                                                                                                                                                    | Crash behavior                                                                                                                                  | Complexity / migration                                                                                                             | Assessment                                                                                              |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| P0 atomic directories, generations and clean markers | Existing Node code for all targets; native boot queries still need platform acceptance. No added dependency.                                                                                                                                                    | A killed owner leaves its generation reserved. Conservative recovery requires verified cleanup or a new boot.                                   | Low primitive cost; conversation scope still needs enforcement throughout stores/UI/orchestration. No conversation-data migration. | Reuse for execution lifetime. Not suitable by itself for quickly recoverable metadata transactions.     |
| Native advisory file locks / named mutexes           | `flock` on macOS/Ubuntu; named mutexes on Windows. The spike host's Node 25.4.0 exposes no `fs.flock`. A native binding or OS-specific helper would need review, packaging and lifecycle work.                                                                  | OS releases appropriate handles on death; abandoned data still needs validation. Inherited handles can extend lock lifetime.                    | Small OS primitives, medium/high integration cost across three platforms. JSON can remain.                                         | Strong conventional option if a maintained binding/helper is approved. No helper or binding added here. |
| Exclusive loopback listener                          | Built-in `node:net`, no compiled addon or separate service. Same exact IPv4 endpoint, no reuse-port sharing. Documented Node/libuv API; live proof only on macOS.                                                                                               | The tested killed process loses its listener; another writer acquires without deleting a stale lock file. Conversation markers remain reserved. | Small mutex implementation; medium endpoint/collision hardening cost. Existing JSON can remain.                                    | Recommended no-dependency candidate for short sections, subject to the gates below.                     |
| Unix sockets / Windows named pipes as locks          | Existing MCP transport is portable for messages, but endpoint lifetime and exclusivity differ by OS.                                                                                                                                                            | Unix socket path cleanup is not proof of safe ownership transfer.                                                                               | Would need additional stale-path/exclusion logic.                                                                                  | Reuse MCP for its existing purpose, not assume its listener is a cross-platform mutex.                  |
| Local SQLite transactions                            | SQLite supports local transactional locking/recovery on these OSes. Built-in `node:sqlite` exists in modern Node, but availability/stability in the minimum VS Code/Electron host is unverified. External bindings introduce dependency/ABI/distribution costs. | Journaling provides commit/rollback recovery; it does not stop provider descendants or atomically update VS Code SecretStorage.                 | Less custom transaction logic, but schema/import/rollback/backup and grant-storage decisions would require approval.               | Worth a separately approved spike if multi-record atomicity justifies migration. Not instantiated here. |

Sources: [macOS flock](https://developer.apple.com/library/archive/documentation/System/Conceptual/ManPages_iPhoneOS/man2/flock.2.html),
[Linux flock](https://man7.org/linux/man-pages/man2/flock.2.html),
[Windows mutex and abandonment semantics](https://learn.microsoft.com/en-us/windows/win32/sync/mutex-objects).
These primitives coordinate cooperating processes; a recovered lock does not prove
that the protected application data is consistent.

For sockets, [Node listen options](https://nodejs.org/api/net.html#serverlistenoptions-callback)
and [libuv bind/listen behavior](https://docs.libuv.org/en/v1.x/tcp.html#c.uv_tcp_bind)
document exclusive handle use, port-sharing options and address-in-use failures.
Node's `exclusive` option concerns cluster handle sharing; it is not a substitute
for testing native bind/listen exclusion. The spike also disables `reusePort` and
uses only `127.0.0.1`. It does not claim Windows `SO_EXCLUSIVEADDRUSE` is enabled:
[libuv's Windows implementation](https://github.com/libuv/libuv/blob/v1.x/src/win/tcp.c)
explicitly distinguishes those socket options.

SQLite's [locking and rollback recovery](https://www.sqlite.org/lockingv3.html)
cover database pages, not external provider effects. The documented
[Node 24 SQLite API](https://nodejs.org/download/release/v24.22.1/docs/api/sqlite.html)
is a release candidate in that version; Node 22.5 introduced it, and 22.13 removed
the experimental command-line flag while retaining experimental status. The
project's declared Node 22.6 floor and approved Node 24 CI baseline do not establish
compatibility with the actual extension host. No SQLite module/database was used.

#### Isolated proof

Run from the repository root:

```sh
node --experimental-strip-types --test experiments/coordination-spike/coordination.test.mjs
```

Result: **8 passed, 0 failed, 0 skipped**, macOS, Node 25.4.0.
Each case uses at most two independent worker processes, disposable storage and a
shared harness-selected port. Ports are supplied to workers, not guessed on busy.
Workers inherit a minimal fixture environment. No provider CLI, authentication,
SecretStorage, API endpoint or subscription was used.

| Test                                               | Observed result                                                                                                                                                                                                          |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Simultaneous mutex acquisition; owner remains live | Exactly one owner; waiting does not authorize takeover.                                                                                                                                                                  |
| Concurrent read/update/replace sections            | All 60 increments survived; a synthetic revocation flag stayed set while another writer added synthetic grants.                                                                                                          |
| Kill before publication                            | A partial temporary file did not replace committed JSON; the second process acquired and updated it.                                                                                                                     |
| Kill after publication, before releasing the mutex | The second process observed the published JSON and acquired the OS-released mutex.                                                                                                                                       |
| Independent conversations                          | Each process owned a different conversation. Each ran two concurrent, completed agent tasks through real `Orchestration`/`SessionStore`, using existing fake adapters. Peak concurrency was two agents per conversation. |
| Same conversation, clean handoff                   | The second process could read but not write; clean release allowed handoff. Old callbacks were fenced and repeated old release could not unlock the successor.                                                           |
| Crash with both resource types                     | The second process acquired the short mutex, but P0 still refused the crashed conversation.                                                                                                                              |
| Unrelated endpoint occupation                      | Both workers refused acquisition; neither guessed a different endpoint.                                                                                                                                                  |

The synthetic revocation test proves serialized document updates only. It does not
prove VS Code SecretStorage coherence, cancellation delivery or completed revocation
across active hosts. Read-only behavior is exercised in the spike worker, not a
new production UI. There is no claim of native same-account runtime concurrency.
Crash points are before/after atomic publication, not power-loss/fsync testing or
exhaustive interruption inside filesystem syscalls. Existing FileStorage uses
rename, not a multi-file rollback journal or a documented power-loss durability protocol.

#### Adoption gates and tradeoffs

1. **Endpoint agreement.** Production hosts need one stable mapping from canonical
   storage namespace to endpoint. The harness supplying a port does not solve this.
   Review deterministic/configured mapping and canonical path/casing rules. Hash
   collisions or foreign listeners must cause busy/error, not alternate endpoints.
   Changing a mapping requires draining all old users; per-host fallback can split
   the lock. No mapping/configuration format is implemented here.
2. **Native portability.** Run the same tests on Windows and Ubuntu, plus the
   minimum supported Electron/Node host. Test wildcard/specific-address conflicts,
   repeated bind/release, network policy restrictions, handle inheritance and owner
   crashes. Loopback can be blocked by local policy; it is an availability tradeoff.
   Do not infer native exclusion from injected platform tests or `exclusive: true`.
3. **Critical-section discipline.** Hold the short mutex over the whole freshly
   read/validated/updated/published document. No inference, provider subprocess,
   user prompt, network request or externally deferred write may live inside it.
   After a crash, reread committed data; never replay a stale in-memory snapshot.
   These constraints are why this primitive can recover independently of providers.
4. **Security remains separate.** Delegation/Claude grant revisions, revocation
   intent, cancellation acknowledgements and admission revalidation remain required.
   SecretStorage may complete writes in a different process after its caller dies;
   a released TCP handle cannot fence those writes. Keep the existing fail-closed
   security boundary until that publication protocol is separately proved. Do not
   put credentials or grant snapshots on this socket.
5. **Application scope.** Writer reservations still need atomic overlap admission;
   runtime-directory leases still protect shared native state. Conversation ownership
   is one host per conversation, not one task per conversation. No mutex is held
   for an agent turn, so independent agents within that conversation remain concurrent.
6. **No silent security expansion.** This is coordination among local cooperating
   hosts, not protection from malicious same-user processes. Endpoint availability
   is not an authenticated provider identity. Existing MCP tokens, Workspace Trust,
   directed grants, permission ceilings and billing checks are unchanged.

#### Reuse and estimated implementation scope

Reuse P0's atomic scoped acquisition, random generations, stale-writer fencing,
clean markers, pending-operation/write draining, verified provider cleanup and boot
fallback for uncertain execution. Reuse SessionStore's local mutation queue, atomic
JSON replacement, existing cancellation/admission code and repository conflict rules.
Do not replace them with per-agent execution locks.

The short mutex itself is approximately 30 lines in this spike. Product integration
is materially larger. Planning estimate for one engineer, subject to native results:

| Reviewable increment                                        | Estimated engineering days |
| ----------------------------------------------------------- | -------------------------- |
| Endpoint/OS proof and bounded mutex integration             | 1–3                        |
| Conversation ownership, scoped recovery and read-only UI    | 3–5                        |
| Shared metadata consistency and cross-host revocation proof | 4–7                        |
| Repository reservations and provider-runtime coordination   | 3–5                        |
| Three-platform native acceptance and failure cases          | 3–5                        |

Total: roughly **14–25 engineering days**, not a delivery commitment. The security
publication and shared native-runtime verification are the largest uncertainties.
SQLite could reduce custom transaction code if approved, but adds a migration and
host-runtime compatibility workstream; it does not eliminate those uncertainties.

No production implementation, new dependency, background service, database or
migration is approved by this result. Recommended next review: accept/reject the
short socket-mutex candidate and its endpoint tradeoff; if unacceptable, choose a
native-lock binding/helper investigation or explicitly approve a disposable SQLite
spike. Do not start a custom coordination engine or the full correction meanwhile.

<a id="claude-platform-oauth-feasibility"></a>

## Claude platform oauth feasibility

Historical source: `docs/claude-platform-oauth-feasibility.md`. Preserve its dates and verification limits.

### Claude authentication: native CLI and Platform OAuth

Reviewed 2026-12-17. Design only; no registration, sign-in, credential access, inference or implementation.

**Decision, 2026-12-17:** Assessment accepted; Platform OAuth implementation is deferred. Identity-only sign-in adds no useful inference capability for Orpheus. Preserve this research and the candidate plan for future review; neither authorizes implementation. Native CLI is the active integration track. Native authentication and Platform OAuth remain independent potential methods. No mandatory backend, linked-billing infrastructure, additional mock adapter, non-functional sign-in option or automatic paid API fallback is in scope.

**Assessment:** Keep two independent account methods. Official Platform OAuth supports backend-free desktop **identity sign-in**, but that sign-in does not authorize inference or subscription usage. OAuth-funded API execution uses a separate confidential-client linked-billing flow, which does not meet the current backend-free requirements. Neither flow clears the existing native CLI authorization gate. [OAuth overview](https://platform.claude.com/docs/en/manage-claude/oauth-apps/overview), [sign-in overview](https://platform.claude.com/docs/en/manage-claude/oauth-apps/sign-in-with-claude).

#### Confirmed scope

| Concern                 | Native CLI authentication                                                                                                 | Official Platform OAuth                                                                                                |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Sign-in                 | Original user-installed runtime owns its interactive authentication and credentials.                                      | Public desktop client can use OIDC authorization code + PKCE, with no confidential credential or mandatory backend.    |
| Inference authorization | Native entitlement and runtime authentication; Orpheus execution remains gated.                                           | Identity scopes grant no inference/billing authority. Linked billing is separate and unavailable to public clients.    |
| Billing                 | User-selected native authentication and its billing. Existing Pro/Max is the target, not a guarantee of zero extra usage. | Eligible API organization pays for explicitly authorized linked usage; no Pro/Max subscription allowance conversion.   |
| Execution               | Existing adapter owns CLI sessions, streaming, native tools and local MCP.                                                | Identity alone provides no executable adapter. Direct API execution needs its own authorized credential and transport. |

The native hosting conditions require an unmodified runtime, preserved native authentication options and users' own agreements/billing. The hosting-versus-Orpheus-integration question remains unresolved; Platform identity approval cannot substitute for its resolution. [Native hosting and authentication conditions](https://code.claude.com/docs/en/legal-and-compliance).

**Native billing verification remains open.** The current launcher inherits native authentication environment options. In print mode an API key can override subscription login, and an expired native login can fall back to another saved credential. A connection-time status check alone cannot guarantee subscription-only billing. Verify a supported refusal/isolation mechanism before live use; otherwise keep execution gated. Preserve native sign-in choices without automatically accepting a different payer. [Native authentication precedence](https://code.claude.com/docs/en/authentication#authentication-precedence).

**Registration/review.** An Admin registers a public sign-in app in a first-party Claude Console organization, accepts Linked Identity Terms, and configures client ID, redirects and appearance. Testing permits up to ten named users. Public release normally requires homepage/domain verification and Anthropic review. Organization-only apps need no review; invoiced organizations have a publication exception. EU default workspaces must contact support for review. These are documented exceptions, not evidence that Orpheus qualifies. No app has been registered. [Sign-in setup](https://platform.claude.com/docs/en/manage-claude/oauth-apps/sign-in-with-claude-setup).

**Local extension.** A desktop public client exchanges the code on the initiating device without a secret. Use the external browser and a registered loopback redirect with a wildcard port. Validate state, callback issuer and the signed ID token, including audience, expiry and nonce. Do not copy callback URLs/codes or poll a backend for the result. Remote extension hosts need a reachable forwarded callback or must refuse this flow. [Desktop flow](https://platform.claude.com/docs/en/manage-claude/oauth-apps/sign-in-with-claude-flow).

**Eligible users versus payers.** Identity-only users need no API organization; having Pro/Max supplies no inference scope. Some Enterprise users with verified organization domains cannot approve sign-in. Linked billing instead requires the app owner and customer to have directly billed API organizations; subscription-only and cloud-marketplace organizations are excluded. Certain promotional credits, including monthly Max/Team API credits, cannot pay linked usage. [Identity eligibility](https://platform.claude.com/docs/en/manage-claude/oauth-apps/sign-in-with-claude), [billing eligibility and credits](https://platform.claude.com/docs/en/manage-claude/oauth-apps/linked-billing).

**WIF and billing setup.** The documented linked-billing setup uses backend-issued OIDC assertions, registered through Workload Identity Federation, an operator service account and a default workspace. WIF authenticates a workload; it is not user subscription sign-in. Confidential clients can also use client secrets under the endpoint documentation; neither a shared secret nor a workload signing key belongs in the extension. Public identity clients need neither WIF nor a secret. Linked billing requires separate terms and customer Admin/Billing approval. Testing spends real money and requires a cap no greater than $50/month. [Billing setup](https://platform.claude.com/docs/en/manage-claude/oauth-apps/linked-billing/set-up-your-app), [WIF](https://platform.claude.com/docs/en/manage-claude/workload-identity-federation), [client authentication](https://platform.claude.com/docs/en/manage-claude/oauth-apps/endpoints-and-parameters), [billing publication/testing](https://platform.claude.com/docs/en/manage-claude/oauth-apps/linked-billing/test-and-publish).

#### Tokens and execution

**Identity lifecycle.** Request only `openid` initially; email/profile are optional, not account keys. Use issuer/client ID/pairwise `sub` for identity. ID tokens expire after ten minutes; access tokens after one hour. Optional `offline_access` enables rotating refresh tokens, with no reuse grace period. Serialize refresh and persist the replacement before reuse; `invalid_grant` requires sign-in again. Refreshed ID tokens omit nonce. Public-client revocation sends `client_id` and the newest token, not connection/profile IDs. [Sign-in token rules](https://platform.claude.com/docs/en/manage-claude/oauth-apps/sign-in-with-claude-scopes-tokens-and-claims).

**Storage/revocation design.** Use the existing `SecretStore`/VS Code SecretStorage for any retained OAuth tokens, separated by account and method; never FileStorage, webview state, logs or CLI directories. Keep PKCE/state/nonce ephemeral. Unlink with the newest refresh token, then remove local secrets; distinguish failed remote revocation from successful local removal. Unlink invalidates refresh immediately, access within minutes, while issued ID tokens expire normally. No native CLI logout or account merging by matching email. Privacy/terms presentation and Sign-In Data deletion obligations also apply. [Connection lifecycle](https://platform.claude.com/docs/en/manage-claude/oauth-apps/sign-in-with-claude-connections), [Linked Identity Terms](https://www.anthropic.com/legal/linked-identity-terms). SecretStorage is not isolation from unrestricted same-user native tools; do not broaden their access policy.

**Paid inference, conditional only.** A linked customer's inference token can authenticate `/v1/messages` with an explicit Bearer header and no API-key header. Missing tokens must fail before client creation; ambient credentials must never supply a fallback. Billing refresh tokens rotate, access lasts at most one hour and refresh lifetime is at most one year; billing's retry/reuse rules differ from identity's and need a separate refresh implementation. A direct API adapter can map SSE text to existing stream events and abort HTTP on cancellation; abort does not establish a billing rollback. [Customer credentials/refresh](https://platform.claude.com/docs/en/manage-claude/oauth-apps/linked-billing/credential-for-each-customer), [token lifetimes](https://platform.claude.com/docs/en/manage-claude/oauth-apps/endpoints-and-parameters), [streaming](https://platform.claude.com/docs/en/build-with-claude/streaming).

**Agents/MCP.** Messages API client tools run in the calling application; it supplies the tool loop and enforcement. It does not supply Claude Code's local shell, filesystem sandbox or native sessions. Default stateless requests require preserving complete provider content blocks for continuation. Minimum future API scope should be text-only. Later local MCP calls can reuse Orpheus's bound host/bridge and existing delegation checks; do not expose arbitrary shell tools. The hosted MCP connector requires public HTTP servers and cannot directly consume the local stdio bridge; no tunnel or public endpoint is proposed. [Tool execution](https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview), [conversation state](https://platform.claude.com/docs/en/build-with-claude/working-with-messages), [MCP connector limits](https://platform.claude.com/docs/en/agents-and-tools/mcp-connector).

**Important authorization limit.** Although the customer-credential docs describe Claude Code profile consumption, Linked Billing Terms §4.1(b) prohibit powering Claude Code with linked usage without Anthropic authorization. Sections 4.1(a)/(c) also restrict gateways/general-purpose access. Therefore neither the profile mechanism nor a unified API chat adapter is automatic permission for Orpheus. Obtain scope clarification; do not inject Platform tokens into the native CLI as a shortcut. [Technical mechanism](https://platform.claude.com/docs/en/manage-claude/oauth-apps/linked-billing/credential-for-each-customer#run-an-agent-in-a-sandbox), [binding restrictions](https://www.anthropic.com/legal/linked-billing-terms).

#### Deferred implementation plan: retained for future review

The following candidate steps are research history, not the current work queue. In particular, step 3's identity-only implementation is deferred by the accepted decision above. Any future inference-capable OAuth proposal needs a new review.

1. **Keep the CLI path intact.** Retain `ClaudeAdapter`, runtime-owned authentication, separate configuration directories, native confirmation and the existing compliance gate. Platform failures never invoke it, and CLI failures never invoke paid APIs.
2. **Add an explicit Claude account-method discriminator only when implementation is approved.** Keep provider `claude`; leave Codex's `authenticationMethod` semantics intact. Require separate immutable account IDs for native CLI and Platform OAuth. Unknown/missing methods fail closed; validate and explicitly migrate existing native handles. Bind agents, sessions and delegation grants to the selected method/account; switching requires explicit rebinding and existing grant/thread invalidation, never credential substitution.
3. **Implement only optional identity sign-in first, after registration/terms readiness and implementation approval.** Add a small Claude-specific OAuth module using existing browser/loopback patterns, `jose`, `fetch` and `SecretStore`; no generic auth framework or dependency. Start without offline access. Give identity registration its own readiness check; never clear `claudeAccess` through an OAuth success. Label it “Platform identity only; inference unavailable.” Do not instantiate a `ProviderAdapter`, mark a provider connected, or enable agent execution on successful identity sign-in. Keep local Orpheus use available without it.
4. **Defer paid execution.** A public-client linked-inference mechanism is not documented. Ask Anthropic about such support and Orpheus's permitted product scope. Any backend/confidential-client/WIF infrastructure requires a separate approved architecture decision. If approved later, add a small Messages API adapter behind the existing contract; no native-session reuse. Explicitly approve payer, model and output budget before inference. Keep unsupported tools, quota, standalone resume, steering, compaction and delegation ceilings disabled until implemented. Make permissions and UI checks account-method-aware: current `provider === 'claude'` native-mode checks must not apply to identity/API accounts.
5. **Offline acceptance before live use.** Mock callbacks, JWKS and token endpoints. Verify PKCE/state/issuer/nonce rejection, identity without inference, method/session isolation, revocation failure, secret-write failure, no secret/client credential exposure and no billing fallback on missing credentials/401/402/429. If separately approved, test identity and billing refresh with their distinct rules, SSE cancellation/errors and later MCP authorization. Preserve Codex/Copilot regressions; no live billing test is authorized by this plan.

Current direction: complete the existing native CLI integration where officially permitted. Defer all Platform OAuth implementation, including identity-only sign-in. Preserve independent authentication, inference-authorization and delegation-permission boundaries; no infrastructure, confidential credential embedding, security-policy change or new inference route is approved here.

<a id="antigravity-f5-diagnostics"></a>

## Antigravity f5 diagnostics

Historical source: `docs/antigravity-f5-diagnostics.md`. Preserve its dates and verification limits.

### F5 discovery and Gemini delay investigation

Verified 2026-12-17 against saved Orpheus agent/session metadata and the
Orpheus-owned native runtime log. No credentials were accessed or changed.
No new sign-in, model request, account switch or billing change was performed.

#### What enabling MCP changes

`orpheus.mcpDelegationEnabled` selects MCP instead of dynamic tools for Codex;
Codex reconnects to apply the choice. Copilot already uses MCP. Claude uses its
native MCP bridge in the development host. The setting does not enable Gemini
collaboration, discover every configured agent, authenticate accounts or grant
permission to delegate. `orpheus.delegationEnabled` permits evaluation of handoffs;
each handoff still passes the existing authorization and permission gates.

Agent definitions remain saved and reusable. No agent recreation, duplicate
account or repeated `list_teammates` call resolves a permission-compatibility
exclusion. The current tool returns eligible candidates without availability or
exclusion fields. Broader authorized discovery remains proposed, not implemented.

The F5 screenshots also reveal misleading UI wording: the generic agent label
**Needs reauthentication** can accompany disconnected or execution-blocked states,
including accounts whose account card reports authenticated. The generic
**Unavailable outside the extension development host** collaboration label can
also appear for Gemini even though its actual blocker is unverified delegation
ceilings. These labels are separate UI issues; neither establishes that an agent
must be recreated or signed in again. This documentation update does not fix them.

#### Why `@coder` discovers only `@test`

`list_teammates` lists delegation candidates, not all configured agents. The
composition root first excludes the caller, explicit delegation denial, missing
or mismatched account bindings and unsupported
providers. The MCP handler then calls `previewDelegation` and removes errors or
a denied authorization decision. An `ask` decision remains discoverable; listing
an alias does not authorize execution.

The five saved agents have valid account/provider bindings and no explicit
agent-level delegation denial. The current conversation has a workspace and no
session permission overrides. `@coder` therefore supplies the default read-only,
ask-on-request, no-network ceiling.

| Agent    | Actual result/reason                                                                                                                                                             |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@coder` | Excluded as the calling agent.                                                                                                                                                   |
| `@test`  | Returned. Codex can enforce the inherited ceiling; a handoff can still require authorization.                                                                                    |
| `@rev`   | Copilot passes the provider candidate filter, but its verified delegation profile requires full access, network and never-ask. It cannot enforce this caller's narrower ceiling. |
| `@cla`   | Claude is a candidate in F5 development mode, but its verified delegation profile also cannot enforce the inherited read-only/no-network ceiling.                                |
| `@gem`   | Antigravity is excluded by the production provider filter. Delegation remains unsupported even when direct conversation chat is ready; the ceiling hook also rejects it.         |

A disconnected account is not itself a discovery exclusion: connection status is
an informational hint, and connection is attempted at submission. Claude's
unchecked authentication banner is not the reason for the ceiling rejection.
Changing sender permissions just to enlarge this list would weaken the boundary
and is not a fix. Discovery/delegation filters are unchanged.

#### Additional directional F5 evidence

The observed rosters are consistent with receiver-specific enforcement, rather
than reciprocal agent relationships:

| Target   | Called by `@coder`                          | Called by `@rev`                            | Availability versus eligibility                                                   |
| -------- | ------------------------------------------- | ------------------------------------------- | --------------------------------------------------------------------------------- |
| `@coder` | Self: excluded                              | Included                                    | Codex supports the inherited ceiling; discovery can include an `ask` decision.    |
| `@test`  | Included                                    | Included                                    | Configured Codex receiver; a missing live connection does not exclude it.         |
| `@rev`   | Excluded: receiver ceiling unsupported      | Self: excluded                              | Copilot can call the tool while being incompatible as a receiver of this ceiling. |
| `@cla`   | Excluded: receiver ceiling unsupported      | Excluded: receiver ceiling unsupported      | Direct-chat runtime/auth status is separate from permission compatibility.        |
| `@gem`   | Excluded: production delegation unsupported | Excluded: production delegation unsupported | Direct conversation readiness does not enable delegation.                         |

Both saved callers default to read-only, on-request, no-network permissions in
this workspace. The receiver's effective settings are intersected with the
caller's active inherited ceiling. Copilot and Claude currently only support a
broader verified delegation profile; the intersection cannot be widened to it.
Codex supports the narrower profile. Current provider readiness is not established
by membership in this roster: `providerConnected` is only a display hint.

Grants bind **from → to**, session/workspace, provider/account identity and
security configuration. A grant in one direction does not grant the reverse or
a transitive handoff. No grant produces `ask`, which can remain discoverable;
explicit denial or preview failure removes a candidate. Even `allow` cannot
bypass provider permission compatibility. Configuration text, participation and
an alias mentioned in instructions never constitute an execution grant.

A confirmed consistency defect explained advertising `@cla` to `@rev`: generated
teammate context used the prefiltered configured-candidate list, while MCP applied
`previewDelegation` afterward. The core now shares the existing eligibility filter
with MCP and builds generated context after computing the active permission
ceiling. This narrows inconsistent disclosure. It preserves user-authored
instructions and does not add a broader roster or visibility policy. Previously
stored conversation text is retained; updated context accompanies the next turn.

#### Discovery design evaluation

Separate three concepts: permission to discover metadata, current availability,
and permission/capability to accept a delegated task. This would let an authorized
caller understand unavailable agents without treating their visibility as a grant.

Prefer a separate read-only discovery operation over changing the existing
eligible-only `list_teammates` response. Proposed metadata: alias, provider,
cached availability (`ready`, `unavailable`, `unknown`), delegation status and
specific exclusion reason. Do not query providers, authenticate or infer availability
from a missing connection. Do not expose credentials, account identity, instructions,
history or native session IDs.

Where discovery is explicitly authorized, include cached availability plus a
separate delegation status and sanitized reason, such as unsupported permission
ceiling, unsupported provider delegation, or approval required. `unknown` is the
correct availability when no current check exists. An available direct-chat agent
can still be ineligible for delegation. Where disclosure is not authorized, omit
the agent entirely: do not reveal its existence through counts, placeholders or
exclusion reasons.

A discovery-visibility policy requires review: existing delegation denial and
revocation do not establish whether an agent's metadata may be disclosed. Do not
assume that every configured agent is visible to every model. Retain the existing
host-bound caller/account/thread resolution and session scope. Execution must
still revalidate authorization, Workspace Trust, both permission ceilings,
provider enforcement, authentication and quota at admission. A discovery snapshot
must never be used as an execution grant. No new discovery API or visibility rule
was implemented in this investigation.

#### Gemini's 3 minute 38 second silent turn

The task started at **17:01:34.855** and completed at **17:05:13.327** Europe/Berlin,
with a 259-character response. The next queued task completed in about nine
seconds. The native ACP request began at 17:01:42.195.

The native log `cli/log/acp-server-20261217_170141-66602.log` records four
HTTP 503 capacity failures for `gemini-4-hydrogen-high`. Antigravity's own retry
waits were approximately **18.16s, 59.32s, 60.18s and 70.45s**. Streaming succeeded
at 17:05:13.290. Saved native step metadata has no permission records for these
steps. The adapter denies unexpected permission RPCs immediately; this turn was
waiting on native capacity retries, not a user approval.

The native request eventually completed correctly. Orpheus discarded stderr and
only surfaced response text/context, leaving the backoff invisible. This was the
confirmed presentation defect. No arbitrary three-minute timeout, alternate model,
extra retry loop, API route or paid credit fallback was added.

#### Fix and verification

- Emit request activity before waiting for native response text.
- Recognize only the verified native HTTP 503 capacity/backoff diagnostic and
  show its attempt/wait information. Arbitrary stderr is not forwarded.
- Show generic native-processing progress without exposing reasoning text.
- Settle activity on completion, failure and native cancellation. Record safe
  prompt-sent, first-text, permission-denial, completion and cancellation events
  in the existing output channel. Logs contain no prompt or response contents.
- Keep the existing native cancellation acknowledgement and cleanup deadline.
  A process kill is not reported as a native acknowledgement.

ACP fixture regressions cover capacity delay before first text, normal streaming
and completion, cancellation during backoff before any text, immediate permission
denial and hidden reasoning contents. A five-agent MCP regression verifies narrow
ceiling exclusions, no provider connection during discovery and no implicit grant.
These tests do not force real service overload or claim a new native live test.

Latest regression suite: **518 passed, three existing skips** (live Codex inference
and two pre-existing disabled native Codex auth cases). The additional directed
discovery/MCP/context run passed 40 tests. The full suite includes the existing
ACP capacity, cancellation and pending-response UI regressions. Typecheck, lint,
compile, changed-file formatting and diff checks passed. No commit.

Rechecking saved sessions for the additional F5 report found no newer unfinished
Gemini task. The previously reported long task remains completed. Its native
503/backoff evidence and the existing ACP progress/cancellation regressions still
apply; no new native request was needed to investigate it.

F5: reload the host. A capacity retry should display **Waiting for Gemini model
capacity**; inspect its details and the Orpheus output channel for the native wait.
Stop remains available; check for `cancel acknowledged` when verifying native
cancellation. Normal capacity may produce a response immediately. Keep subscription
billing and the conversation-only profile unchanged.

<a id="claude-native-f5"></a>

## Claude native f5

Historical source: `docs/claude-native-f5.md`. Preserve its dates and verification limits.

### Claude native CLI preparation

Status: local account management, native authentication and native execution are enabled in F5 (development host only) and confirmed working live for account creation, executable detection and native sign-in. Execution/delegation for an authenticated account now follows directly from runtime availability, native authentication and the development-host check — see the authorization boundary below for the published basis. Development mode does not waive provider terms.

#### F5 account management available now

1. Press F5. Open Orpheus Management → Accounts → Add account → Claude (native CLI; development). The record and its independent directory are saved without sign-in or inference.
2. Verify Runtime shows the detected executable and `2.1.351 (Claude Code)`. Detection includes `~/.local/bin/claude`. If needed, set `orpheus.claudeExecutablePath` in VS Code User settings and select Check authentication. Missing/invalid runtime leaves the record editable and reports its specific error.
3. Select Authenticate, confirm opening the official runtime, and complete its native `auth login` flow. Select Check native sign-in in the notification afterward. Authentication status does not enable inference or delegation. No credentials enter an Orpheus form.
4. Configure a Claude agent in Agents. Before authentication it's marked Execution blocked; once authenticated with an available runtime it becomes selectable like any other agent. Rename the account and verify the binding/directory do not change.
5. Reload F5. The in-memory status cache starts empty and shows Unchecked; Check authentication revalidates it explicitly, but selecting the agent in chat (or sending to it) also revalidates automatically and no longer requires that manual step first — an empty cache has nothing to conflict with a genuinely authenticated account. Reauthenticate uses the same account directory and invalidates prior delegation authority/provider session references.
6. Remove the account and verify its agents report Account removed. The confirmation states that runtime-owned authentication files remain and removal does not sign out the native runtime.

These live F5 steps are prepared, not executed here. Automated regressions use production account-management code with a fixture executable and simulated terminal.

**Active scope:** Finish this existing native CLI integration where officially permitted. The [Platform OAuth assessment](research.md#claude-platform-oauth-feasibility) is accepted and preserved, but all OAuth implementation is deferred, including identity-only sign-in. Keep the two potential methods independent. No mandatory backend, linked-billing infrastructure, new mocked adapter, non-functional sign-in option or automatic paid API fallback.

The original user-installed executable supplies authentication, billing, sessions and tools. Orpheus does not bundle it, read credentials, implement OAuth or require an API key. Existing Pro/Max subscriptions are the target. All native authentication choices remain available; their native billing rules still apply. Ambient authentication/billing environment variables (`AMBIENT_CREDENTIAL_ENV_VARS` in `claudeRuntime.ts`) are stripped from every spawn and from the native sign-in terminal, so they can no longer override directory-backed sign-in. Separate `CLAUDE_CONFIG_DIR` directories isolate directory-backed state; they don't change OS permissions or any native authentication the user chooses inside that directory.

#### Runtime and permission design

- Resolve a user-level custom executable first, otherwise search the extension host PATH and standard native installation locations, including `~/.local/bin/claude`. Validate the target but retain its installation symlink so updates remain usable. Do not execute shell initialization scripts or request broader filesystem access.
- The runtime-check command reports extension-host resolution diagnostics and runs only `--version`. Require a recognizable Claude Code version at least 2.1.268 before native account connection, because authentication status must identify its configuration directory. An invalid configured path fails without an automatic fallback.
- Native authentication uses the original executable's `auth login` in a confirmed VS Code terminal. Read only native authentication-method/directory metadata afterward through `auth status`. Store executable/configuration references, not credentials. Account creation, rename, configuration and removal do not require inference authorization.
- Reuse the adapter's piped subprocess, UUID session identity, `--resume`, NDJSON stream and targeted SIGINT cancellation. Never resume the latest session implicitly or replay failed work automatically. Persist native IDs through the existing SessionStore. Native process-tree and cross-platform behavior still need acceptance testing.
- The user approved preparation of an explicit native mode. It provides **no filesystem or network confinement**. Every submitted or resumed turn still requires native confirmation unless a matching, non-stale authorization already exists (Allow Once asks again next turn; Allow for This Conversation covers the rest of that session in memory only; Always Allow in This Workspace persists per account+workspace via `NativeExecutionAuthorization`, inspectable/revocable in Management, auto-invalidated on an account/runtime/configuration change); denial or a revoked/stale grant must prevent launch, and the grant only ever skips this one dialog — never tool approvals, workspace trust, delegation authorization or the permission-ceiling check below. Native `default` tool policy remains active; actions requiring interactive approval fail in print mode rather than receiving invented approvals. Model/effort can be supplied explicitly; catalog discovery, quota, steering, manual compaction, standalone attach and approval resolution remain unsupported.
- Represent that mode conservatively as unrestricted filesystem/network access in Orpheus's existing policy and writer-reservation logic. Refuse workspace-free execution and any explicit restrictive policy. An unrestricted delegated receiver may run only after the existing delegation authorization, ceiling checks and native confirmation. Restricted inherited ceilings remain refused. No new MCP tools or permission bypass are introduced.

#### Authorization boundary

| Boundary                | Required evidence or authority                                                                                                              | Does not establish                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Authentication          | The user completes the original runtime's native sign-in; runtime status confirms the selected account directory and method.                | Permission for Orpheus inference, a subscription billing guarantee or delegation authority. |
| Inference authorization | Available runtime, completed native authentication and the extension development host — see the published basis below.                      | Approval to share task content or relax a receiving agent's permissions.                    |
| Delegation permissions  | Existing Orpheus consent or matching directed grant, host-bound account/session identity, current receiver ceiling and native confirmation. | Provider authorization, billing entitlement or permission broadening.                       |

**Published basis for native execution** (re-inspected 2026-12-17; not an Orpheus-specific approval — this cites Anthropic's own public terms): [Anthropic's hosting provision](https://code.claude.com/docs/en/legal-and-compliance) explicitly carves out "an end user signing in to the unmodified Claude Code binary with their own Claude subscription, including where a platform hosts Claude Code... as agent infrastructure", conditioned on: the binary isn't modified; no built-in authentication method is removed, disabled or restricted; usage isn't paid for, resold or intermediated on the end user's behalf (each end user authenticates with and is billed under their own agreement); and claude.ai credentials/session tokens are never collected, stored or intermediated (sign-in completes through Anthropic's own flow). Orpheus satisfies all four by construction — see `claudeAdapterRegistry.ts`/`claudeRuntime.ts` and the ambient-credential stripping below. The [Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview)'s restriction on offering claude.ai login/rate limits "for third-party products, including agents built on the Claude Agent SDK" is the same category of thing this carve-out addresses — it targets a product offering its own login surface or pooling/routing subscription credentials across its users, neither of which Orpheus does: sign-in happens in the real native terminal, and every account is a single local user's own isolated `CLAUDE_CONFIG_DIR`, never shared across distinct end users. Neither page addresses the unified-chat-UI/MCP-delegation angle explicitly, but that angle doesn't change who's authenticated or billed — delegation is still the same single end user's own account, orchestrated locally, not pooled across users.

A source-controlled `authorizationBasis` constant in `claudeAccess.ts` records this citation; it is not a placeholder and does not claim Anthropic reviewed Orpheus by name. [docs/claude-anthropic-clarification-request.md](research.md#claude-anthropic-clarification-request) remains a send-ready, optional confirmatory request — sending it and recording a reply only strengthens the record, it is no longer a precondition for execution.

**Remaining residual risk (not a precondition for execution, but worth watching):** native within-directory credential-expiration fallback. Precedence from an _ambient host-environment_ credential is closed: `claudeRuntime.ts`'s `AMBIENT_CREDENTIAL_ENV_VARS` list is stripped from every spawn and from the native `auth login` terminal, so an inherited `ANTHROPIC_API_KEY`/Bedrock-Vertex-Foundry switch/etc. can no longer override the connected account's subscription login. What's narrower and still live-only to verify: whether the CLI's own behavior _inside one `CLAUDE_CONFIG_DIR`_, when that directory's subscription login expires, silently falls back to a different saved credential in the same directory (e.g. a previously-used Console API key) rather than failing closed. If this is ever observed, treat it the same as any other unexpected `authMethod` drift — `claudeAdapterRegistry.ts`'s `ensureConnected` already refuses to connect when the authMethod reported by `auth status` changes from what was recorded at setup. Do not work around this by extracting credentials, disabling a native authentication method, or adding an automatic paid-API fallback. [Native authentication precedence and expiry](https://code.claude.com/docs/en/authentication#authentication-precedence).

#### F5 acceptance

The runtime-check command is available without authentication or inference: press F5, then run **Orpheus: Check Claude Runtime** from the Command Palette. Inspect **Output → Orpheus** for the actual extension host PATH and candidate results. To override detection, set `orpheus.claudeExecutablePath` in VS Code **User** settings to an absolute path or a path such as `~/.local/bin/claude`; workspace settings are ignored. No terminal PATH changes or reinstall are required.

Account creation, executable detection, native authentication and agent configuration are confirmed working live (today's session). The authorization gate no longer blocks these live acceptance items; review the native-mode confirmation prompts as they appear (no sandbox, native tool policy applies, billed under the user's own agreement):

1. Add a Claude account; verify executable version and an independent account directory.
2. Confirm opening the official runtime, select native Pro/Max authentication, and verify native status for that directory.
3. Create a Claude agent; verify the UI describes native mode without sandbox or unsupported capability claims.
4. Confirm a turn in a trusted scratch workspace; verify one streamed response and an exact persisted native session ID. Denying confirmation must launch nothing.
5. Cancel a streamed turn; await confirmed child closure, preserve partial history, and resume that exact session after another confirmation.
6. Reload F5 and resume the persisted session. Verify other agents/accounts retain distinct IDs and account directories.
7. Discover MCP teammates and exercise cross-provider delegation with the existing explicit authorization. Verify denied/revoked grants, forged identities and restricted ceilings refuse execution; native confirmation cannot grant delegation authority.

Windows `.cmd` wrappers are unsupported; select the separately installed native executable. No installation, reinstall or macOS Full Disk Access is required by this integration.

<a id="claude-adapter-plan"></a>

## Claude adapter plan

Historical source: `specs/001-orpheus-foundation/claude-adapter-plan.md`. Preserve its dates and verification limits.

### Experimental Claude CLI adapter: implementation plan

**Account-management implementation (2026-12-17):** Local creation, runtime validation, independent directories, native authentication/status, rename, reauthentication, removal and agent configuration now work independently from the inference gate in F5. See [operational steps](research.md#claude-native-f5). Earlier statements below blocking account/authentication operations are superseded. Subscription inference and delegation remain gated; Platform OAuth remains deferred. No new adapter was added.

**Native preparation update (2026-12-17):** The owner subsequently approved gated original-runtime integration and an explicitly confirmed native mode. [Native design, authorization inquiry and F5 checklist](research.md#claude-native-f5) supersede the offline-only production boundary below. The original offline plan remains as implementation history. Authentication/inference remain blocked; only executable/version diagnostics can run before clearance.

**OAuth decision (2026-12-17):** [Independent authentication assessment](research.md#claude-platform-oauth-feasibility) accepted; all Platform OAuth implementation deferred, including identity-only sign-in. Preserve the research and independent potential account methods. Native CLI is the sole active Claude integration track. No account-method refactor, extra mocked adapter, sign-in-only option, mandatory backend, linked billing or automatic paid API fallback. Native completion remains subject to the separate authentication, inference/billing and delegation boundaries in the [native guide](research.md#claude-native-f5); no gate change is implied.

**Status:** approved and implemented offline, 2026-12-17. The implementation is an offline protocol scaffold; actual Claude execution remains unavailable pending authorization and permission-enforcement review. The target remains the user's original, separately installed Claude Code runtime and native Pro/Max subscription. [Completed feasibility research](research.md#claude-code-feasibility).

**Scope boundary.** No Claude SDK dependency, binary download/bundling, login/status command, credential access, API-key authentication, subscription inference, environment-variable activation switch or experimental user setting. The production composition root must never construct the executable adapter. Tests construct it with an explicitly supplied fake runtime launcher. There is no default launcher or PATH discovery. This permits testing the CLI translation without opening a prohibited execution path. FR-008's user-execution gate remains; approval authorized only this offline scope. No constitutional amendment is proposed.

#### 1. Minimum files and provider lookup changes

Add only `src/providers/claude/claudeAdapter.ts` and `claudeAdapterRegistry.ts`, plus focused tests and a fake CLI under `tests/fixtures/claude/`. Keep CLI argument construction, NDJSON parsing and child lifecycle inside the adapter until their size justifies separation. Do not extract a shared transport, provider factory or registry framework. `ProviderAdapter`, `PromptOptions`, `StreamEvent` and `AdapterRegistry` need no shape changes.

| Existing location                                                                                | Focused change                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/accounts/accounts.types.ts`                                                                 | Add `'claude'` to `ProviderId`. Keep Codex's authentication fields Codex-specific. A Claude handle carries only executable/config-directory references; no token or API-key fields. Test handles refer only to scratch paths.                                                                                                                                                                          |
| `src/extension.ts`, `src/ui/chatViewProvider.ts`, `src/ui/management/managementPanelProvider.ts` | Replace all three `copilot ? copilot : codex` registry lookups with explicit Codex/Copilot/Claude branches and rejection of unknown runtime values. Supply the blocked Claude registry through the existing dependency/constructor pattern.                                                                                                                                                            |
| `src/extension.ts`                                                                               | Keep `resolveConnectedAdapter(accountId)` synchronous: the Claude registry can never resolve a connected adapter. Make `delegationCeilingSupported` explicit: Codex keeps current behavior, Copilot keeps its current predicate, Claude returns false. The current non-Codex→Copilot fallback must disappear.                                                                                          |
| Authentication/account handlers in the composition root and management host                      | Keep Claude out of the sign-in picker. Explicitly reject Claude sign-in, reauthentication and logout before any Codex helper or SecretStorage access. Removing a stored Claude record must remove metadata through existing authorization invalidation, without deleting a runtime directory or invoking another provider's credential cleanup. Stop/disconnect are harmless for the blocked registry. |
| Management state and `media/management.js`                                                       | Render any fixture/stored Claude record as unsupported, with the authorization-pending reason. Use the existing `accountUnsupported` agent status. Do not label it SIWC/Codex or show Codex dynamic-tool status. Disable reconnect, reauthentication and usage refresh. Existing unrelated account behavior stays unchanged.                                                                           |
| `media/chat.js` and chat state                                                                   | Label a stored Claude agent as unavailable, without Codex sandbox claims; disable its execution/model/permission controls. Host rejection remains authoritative, including forged messages, queued work, retry and plan execution. No new account-creation UX.                                                                                                                                         |

**Blocked registry contract:** `isConnected` is always false; `ensureConnected` and `resolve` reject with one Claude-specific authorization-pending reason. `quotaFor` returns unavailable without fabricated data; `refreshQuota`, disconnect, shutdown and dispose perform no runtime or credential I/O. It has no adapter factory or opt-in parameter. Production activation imports this blocker, not `ClaudeAdapter`. Model loading, lazy delegation discovery and background refresh must all remain unable to launch Claude.

#### 2. Conservative capability declaration

These are capabilities of the testable scaffold, not verified support from a live provider. No Claude capability is exposed as executable in the product.

| Contract capability          | Initial value and limitation                                                                                                                                                                                             |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `cancel`                     | `true`: implement targeted interruption and await confirmed child closure; verify with the fake runtime only.                                                                                                            |
| `resumeSession`              | `false`: do not invent a successful standalone attach operation. No production caller currently uses this optional method. Resuming a turn is supported through `submitPrompt(existingThreadRef, ...)` using `--resume`. |
| `resolvePermissionRequest`   | `false`: no native approval bridge or Claude approval UI in this slice.                                                                                                                                                  |
| `readQuota`, `listModels`    | `false`: no quota reads or catalog discovery; no hardcoded catalog, remaining allowance or entitlement claims.                                                                                                           |
| `steer`, `requestCompaction` | `false`: retain Orpheus's existing queue behavior and leave native automatic compaction alone.                                                                                                                           |

Use an explicitly supplied model/effort with documented `--model`/`--effort`; when absent, leave selection to the runtime without inventing Orpheus defaults. No fallback model or billing mode. No context-window telemetry or synthesized file diffs. Unsupported workspace-free execution and permission tuples reject before launching even a fixture. Protocol-only adapter tests may omit those policies; that is not an accepted production security configuration. `canEnforceDelegation` returns false for every tuple.

#### 3. Native sessions, stream and process lifecycle

**CLI shape:** one subprocess per submitted turn, using `-p --output-format stream-json --verbose --include-partial-messages`, a text prompt through stdin, and no shell interpolation. Use documented `--permission-mode default --permission-prompts none` so the scaffold never silently approves a request that needs a permission host. No `--bare`, permission bypass, custom API endpoint, token injection or SDK control-protocol emulation. These flags describe the eventual original-runtime invocation; during this scope only the test launcher executes. [Documented CLI](https://code.claude.com/docs/en/cli-reference), [programmatic usage](https://code.claude.com/docs/en/headless).

`connect(handle)` validates and retains references in memory; it performs no sign-in, filesystem credential checks or subprocess launch. The required launcher callback returns a piped child process and is provided only by tests, where it launches the repository's Node fixture with a controlled environment and scratch `CLAUDE_CONFIG_DIR`. Do not inherit host credentials into fixtures. A real user-installed-binary launcher, account enrollment and authentication verification remain outside this plan.

For a new turn, allocate a UUID and pass `--session-id`; for an existing reference, pass only `--resume <id>`. Never use “latest”/`--continue` or silently create a replacement when resume fails. Scope active records by the connected account and native UUID; reject duplicate active submissions before any awaited setup. Different agents keep distinct provider references even on the same account. Persist only the native ID through the existing SessionStore relationship, not native transcripts. Recreating the adapter must resume the supplied ID without relying on an old in-memory session map.

Reserve the active record and attach the abort listener first. Await `onThreadReady(UUID)` before sending the prompt or allowing an MCP call; on failure or cancellation, unwind setup without submission. Validate runtime `system/init` and subsequent session IDs against the expected ID. Identity mismatch fails the turn and closes its bridge/process. Append instructions using the documented system-prompt addition mechanism, preserving project instructions and native context; pass current teammate context as turn input rather than relying on an old session's cached roster. No automatic replay after restart or uncertain failure.

Parse stdout as NDJSON across arbitrary byte chunks. Map main-conversation text deltas to existing `delta` events and supported assistant tool blocks/results to `activity` events; preserve native IDs. Exclude subagent text from the main answer. Avoid duplicating streamed text in final assistant/result messages; use final text only when no corresponding streamed content was emitted. Drain stderr separately. Ignore unknown informational events without inventing progress or success; malformed required fields, invalid JSON, mismatched identities and truncated frames are protocol failures.

A result message is not sufficient to close the turn: native background work can emit later messages. Continue reading until child closure. Emit one terminal `done` only after a successful result and clean process exit; unsuccessful results, nonzero exits, missing results or parse failures produce an explicit error and preserve partial output. Do not interpret exit code zero alone as success. Reuse the existing per-thread push/pull stream pattern without refactoring the other adapters.

**Cancellation:** record cancellation before sending SIGINT to the owning child only. Cancel pending setup and close its MCP host as well. Cancellation is idempotent and generation-scoped, so a late abort/close from an old turn cannot touch a resumed turn or another account/session. Resolve `cancel` only when child closure confirms termination; retain the stop promise until orchestration cleanup has awaited it. Never emit `done` for cancellation. SIGTERM is shutdown/unfinished work, not successful turn completion. Reuse existing configured execution/request timeouts; introduce no hidden grace period or kill escalation. Failed or unconfirmed interruption rejects, allowing the existing orchestration code to retain writer reservations. Fixture tests cover positive termination and explicit interruption failure; native process-tree and cross-platform signal behavior remain unverified.

#### 4. Reuse MCP and permission infrastructure

In offline tests, pass the adapter a small callback in the same style as Copilot's existing MCP callback. It creates `createMcpServerHost(accountId, ..., boundThreadId)` and uses the existing `mcpBridge` and rotating token. Supply that stdio server with `--mcp-config`. Bind the account/thread on the host; never trust a tool argument or Claude-supplied `_meta.threadId`. Recreate the bridge on resume and await its cleanup on completion, failure and cancellation. Do not add a new MCP tool or authorization path.

The existing Workspace Trust gate, `DelegationAuthorization`, task ownership, same-session identity resolution, inherited ceilings, parent cancellation and writer reservations stay authoritative. Exercise them through a test-owned composition with fake providers. Claude must remain ineligible as a delegated receiver for every ceiling; no unrestricted exception or automatic permission broadening. Production discovery stays unavailable through the blocked registry, so there is no production Claude-origin handoff either.

The first slice handles runtime permission denial, rather than answering approval requests. Keep `ApprovalRegistry`, Codex approval payloads and UI decisions unchanged. Mock denied actions and assert no Claude approval can be granted through a Codex request or MCP tool. A later native hook/prompt bridge would reuse the existing user-decision registry and request identity checks, but needs a separately reviewed transport and enforcement mapping; it is deliberately not simulated as an invented Claude stdout message here. Permission callbacks and `plan` mode do not establish filesystem/network isolation.

#### 5. Implementation order and offline acceptance

1. Add the blocked registry and explicit provider/authentication/eligibility branches first. Prove activation, direct dispatch, management messages, lazy reconnect, queued/retried/planned work and model refresh cannot construct the executable adapter, launch a process or call a credential helper. Seed Claude records only in tests; reject unknown provider values instead of falling back to Codex.
2. Add the adapter with a mandatory injected launcher and documented CLI event fixtures. Test new/resumed IDs, callback-before-prompt ordering, two concurrent distinct sessions/accounts, duplicate submission, restart/resume, chunked output, text deduplication, tool activity and all terminal failure paths.
3. Add cancellation races: before launch, during setup/streaming, repeated cancellation, success-versus-cancel, child error, unconfirmed stop and old-generation events. Verify partial output and existing writer-reservation behavior without changing orchestration policy.
4. Exercise the existing authenticated local MCP host/bridge with the fake runtime: correct binding, forged/missing identities, stale token, denied/revoked consent, parent cancellation and cleanup. Assert every Claude receiver ceiling is refused before fake execution, and permission-denied output never becomes a grant.
5. Update only the corresponding handoff/spec/task notes to distinguish implemented offline scaffolding from blocked native execution. Preserve existing tests and add regression cases to current activation, management, chat and MCP suites; no live Claude test or auth helper.

Use `node:test`/`node:assert`, scratch directories and a fake Node subprocess, following `tests/fixtures/codex/fakeAppServer.ts` and its integration tests. Mock frames model documented shapes; passing them proves our translation/lifecycle behavior, not native authentication, subscription compatibility or sandbox enforcement. Do not generate fixtures by running Claude.

After implementation review and approval, run the focused Claude/provider-lookup/MCP tests, then `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run compile` and the existing offline suite. Keep current live-provider tests skipped under their existing conditions. Inspect the built extension's imports to ensure only the blocked registry is wired; no Claude runtime, SDK or launcher setting should enter the package. Do not package, commit or run live inference as part of this plan.

**Later release gate:** authorization resolution, a separate explicit decision to implement native account enrollment/launch, verified permission mappings and native session/cancellation acceptance. Approval of this offline plan must not remove any of those gates. This design adds no API-key route.

**Implementation validation:** offline CLI, MCP, registry and provider-guard tests are included. Current execution/check results are recorded in DEVELOPMENT.md and tasks.md; mocked results do not establish native subscription, authentication or sandbox behavior.

### Single active extension host — accepted implementation, 2026-12-21

The owner approved an extension-wide gate with warning, retry and crash recovery
on 2026-12-20. The existing loopback spike supplies the dependency-free primitive,
now held for the complete extension-host lifetime rather than short transactions.
The accepted mapping and boundaries are recorded in [plan](plan.md#single-active-extension-host--accepted-2026-12-20).
Canonical real paths agree across symlink aliases; Windows/macOS casing is folded
conservatively. Foreign listeners and hash collisions cause inactivity; there is no
alternate endpoint. The socket receives no application data.

Deactivation deliberately retains ownership: pending callbacks may still complete
after subscriptions are disposed. The OS releases the listener at host exit. This
addresses concurrent live hosts, not the earlier P0 requirement to prove native
provider cleanup after a crash. Provider orphans and remote SecretStorage completion
remain verification limits; no claim of transactional crash recovery is made.
Legacy boot reservations and provider behavior are unchanged.

Real-process fixtures verify exclusive acquisition and takeover after SIGKILL;
activation fixtures verify that blocked commands cannot initialize services or
credentials, Retry requests a VS Code reload, and ownership persists after
deactivation until simulated process exit. Hosted platform and real VS Code
two-window acceptance remain open.

### Copilot approval wiring and scopes — accepted correction, 2026-12-21

F5 requests for `git diff HEAD` were denied without a prompt. The composition root
constructed `CopilotAdapter` with an undefined approval callback, retaining its
default deny handler. No Settings command allowlist could resolve that omission.
The SDK invocation supplies `sessionId`; account-scoped saved thread resolution
binds it to the agent/conversation before reusing the existing approval registry
and native picker. A stream identity check rejects approvals after cancellation
or replacement. Exact commands, raw requests, diffs and warnings are visible.

The installed `@microsoft/copilot-sdk@2.0.14` declarations define
`approve-for-session` with command-identifier or write scopes and advertise support
through `canOfferSessionApproval`. These are broader than a single command's
arguments. Orpheus offers them only where advertised, excluding managed prompts
and sandbox escalation; unsupported choices reject rather than broadening access.
The same SDK accepts `permissions.mode` on create/resume as `manual`, `assisted`
or `allow-all`. The composer now exposes those modes, confirms Allow-all and uses
existing per-conversation overrides without changing agent defaults. Native grants
remain scoped to the provider session; resetting the mode does not delete its
previously approved session grants. No new persistent allowlist is introduced.

Offline fixtures cover SDK decisions, caller resolution, cancellation, inline and
native choices, scope metadata, full-access confirmation/reset, composer control
availability and create/resume mode changes. These verify integration contracts;
live provider behavior and managed-policy acceptance remain separate F5 checks.

Repeated-write follow-up (2026-12-21): reproduced the permission path with the
real pinned native runtime and Orpheus's callback, using direct `tools.execute`
without model inference or account loading. Create, edit, edit and create after
resume produce four prompts for `approve-once` and one for `approve-for-session`
with `approval.kind=write`. This also held for temporary outside-workspace writes
in an exploratory fixture. The reported F5 behavior is not reproduced; no new
automatic-grant cache or permission relaxation was added. Diagnostic output now
records only request kind, decision, returned scope and thread ID so a fresh
development-host reproduction can identify the failing boundary.

### On-demand native runtimes (proposed, 2026-12-28)

Test direct provider downloads outside the shipped extension before changing distribution.
Pin the six desktop targets and verify SHA-512 before extraction. Use fresh private storage,
absolute executable paths and signed-out protocol probes. Keep native sign-in separate.
A working download alone cannot establish account compatibility or redistribution rights.
Production migration depends on authentication, licensing review and cross-platform evidence.

**Local evidence (darwin-arm64)**. Node downloaded Codex 0.177.4 (141431477 bytes),
Copilot 1.0.127 (165218437 bytes) and Claude Code 2.1.355 (160521649 bytes).
All SHA-512 digests matched. F5 verified those local archives, extracted the packages
and passed Codex initialize/account-read, Copilot SDK ping/auth-status and Claude
control initialization/auth-status in fresh homes. Direct F5 registry requests stalled
before the first archive and were cancelled. No root cause established.

Separate native checks recognized existing accounts. Live replies were blocked by
Codex initialization and Copilot ownership errors (EPERM) and a Claude DNS failure.
Fresh login, authenticated replies and the other five hosts remain unverified.

**Decision deferred.** Keep production packaging unchanged. Preserve
[Codex license and notices](https://github.com/openai/codex),
[Copilot CLI licensing conditions](https://github.com/github/copilot-cli/blob/main/LICENSE.md)
and [Claude Code product and authentication conditions](https://code.claude.com/docs/en/legal-and-compliance).
Claude sign-in must stay in the unmodified provider binary. Do not collect or relay
provider session tokens. Recheck account isolation and native login before rollout.

**Follow-up — migration accepted, publication deferred.** The Apple Silicon F5 child
worker downloaded the three pinned archives and obtained one OK reply per provider
using existing accounts. Closing stdin fixed the Codex exec timeout. This supersedes
the initial failure for those accounts only. No fresh interactive sign-in was tested.

### T3 Code as an optional agent source — deferred

[T3 outside agents](https://github.com/pingdotgg/t3code/blob/main/docs/user/outside-agents.md)
can inspect provider instances and models over OAuth MCP. The
[capability schema](https://github.com/pingdotgg/t3code/blob/main/packages/contracts/src/orchestratorMcp.ts)
describes provider IDs, model IDs and permissions. These are execution choices, not a
portable list of agent instructions. [Provider-native subagents](https://github.com/pingdotgg/t3code/blob/main/docs/user/subagents.md)
are read-only. Reusing an existing T3 thread would also import context the user did not select.

A future connector could bind an Orpheus alias to a chosen environment, provider and model.
It would need a new T3 thread per conversation and alias, scoped OAuth, and verified supervision
before sending context. Test isolation, cancellation and revocation against an authorized
T3 environment before enabling it. Keep native sign-in and delegation independent.

## Workspace chats — accepted 2026-12-29

The Homeros extension host acquired the profile listener on startup and prevented the playground from opening chat. Removing the listener alone would let recovery interrupt live work and sweep another workspace’s attachments. Partition the persisted data before recovery instead.
