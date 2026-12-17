# Antigravity portability

Current scope: one native Google account with independent ACP sessions. The
authorized production adapter uses native authentication and execution settings
on all three platforms. No credential relocation or copying.

## Production continuation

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
Tools/MCP/delegation stay disabled. See the [security continuation](antigravity-acp-poc.md).

## Platform contract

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

## Original PoC changes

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

## Permanent implementation acceptance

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

## Existing provider follow-ups (separate scope)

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

## Earlier verification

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

## Authenticated macOS continuation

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
results. See the [PoC report](antigravity-acp-poc.md) for the current result table.

The finalized [PoC report](antigravity-acp-poc.md) and
[minimal permanent integration plan](antigravity-integration-plan.md) are ready
for review. Security and platform gates remain explicit; implementation has not
started.
