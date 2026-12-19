# Conversation ownership: P0 architectural correction

Work stopped by owner request on 2026-12-20. Preserved as investigation evidence;
not authorization for further work. The global activation gate has been removed.
See [DEVELOPMENT](../DEVELOPMENT.md) for the restoration and unresolved risks.

Status: direction accepted; full implementation unapproved, 2026-12-19.
The authorized [coordination spike](coordination-feasibility-spike.md) reports
primitive-level results and remaining proof gates. No production correction is implemented.
The owner rejects extension-wide exclusion. This proposal replaces that policy;
it does not remove its safeguards or begin P1.

## Findings from the working implementation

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

## Proposed boundaries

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

## Conversation acquisition, viewing and release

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

## Scoped recovery and provider cleanup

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

## Global configuration and authorization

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

## Repository and native runtime protection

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

## Implementation order and proof gates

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

## Approval and current status

Review the boundaries, runtime-busy tradeoff and shared-security publication protocol
before implementation. The short-gate recovery spike is a prerequisite, not a claim
that the current P0 primitive already solves it. No new dependency, database, backend,
general-purpose coordinator or bulk persistence migration is proposed.

Only this plan and documentation pointers change in this investigation. Existing
source changes remain intact. No new runtime tests were run for this documentation-
only proposal; previously reported tests validate the global P0 implementation,
not this proposed multi-window design. Existing ownership tests remain useful and
must be adapted to scoped resources without dropping their crash/security assertions.
