# Roadmap

## Current implementation

Codex, Copilot, Claude and Gemini (Antigravity) are implemented with provider-specific restrictions. Agent configuration, independent threads, streaming, queues, permission-aware delegation, user-reviewed plans and sequential plan execution exist. See [current status](../DEVELOPMENT.md) and [tasks](../specs/001-orpheus-foundation/tasks.md) for verification limits.

## Remaining priorities

1. Complete outstanding single-host provider, account lifecycle, permission, cancellation, recovery and UI acceptance.
2. Copilot redistribution is resolved (bundled CLI runtime via the SDK's spawned-stdio transport; the OneAuth-bearing SDK platform packages stay permanently excluded). Remaining: validate all six release targets (only darwin-arm64 is locally built/verified) and complete Windows/Ubuntu native platform acceptance.
3. Reconcile development/runtime Node requirements and implement the approved Node 24 three-platform CI baseline when implementation is authorized.
4. Review multi-window coordination before implementation. The global ownership restriction is rejected; conversation ownership and short metadata synchronization remain unimplemented.

## Deferred

Additional providers, broader Gemini tools/delegation, multi-account Gemini isolation, parallel plan dispatch, adaptive routing and replanning remain deferred. Discovery visibility needs a separate review. No database, backend, dependency or persistence migration has been approved for coordination.
