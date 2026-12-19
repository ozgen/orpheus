# Antigravity ACP PoC

Separate experiment for one native Google account and independent ACP sessions.
This experiment preceded the authorized production integration. Its process-only
ACP safeguards were insufficient; use the restricted production profile for chat.
Results and remaining checks: [PoC report](../../specs/001-orpheus-foundation/research.md#antigravity-acp-poc).

Targets macOS, Windows and Ubuntu with Node 22.6+ and the user's original
`agy`/`agy.exe` binary. Windows/Ubuntu live verification is outstanding. Install the
pinned official SDK from the repository root:

```sh
npm ci --prefix experiments/antigravity-acp --ignore-scripts --no-audit --no-fund
```

The launcher retains the native authentication environment and delegates credential
storage to Antigravity: Keychain on macOS, Credential Manager on Windows and
Secret Service/D-Bus on Ubuntu. No Keychain command gates execution. Native
profile paths, PATH and OS session variables are retained; ambient API credentials
and Cloud project variables are excluded, including mixed-case Windows keys. It passes process-only
settings before the subcommand to disable AI credit fallback and direct API model
selection, request strict permissions and enable the terminal sandbox. It does
not read or rewrite native settings or credential files.

**Obtain explicit user authorization before using existing authentication.**
The second argument is a dedicated directory below the OS temporary directory.
Use `-` to create one and retain the printed root for subsequent session/MCP
checks. The third argument configures the native executable; use `-` to discover
it on PATH or in Google's documented install location. An invalid configured
path fails without fallback. Windows uses a native `.exe`, not a `.cmd` wrapper.

Portable discovery example (after authorization):

```sh
node experiments/antigravity-acp/poc.mjs inspect - - --authorize-native-auth
```

On the current macOS test installation, use:

```sh
node experiments/antigravity-acp/poc.mjs inspect /private/tmp/orpheus-antigravity-poc/native-single-account /private/tmp/orpheus-antigravity-poc/runtime/agy --authorize-native-auth
node experiments/antigravity-acp/poc.mjs initialize /private/tmp/orpheus-antigravity-poc/native-single-account /private/tmp/orpheus-antigravity-poc/runtime/agy --authorize-native-auth
```

`inspect` runs native version, authentication status, plain `models` and
`usage --json`. It prints failures as evidence; its own exit code is not an
acceptance verdict. Authentication output may identify your account; do not
commit it. `initialize` sends no prompts and declines every tool permission.

After discovery confirms native subscription access and the user authorizes small
subscription-only inference probes:

```sh
node experiments/antigravity-acp/poc.mjs suite /private/tmp/orpheus-antigravity-poc/native-single-account /private/tmp/orpheus-antigravity-poc/runtime/agy --authorize-native-auth
node --experimental-strip-types experiments/antigravity-acp/poc.mjs mcp /private/tmp/orpheus-antigravity-poc/native-single-account /private/tmp/orpheus-antigravity-poc/runtime/agy --authorize-native-auth
```

Both inference actions first require native Google OAuth status and the observed
structured quota JSON with positive remaining fractions. Missing, unsuccessful,
malformed or exhausted quota stops the probe; missing data is not treated as
unlimited access.

`suite` creates two sessions, streams concurrent marker prompts, checks separate
recall, cancels an active turn, denies a requested write and reloads one session
after restarting the runtime. It records only its own session IDs/test markers in
`session-checks.json` under the temporary root. It fails on missing native
acknowledgements; a timeout or forced process stop does not count as cancellation.

`mcp` loads that test session with Orpheus's existing MCP host and stdio bridge.
The local identity fixture uses an existing provider discriminator without
registering an adapter; other provider execution is disabled. A native permission
request prints its exact options and a unique decision-file path. Only after the
user approves that specific request may the operator write
`{"optionId":"<native allow_once option ID>"}` to that path. No decision, malformed
input, cancellation or a 120-second deadline denies permission. Persistent grants
are not accepted. The probe requires an actual successful `list_teammates` call,
not just the model saying it used MCP.

`diagnose` reports the platform, executable, temporary root and names of retained
environment variables, without their values. It executes no credential-store
commands and needs no native-authentication authorization. `login` is separate and also requires
`--authorize-login`, backed by explicit user permission to sign in or change
existing authentication. Do not start it automatically after a failed status
check. Keep authorization codes exclusively in the native terminal. No logout,
account switching, Keychain modification or credential copying is implemented.

The runtime needs loopback networking for its language server. Host-tool socket
restrictions are separate from provider authentication and agent sandboxing.
Runtime-owned session history remains in its normal native location. Temporary
workspace data is isolated; deleting it does not delete native session history.
Do not claim independent account isolation from workspace/process separation.

Portability plan, platform evidence, pending live checks and separate existing
provider findings: [Antigravity portability](../../specs/001-orpheus-foundation/research.md#antigravity-portability).
Run the experiment's local regression tests with:

```sh
npm test --prefix experiments/antigravity-acp
```

ACP cancellation stays distinct from forced process cleanup. POSIX workers use
process groups; Windows cleanup uses the native `taskkill` PID-tree operation
with a bounded timeout. Windows process exit races/orphan handling require live
verification before permanent integration. MCP reuses existing Unix sockets or
Windows named pipes. No new runtime or process-management dependency was added.
