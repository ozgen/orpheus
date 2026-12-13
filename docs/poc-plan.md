# Minimal Technical Proof-of-Concept Plan

Purpose: convert the highest-risk **[A]**-tagged (Assumption/Unresolved) findings in `docs/provider-capabilities.md` into experimentally verified facts, and prove the core architectural bet in `docs/architecture.md`, before any MVP implementation work is scoped in detail. This plan describes what the PoC validates and how — it is not itself an implementation and should not be started without separate approval, per the discovery-phase restriction on production code.

## Scope (deliberately minimal, matches the product brief's instruction)

1. **One provider integration**: Codex, via the app-server. Chosen because it's the only provider with an explicit, documented, open-source-sanctioned subscription-orchestration path (SIWC), removing the legal/ToS uncertainty that would otherwise gate even a throwaway spike.
2. **Multiple logical agents using the same account**: two Orpheus-level agent aliases, both bound to one Codex account, proving the agent/account separation has no provider-native blocker.
3. **Independent sessions**: two separate chat sessions, each with its own provider thread reference, proving sessions don't bleed state into each other.
4. **Prompt execution**: a real round trip — prompt in, streamed response out, via the app-server protocol, not the CLI's interactive mode.
5. **Basic delegation**: one agent handing a task to the other within a session, with only task-relevant context passed, not the full transcript.

## Specific unresolved questions this PoC should settle

From `docs/provider-capabilities.md` §2 (the corrected app-server section):

- Does `account/rateLimits/read` return meaningful data when authenticated via a SIWC `ACCESS_TOKEN` (as opposed to a native ChatGPT-login session)? This was flagged as unresolved by docs alone.
- Does a single app-server process reliably support multiple concurrent threads (one per Orpheus agent alias) without cross-talk, as the docs imply but don't explicitly stress-test?
- Does `turn/interrupt` cleanly cancel a thread's in-flight turn without corrupting that thread's resumability?

From `docs/architecture.md`:

- Does the "session holds a reference to the provider's native thread" model actually work end-to-end across a process restart (app-server relaunch), or does something about thread resumption require the original process?

## What the PoC explicitly does NOT need to answer

- UI framework choice (a bare CLI harness or minimal test script driving the app-server is sufficient for this PoC — no VS Code extension UI needs to exist yet).
- Persistence technology choice (in-memory or a flat file for the PoC's own bookkeeping is fine).
- Claude or Copilot integration (deferred per the roadmap).
- Automatic/adaptive routing (only manual delegation is in scope).

## Success criteria for the PoC

- A single authenticated Codex account drives two independently addressable agent aliases.
- Two sessions run without state leaking between them.
- A prompt submitted to one alias streams back a response attributable to that alias.
- A manually delegated task reaches the second alias with task-relevant context only, and the second alias's response completes the delegated task within the same session.
- Each of the "specific unresolved questions" above is answered with an observed result (pass/fail/unexpected-behavior), not left as a docs-only assumption.

## Explicit restrictions carried over from the discovery phase

No dependency installs beyond what's strictly needed to run the PoC itself (the Codex CLI, since the app-server ships with it) are made without the user's separate approval to actually start building. This plan is a proposal for what Phase 0 of the roadmap should do — not an authorization to begin it.
