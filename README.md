<img src="media/orpheus-icon.png" alt="Orpheus logo" width="128">

# Orpheus

> **Your agents. Your accounts. Your rules.**

Orpheus is a free, open-source, local-first VS Code extension that turns your **own, already-authorized** AI coding agent accounts into one elastic, agent-led engineering team inside a single editor. It holds no model and no inference endpoint; every response comes from a provider you're already signed in to, and Orpheus only coordinates which agent does what, when, and under what permissions. See [docs/product-vision.md](docs/product-vision.md) for the full vision.

## Why Orpheus

- **One chat surface for every provider you already pay for**, instead of separate extensions and panels.
- **Elastic collaboration, not a fixed pipeline.** Any eligible agent can propose a plan for a complex objective; you review, edit, approve, or reject it before anything runs.
- **Delegation never escalates permissions.** A handoff is always re-evaluated against the receiving agent's own policy, and every delegated or plan-driven task shows up in the conversation like any other turn.

## Example

`@architect` (Codex) is asked to add a feature. It discovers `@coder` (Copilot) and `@reviewer` (Codex) are available and proposes a two-task plan: implement, then review. You edit and approve it β€” nothing runs yet. Clicking **Start execution** dispatches the implementation to `@coder`, then feeds its result into the review task for `@reviewer`, one task at a time, with pause/cancel available throughout.

## Supported providers

| Provider         | Status                                                                    |
| ---------------- | ------------------------------------------------------------------------- |
| OpenAI Codex     | Implemented (sign in with ChatGPT)                                        |
| GitHub Copilot   | Implemented (device-code sign-in); currently requires running from source |
| Anthropic Claude | Implemented (native CLI, dev host only)                                   |

Each account signs in through that provider's own sanctioned flow; credentials are stored only in VS Code's `SecretStorage`, never read from disk or a browser session. Claude is the exception: Orpheus launches your own installed Claude Code CLI and you sign in through its native terminal. No API key, no bundled binary, no Orpheus-side login. See [docs/claude-native-f5.md](docs/claude-native-f5.md) for the legal basis.

## Capabilities

- Chat with a configured agent: streaming, cancellation, and persistence across restarts.
- Multiple agent aliases on one account, each with independent instructions and threads.
- Dynamic teammate discovery and manual delegation, same-provider or cross-provider.
- Configurable delegation authorization: directed grants per conversation or workspace, batch selection, revocation β€” no more re-approving every repeat handoff.
- Agent-led collaboration planning: any eligible agent can propose a multi-task plan for you to edit, approve, or reject. Approval never starts execution by itself.
- Automatic, dependency-aware sequential execution of an approved plan, with start/pause/resume/cancel and safe restart recovery.
- Account quota display, per-agent context-usage telemetry, manual context compaction, and persistent prompt queues with mid-turn steering.
- Claude (native CLI, dev host only): streaming turns with scoped native-execution authorization (once, per conversation, or per workspace, revocable in Management) instead of a prompt every turn. No Orpheus-level sandbox; runs under the CLI's own policy and billing.

**Experimental:** an Orpheus-managed local MCP server as an alternate delegation transport for Codex (off by default); it's the only transport for Copilot.

**Restricted:** native ChatGPT-session Codex accounts are implemented but disabled (breaks native execution under Orpheus's credential isolation); Codex-to-Copilot delegation only works at the most permissive permission tuple, which the UI doesn't yet expose; Claude is limited to the extension development host and has no quota/model/reasoning discovery.

**Planned:** packaging Claude support for a non-development build; parallel task dispatch, replanning, and intelligent agent selection within a plan (today's executor is sequential-only).

## Install and run (development preview)

Not yet published to the Marketplace β€” run from source. Requires VS Code **1.106+** and Node **22.6+**.

1. `npm ci`, then press **F5** ("Run Orpheus Extension").
2. Run **Orpheus: Open Chat** from the Command Palette (Secondary Side Bar by default).
3. Run **Orpheus: Sign In**, choose a provider, then **Orpheus: Configure Agent**.
4. Mention an agent by alias in the composer, or open **Orpheus: Management** for agents, accounts, and delegation grants.

Before contributing, run `npm run typecheck`, `npm run lint`, `npm run format:check`, and `npm test` (no live provider account needed).

## Security and limitations

- VS Code Workspace Trust is required; Orpheus does not run in untrusted or virtual workspaces.
- Delegation grants and credentials live in `SecretStorage`, not plain-JSON session files β€” this isn't a sandbox against another process running as the same OS user.
- A packaged `.vsix` today would only include Codex: Copilot's SDK/CLI platform packages aren't yet bundled, pending an open licensing question (see [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)). Claude needs no bundling; it launches your own installed executable.

## License

GNU GPLv3; see [LICENSE](LICENSE). The Apache-2.0 Codex runtime is bundled via npm; no global CLI install is required. The Copilot CLI/SDK are proprietary and not currently bundled (see above). Full dependency licenses: [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

## Learn more

- [docs/product-vision.md](docs/product-vision.md), [docs/architecture.md](docs/architecture.md), [docs/security.md](docs/security.md), [docs/provider-capabilities.md](docs/provider-capabilities.md)
- [specs/001-orpheus-foundation/](specs/001-orpheus-foundation/): feature spec, plan, and tasks (GitHub Spec Kit shape)
- [DEVELOPMENT.md](DEVELOPMENT.md): current status and open verification items (the authoritative source β€” `docs/roadmap.md` predates several shipped features)
