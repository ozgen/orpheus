<img src="media/orpheus-icon.png" alt="Orpheus logo" width="128">

# Orpheus

> **Your agents. Your accounts. Your rules.**

Orpheus is a free, open-source, local-first VS Code extension that orchestrates your **own, already-authorized** AI coding agent accounts — starting with OpenAI Codex (Claude and Copilot are planned for later phases) — into a customizable AI engineering team inside one editor. Orpheus is not an AI model provider; it coordinates existing provider accounts under your own authorization and rules. See [docs/product-vision.md](docs/product-vision.md) for the full vision.

## Status

**Development preview.** The Codex adapter, chat, agent/account management and delegation are implemented. Automated tests cover domain logic, mocked host flows and credential-free native protocol checks. Live-provider and visual acceptance remain pending; see [DEVELOPMENT.md](DEVELOPMENT.md).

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

GNU GPLv3 — see [LICENSE](LICENSE). The pinned Apache-2.0 Codex runtime is distributed through npm and included in the extension; no global CLI installation is required. Future proprietary provider tools must remain separately installed and licensed. See [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

## Development preview

Requires VS Code **1.106+** and Node **22.6+** for local development. Run `npm ci`,
then press **F5** using “Run Orpheus Extension”. The pre-launch task compiles the
extension. In the Extension Development Host, run **Orpheus: Open Chat** from the
Command Palette. The view defaults to the Secondary Side Bar; VS Code preserves
your chosen view location. Enable **View → Appearance → Secondary Side Bar** if it
is hidden.

Choose **Sign in with ChatGPT**, complete the browser authorization, then configure
an agent through the settings control. Model and reasoning controls use Codex's
catalog. Press Enter to send and Shift+Enter for a newline. The initial permission
mode is read-only with explicit escalation approval. The maintainer has confirmed basic authenticated chat, repository operations and
approval requests. The latest presentation changes still require F5 verification; see
[DEVELOPMENT.md](DEVELOPMENT.md). No paid API fallback is configured.

Execution timeouts are disabled by default. Configure
`orpheus.executionTimeoutSeconds` in VS Code settings or override it in the agent
form; a blank agent value inherits the global setting and zero disables it.
Connection, protocol-request and stream-inactivity timeouts have separate settings
and also default to disabled. The workspace **Change** control can select a
repository or a general conversation with native filesystem restrictions.
