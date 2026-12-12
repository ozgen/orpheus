# Orpheus

> **Your agents. Your accounts. Your rules.**

Orpheus is a free, open-source, local-first VS Code extension that orchestrates your **own, already-authorized** AI coding agent accounts — initially OpenAI Codex, Claude Code, and GitHub Copilot — into a customizable AI engineering team inside one editor. Orpheus is not an AI model provider; it coordinates existing provider accounts under your own authorization and rules. See [docs/product-vision.md](docs/product-vision.md) for the full vision.

## Status

**Discovery and specification phase — no implementation yet.** This repository currently contains research, principles, and planning documents only. Nothing here should be treated as a working extension.

## Start here

- [docs/product-vision.md](docs/product-vision.md) — what Orpheus is and isn't.
- [docs/provider-capabilities.md](docs/provider-capabilities.md) — researched, sourced capability matrix for Codex, Claude Code, Copilot, and the VS Code APIs.
- [docs/technical-feasibility.md](docs/technical-feasibility.md) — what's feasible, blocked, or still unresolved.
- [docs/security.md](docs/security.md) — permission/approval model and provider ToS constraints.
- [docs/architecture.md](docs/architecture.md) — module structure, provider-adapter contract, and open decisions.
- [docs/roadmap.md](docs/roadmap.md) and [docs/poc-plan.md](docs/poc-plan.md) — what comes next, and in what order.
- [.specify/memory/constitution.md](.specify/memory/constitution.md) — project principles, supplementing the maintainer's own engineering rules.
- [specs/001-orpheus-foundation/](specs/001-orpheus-foundation/) — the initial feature spec, implementation plan, and task breakdown (GitHub Spec Kit shape).

## License

GNU GPLv3 — see [LICENSE](LICENSE). Orpheus depends on provider tools (Codex CLI/SDK, Claude Code, Copilot CLI/SDK) only as the user's own separately-installed, separately-licensed executables; none are vendored or redistributed by this project.
