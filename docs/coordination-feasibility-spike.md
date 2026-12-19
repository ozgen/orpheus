# Coordination feasibility spike

Work stopped by owner request on 2026-12-20. Preserved as investigation evidence;
not authorization for further work. The global activation gate has been removed.
See [DEVELOPMENT](../DEVELOPMENT.md) for the restoration and unresolved risks.

Status: spike complete on macOS, 2026-12-19. Production adoption needs review.
No database, dependency, service installation or persistence migration was introduced.
The current production global lock remains unchanged.

## Recommendation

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

## Mechanism comparison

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

## Isolated proof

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

## Adoption gates and tradeoffs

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

## Reuse and estimated implementation scope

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
