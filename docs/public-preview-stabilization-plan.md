# First public preview stabilization plan

Work stopped by owner request on 2026-12-20. Preserved as investigation evidence;
not authorization for further work. The global activation gate has been removed.
See [DEVELOPMENT](../DEVELOPMENT.md) for the restoration and unresolved risks.

Status: approved with refinements, 2026-12-19. Baseline: `e39e8cb`.
P0 implementation and verification: [ownership and credential filtering](public-preview-p0.md).
P1 implementation remains deferred for owner review. No active CI workflow or dependency change.

The preview should stabilize the four existing providers before adding providers
or orchestration features. Execution ownership is the first blocker.

## Evidence and classification

The investigation follows the constitution, architecture, foundation spec/plan/tasks,
DEVELOPMENT and the [F5 discovery proposal](antigravity-f5-diagnostics.md).
The original foundation plan explicitly assumed one VS Code window. Activation
currently does not enforce that assumption.

### Confirmed defects in the investigated baseline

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
`tests/unit/extension` and `tests/unit/permissions`. Only the deferred P1 tool-name
diagnostic remains in:

```sh
node --experimental-strip-types --test experiments/public-preview/crossWindow.probe.mjs
```

The remaining diagnostic expects the deferred tool-name defect. Passing means
reproduction, not correctness. The positive P0 regressions use disposable files,
synthetic grants and fake providers. Two independent objects model separate hosts; a real two-process
and two-window acceptance run is still required. Convert each applicable observation
to an acceptance regression with the opposite expectation during implementation.

### Potential risks, not demonstrated incidents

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

### Missing verification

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

## Proposed implementation order

### P0. Establish one execution and persistence owner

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

### P0. Close credential-environment gaps

Make narrow changes in each existing provider launcher. Reuse Antigravity's tested
case-normalization principles without extracting a new generic service. Remove
ambient credential/backend overrides case-insensitively on Windows; preserve native
profile/session variables and one effective PATH key. Cover auth and inference
launches, inherited duplicates and runtime-directory overrides with synthetic values.
Do not extract native credentials, relax authentication checks or add billing fallback.

Acceptance: no forbidden key reaches a Windows fixture child; macOS/Ubuntu behavior
and existing native authentication remain intact. Distinguish this test from proof
of a provider's own saved-credential fallback behavior.

### P1. Align collaboration instructions with actual tools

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

### P1. Separate discovery, availability and eligibility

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

### P1. Complete provider and package acceptance

| Provider             | Preserve                                                                                                                                                                                 | Required before claiming public-preview support                                                                                                                                                                                                                                      |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Codex                | SIWC, pinned app-server protocol, permission ceilings; native-account mode remains disabled.                                                                                             | Real cancel/resume/approval/queue/plan checks; account refresh/remove/rebind; MCP/dynamic parity; packaged native binary startup on each target OS/architecture. Verify descendant cleanup.                                                                                          |
| Copilot              | Existing device login/SDK/MCP and strict receiver-ceiling refusal.                                                                                                                       | Resolve the separate OneAuth/platform-runtime distribution issue; inspect actual VSIX contents and clean-machine startup. Verify native cancellation/auth persistence and callback limits. Do not widen default permissions to make restricted delegation pass.                      |
| Claude               | Separately installed unmodified CLI, native auth, scoped native-execution consent, development-host gate.                                                                                | Retain the recorded published authorization basis without claiming Orpheus-specific approval. Complete T144/T145 and expiry/fallback/isolation checks. A public-build gate change needs separate approval and acceptance; no OS sandbox or quota/model discovery claim.              |
| Gemini (Antigravity) | Official ACP SDK, one native Google account/many sessions, CLI 1.5.32 Starter gate, owned restricted profile, fresh identity/quota, AI credits off and ambient API credentials excluded. | Windows/Ubuntu native acceptance, policy integrity and cancellation/recovery. Exhausted/unknown entitlement must block admission. Actual expiry/exhaustion fallback remains unverified. Keep native executable tools, production MCP/delegation, tuning, steer and compact disabled. |

Use disposable workspaces and explicitly authorized native sessions for live checks.
Do not alter existing saved authentication/settings or induce paid fallback to test it.
A source-only or development-only provider must remain labeled as such in the preview;
passing unit tests does not clear a packaging or live-security gate.

### P1. Add ordinary CI after portable fixture corrections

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

### P2. Reconcile documentation and dependency metadata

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

## Verification from this investigation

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

## Review decisions and release gate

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
