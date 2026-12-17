# F5 discovery and Gemini delay investigation

Verified 2026-12-17 against saved Orpheus agent/session metadata and the
Orpheus-owned native runtime log. No credentials were accessed or changed.
No new sign-in, model request, account switch or billing change was performed.

## What enabling MCP changes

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

## Why `@coder` discovers only `@test`

`list_teammates` lists delegation candidates, not all configured agents. The
composition root first excludes the caller, explicit delegation denial, missing
or mismatched account bindings, disabled native Codex accounts and unsupported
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

## Additional directional F5 evidence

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

## Discovery design evaluation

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

## Gemini's 3 minute 38 second silent turn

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

## Fix and verification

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
