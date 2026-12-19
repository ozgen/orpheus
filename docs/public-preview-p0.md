# Public preview P0: ownership and credential filtering

**Historical P0 report:** the global ownership gate and its provider lifecycle
integration were selectively reverted on 2026-12-20 to restore working F5 behavior.
Old ownership records are ignored without deletion. Credential filters, the Add
account label and diagnostic findings remain. See [current restoration results](../DEVELOPMENT.md).
The behavior and acceptance checklist below describe the rejected implementation,
not current production safeguards. Coordination work is stopped; multi-window
recovery, persistence, revocation and repository-write races remain unresolved.

## Ownership boundary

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

## Graceful cleanup correction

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

## Credential environments

Codex and Claude filter ambient credential/backend/directory overrides without
case-sensitive gaps. Copilot reuses its provider-local filter for device login and
SDK inference. Windows collapses duplicate environment key names, including PATH.
Native HOME, OS profile and D-Bus/session variables remain. Explicit account paths
and credentials are applied after filtering. Claude login uses `strictEnv` and the
same filtered native environment; terminal inheritance cannot restore removed keys.
Antigravity's existing allowlist, native authentication, entitlement and billing
policy are unchanged. No credential contents were accessed or copied.

## Verification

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

## Precise F5 acceptance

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
