# Technical Feasibility

Synthesis of `docs/provider-capabilities.md` against the functional requirements in the product brief. Each requirement is marked **Feasible now**, **Feasible with caveats**, or **Blocked/Unsupported today**.

## What docs-only research cannot tell us

Per the approved research scope, this phase used official documentation only — no CLI installs, no app-server sessions, no SDK calls were executed. That means:
- Every row tagged **[D]** is what the vendor's docs *claim*; none of it has been exercised against a live account.
- Several specific mechanics (SIWC-token scoping of `account/rateLimits/read`, VS Code's Chat Session Item Controller API's actual stability in 1.150, Copilot CLI's token-level streaming under `-p`) are flagged **[A]** precisely because docs-only research could not settle them.
- The PoC plan (`docs/poc-plan.md`) exists specifically to convert the highest-risk **[A]** rows into **experimentally verified** facts before anything beyond the PoC is built.

## Provider integration — overall feasibility

| Requirement | Codex | Claude Code / Agent SDK | Copilot |
|---|---|---|---|
| Use existing subscription, no new paid API key | **Feasible** — SIWC explicitly sanctions this for open-source local apps | **Blocked without prior Anthropic approval** — docs explicitly prohibit offering claude.ai login/limits in a third-party product | **Feasible** — Copilot SDK/CLI run on the user's entitlement by design |
| Programmatic prompt submission + streaming | **Feasible** — app-server JSON-RPC, `codex exec --json` | **Feasible** — `claude -p`/Agent SDK, NDJSON streaming | **Feasible** — Copilot SDK session events; CLI JSONL (token-level streaming via CLI unconfirmed) |
| Multiple agents sharing one account | **Feasible with caveats** — no account-level agent-identity primitive; achievable in Orpheus's own layer (see Architecture) by scoping conversation/system-prompt context per alias, all billed to the one account | **Feasible with caveats** — same approach; Claude Code's subagents are roles within one session, not separate top-level identities, so Orpheus's alias layer still does the identity work | **Feasible with caveats** — same pattern; `--agent=`/`.agent.md` give named roles, not account multiplexing |
| Multiple accounts per provider | **Feasible with caveats** — one app-server/CLI process per `ACCESS_TOKEN`/`auth.json`; no in-protocol switch | **Feasible** — `CLAUDE_CONFIG_DIR` per account is a documented, clean mechanism | **Feasible, best-supported** — SDK `account.list`/`setActive` is the only first-party, in-protocol multi-account primitive found across all three providers |
| Usage/quota visibility for adaptive routing | **Feasible with caveats** — `account/rateLimits/read` is documented, scoping under SIWC unverified | **Blocked for quota** — only client-side cost *estimates*, explicitly not billing data, no plan-quota read; rate limits only observable as reactive errors | **Feasible** — SDK `account.getQuota` + REST billing endpoints |
| Native context compaction | **Feasible** — `/compact`, auto-compact thresholds, app-server `thread/compact/start` | **Feasible** — `/compact`, Agent SDK auto-compact | **Feasible** — CLI `/compact`, SDK `history.compact()`/`clearContext()` |
| Permission modes / interceptable approvals | **Feasible** — app-server exposes three distinct approval-request RPCs | **Feasible** — 6-step evaluation chain, hooks, `canUseTool`, documented pitfalls (auto-approved calls bypass `canUseTool`) | **Feasible via SDK** (`onPermissionRequest`) — **not feasible from inside the editor's own Copilot session**, which exposes no interception API |
| Execution cancellation | **Feasible** — `turn/interrupt` | **Feasible** — SDK `interrupt()`, SIGINT | **Feasible** — SDK `abort` |
| Session persistence / resumption | **Feasible**, all three | **Feasible**, all three | **Feasible**, all three |
| Parallel execution | **Feasible** — multi-thread app-server | **Feasible** — independent processes, VS Code side-by-side | **Feasible with a hard constraint** — SDK: "concurrent access to the same session is undefined", Orpheus must own a session lock |
| Native VS Code extension registration/interop (`@mention` in the unified chat UI) | **Blocked** — extension closed-source, no documented API | **Blocked** — no exported API; deep link only pre-fills, doesn't submit | **Blocked for the originally envisioned mechanism** — Chat Participants API deprecated, unsupported in the Copilot harness, removed Feb 2027. **Feasible via a different mechanism**: contribute tools/skills/agents/MCP/models into Copilot's surfaces, and/or register Orpheus's own sessions in VS Code's native chat UI via the Chat Session Item Controller API |

## Key architectural implication

**None of the three providers' official VS Code extensions exposes an API another extension can call into.** The only documented machine interfaces are out-of-process: Codex app-server (JSON-RPC 2.0 over stdio/WebSocket), Claude Code CLI/Agent SDK (subprocess wrapping the `claude` binary), Copilot SDK/CLI (subprocess or in-process library wrapping the `copilot` binary). Orpheus's unified chat surface is therefore necessarily **Orpheus's own UI**, built on VS Code's extension/chat-contribution APIs, that supervises these provider processes — not a thin client that joins the providers' own chat UIs. This single fact should anchor the architecture doc.

## License/GPLv3 compatibility — summary

| Component | License | GPLv3-compatible to depend on? |
|---|---|---|
| Codex CLI, SDK, app-server | Apache-2.0 | Yes — one-way compatible |
| Codex IDE extension | Proprietary (closed source) | N/A — not a dependency, not bundled |
| Claude Code CLI | Proprietary (no license grant) | **Depend on the user's own install only — never vendor/bundle** |
| Claude Agent SDK | Mixed/unreconciled, but wraps the proprietary CLI regardless | Same as above |
| Copilot Chat extension | MIT | Yes, but the Marketplace binary is non-redistributable regardless — not a dependency we'd bundle |
| Copilot SDK | MIT | Yes |
| Copilot CLI binary | Unstated | **Treat as proprietary until confirmed; depend on user's own install only** |
| VS Code Extension API / `@types/vscode` | MIT (source); binary proprietary | Yes for the API surface/types; never bundle the VS Code binary |
| GitHub Spec Kit | MIT | Yes; not a runtime dependency regardless — contributor-side tool only |

**Working rule for Orpheus (carried into the constitution):** every provider integration is implemented as "shell out to / link against the user's own separately-installed, separately-licensed tool." Orpheus's own codebase never vendors a provider CLI/SDK binary, and GPLv3 governs only Orpheus's own source.

## GitHub Spec Kit — adoption feasibility

- **Mechanism**: `uv tool install specify-cli` (Python 3.11+ toolchain), then `specify init --integration claude` / `codex` / `copilot` (or `--integration none`). Not a runtime dependency of the shipped extension — contributor/scaffolding tool only.
- **Multi-agent integration note relevant to Orpheus's own dev workflow**: `claude` and `codex` integrations are documented as "multi-install safe" and coexist automatically in one repo; adding `copilot` alongside them requires `--force` because it is not declared multi-install safe. This affects how *Orpheus's own contributors* use Spec Kit day-to-day — it is unrelated to whether Orpheus-the-product can orchestrate Copilot (it can, via the SDK).
- **Constitution** lives at `.specify/memory/constitution.md`; **spec/plan/tasks** at `specs/<NNN-feature>/{spec,plan,tasks}.md`. Both can be hand-authored now in the exact template shape and dropped in later with zero rework, which is what this discovery phase does (see `.specify/memory/constitution.md` and `specs/001-orpheus-foundation/spec.md`, written by hand in this phase).
- **Version churn risk**: 1.0.0 → 1.5.0 in ~4 months; the project's own changelog says it "records broad evolution, not every feature or breaking change." Recommendation: when actually adopting (running `specify init`), pin an exact release tag and commit the full generated `.specify/` tree, rather than relying on `specify init --here --force` to stay current.
- **Decision needed from the user**: whether to adopt Spec Kit's CLI-driven workflow at all now that the constitution/spec can be hand-maintained in its shape without the CLI. See completion report for this as an explicit open decision.

## Architectural requirements not yet decided (flagged per the brief, not finalized here)

- **UI framework** for Orpheus's own chat surface (VS Code webview framework choice) — not evaluated in this phase; needs its own spike once the PoC validates the provider-process layer.
- **Persistence technology** for session/task/decision state — not evaluated in this phase. Candidates to evaluate later: flat JSON/JSONL files (matches the pattern every provider already uses for its own session storage) vs. an embedded database (e.g. SQLite) once query needs (search, archive, cross-session lookups) are concrete. No premature choice made here.
- **Third-party harness registration with VS Code's Agent Host** — the architecture (Agent Host + Agent Host Protocol, MIT) is adapter-based, but the docs did not specify a public mechanism for registering a *new* harness, as opposed to consuming the existing Copilot/Claude/Codex harnesses already wired in. Unresolved; worth a direct question to the VS Code team before assuming Orpheus can appear as a fourth harness rather than a consumer of the other three.
