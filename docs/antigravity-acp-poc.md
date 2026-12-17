# Antigravity ACP proof of concept

Updated: 2026-12-17. **Scoped macOS PoC passed; the authorized permanent
integration now enables only the restricted conversation profile below.** Original feasibility findings and existing
capability-table changes are preserved in [Claude's report](antigravity-feasibility.md).
Implementation scope: [integration plan](antigravity-integration-plan.md).

## Security continuation and production adapter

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

## Environment and SDK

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
The [isolated experiment](../experiments/antigravity-acp/README.md) evaluated the
dependency before it was added to the authorized production implementation. Native runtime licensing/distribution remains a
separate finding; Orpheus must depend on the user's own executable.

## Live results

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

## MCP evidence and boundary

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

## Quota and context schemas observed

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

## Earlier safeguards and remaining gates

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

## Earlier verification and review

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
  [portability checklist and separate existing-provider findings](antigravity-portability.md).

The [integration plan](antigravity-integration-plan.md) reuses the official SDK,
`ProviderAdapter`/`AdapterRegistry`, existing approvals and delegation boundaries.
At this earlier checkpoint, no permanent implementation, commit, stash, reset or
push was made. The authorized implementation is described above.
