# Orpheus Constitution

This constitution supplements, and never duplicates or contradicts, the author's Global Engineering Rules (`~/.claude/CLAUDE.md`), which continue to govern all work in this repository. Where this document is silent, the Global Engineering Rules apply. Where both speak to the same point, the stricter rule applies.

Written by hand in this repository's discovery/specification phase, in the exact shape GitHub Spec Kit's `/speckit-constitution` command expects, so it can be adopted by `specify init --here` later with no rework.

## Core Principles

### I. Orchestration, Not Provision

Orpheus never generates AI output itself. Every piece of AI-produced content Orpheus surfaces to the user comes from a supported provider integration (Codex, Claude Code, Copilot, or a future provider added without redesigning the core), under the user's own authorization. Orpheus holds no model, no inference endpoint, and claims no AI capability it did not get from a provider.
**Rationale**: this is the product's entire reason for existing — "Your agents. Your accounts. Your rules." A violation of this principle is a violation of the product's identity, not a bug.

### II. Provider Terms Are Load-Bearing, Not Advisory

Every provider integration must operate within that provider's documented, current terms of service and technical restrictions, as recorded in `docs/provider-capabilities.md`. Where a provider's terms prohibit a pattern (e.g., Anthropic's prohibition on offering claude.ai login/rate limits in a third-party product without prior approval), Orpheus does not implement that pattern — not experimentally, not behind a flag — until the provider sanctions it.
**Rationale**: Orpheus's legitimacy depends entirely on legitimate provider relationships. A technically-possible-but-prohibited integration is not a feature; it is existential risk to the project and to users who rely on their provider accounts staying in good standing.

### III. Runtime-Enforced Permissions

Permissions and approvals are enforced by supported runtime mechanisms (provider-native approval RPCs/hooks, VS Code Workspace Trust, Orpheus's own cross-agent delegation gate) — never by prompt instructions alone. An agent must never approve its own permission request or grant additional permissions to another agent; delegation and automatic fallback must never bypass a security restriction that would have applied to a direct request.
**Rationale**: stated directly in the product brief and confirmed necessary by research — every provider's own permission system is scoped to that provider's session, so cross-agent delegation is a gap only Orpheus's own enforcement layer can close.

### IV. No Invented Facts

Orpheus never fabricates integration capabilities, usage/quota data a provider does not expose, or business rules/defaults/API contracts not found in a provider's documentation or the user's explicit instruction. Where a capability is undocumented or unverifiable, it is recorded and surfaced as unknown — never assumed to work because something with a similar name exists.
**Rationale**: directly extends the Global Engineering Rules' "No Implicit Decisions" to the provider-integration domain, where guessing about a third party's undocumented behavior is both an engineering risk and (per Principle II) a legal one.

### V. Local-First, No Mandatory Backend

Orpheus runs entirely on the user's machine with no mandatory external service. Any optional cloud-session surface a provider exposes is used opportunistically, never required for Orpheus's own core functionality.
**Rationale**: stated directly in the architectural principles section of the product brief; it is also what keeps Orpheus's own trust surface small — it never becomes a man-in-the-middle service for the user's provider credentials.

### VI. Minimal, Justified Abstraction

Provider-specific behavior stays inside its own integration boundary (adapter). New abstractions, dependencies, or architectural layers require a demonstrated need, not a hypothetical one. Deterministic software logic is preferred over AI reasoning for scheduling, permissions, routing, and state management — AI reasoning is used only where it provides meaningful value the deterministic approach cannot.
**Rationale**: extends the Global Engineering Rules' "Avoid Overengineering" into the specific temptation an orchestration product faces — using an LLM to make a decision a simple rule could make correctly and auditably.

## Additional Constraints

- **License discipline**: Orpheus's own source is GPLv3. Dependencies must be GPLv3-compatible (MIT/Apache-2.0 confirmed safe per `docs/technical-feasibility.md`). Proprietary provider tools (Claude Code CLI/SDK, and the Copilot CLI binary pending license confirmation) are depended upon only as the user's own separately-installed, separately-licensed executables — never vendored, bundled, or redistributed.
- **No monetization, no backend, in current scope.** Any future change to either requires a new, explicit decision — not an incremental drift during implementation.
- **Existing engineering policies are respected, not rewritten.** AGENTS.md, CLAUDE.md, and Copilot instructions files the user or contributors add are read and honored; Orpheus does not silently rewrite them.

## Development Workflow

- Specification-Driven Development via GitHub Spec Kit's shape (constitution → spec → plan → tasks → implement), whether or not the Spec Kit CLI itself is adopted (open decision, see `docs/technical-feasibility.md` §Spec Kit).
- Every architectural decision significant enough to affect provider integration, security, or the provider/account/agent/session/task separation is documented before implementation, not discovered after the fact.
- No production code, dependency installs, or commits happen without the explicit step described in the Global Engineering Rules' workflow: inspect existing implementation → identify reusable patterns → ask about missing requirements → implement the smallest reasonable solution → run relevant tests and report results.

## Governance

This constitution supersedes ad hoc practice within this repository but never the Global Engineering Rules, which it supplements. Amendments require: a documented rationale, an explicit version bump per the semver rule below, and the author's approval before taking effect. All reviews of specs, plans, and implementation must verify compliance with both this constitution and the Global Engineering Rules. Complexity introduced against Principle VI must be justified in writing (e.g., a plan's Complexity Tracking table, if Spec Kit's workflow is adopted).

Versioning: MAJOR = backward-incompatible principle removal/redefinition; MINOR = a new or materially expanded principle/section; PATCH = wording clarifications with no semantic change.

**Version**: 1.0.0 | **Ratified**: 2026-12-13 | **Last Amended**: 2026-12-13
