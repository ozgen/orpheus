# Orpheus — Product Vision

> **Your agents. Your accounts. Your rules.**

## What Orpheus is

Orpheus is a free, open-source, local-first VS Code extension that orchestrates a user's **own, already-authorized** AI coding agent accounts — initially OpenAI Codex, Claude Code, and GitHub Copilot — into a customizable AI engineering team working inside one editor.

Orpheus is **not** an AI model provider. It holds no model, no inference endpoint, and no proprietary account relationship with any AI vendor. It is a coordination layer: it decides which agent does what, when, and under what permissions, and it delegates the actual reasoning and execution to the providers the user has already signed up with.

## Why

Developers increasingly hold multiple AI coding subscriptions (ChatGPT Plus/Pro for Codex, a Claude plan, a GitHub Copilot seat) but have no way to make those tools collaborate as a team inside one workflow — assign one agent a reviewer role, have another implement, let a third mop up formatting, and have failures or quota exhaustion in one account fail over to another without re-authenticating or losing context. Orpheus exists to fill that gap without inventing a new AI provider relationship or a new subscription.

## Scope boundaries (non-goals for this project)

- **Not a model provider.** Orpheus never calls a model API directly to generate the completions it ships as "Orpheus output" — it always calls through a supported provider integration under the user's own authorization.
- **Not a backend product.** No mandatory server-side component; the extension runs entirely on the user's machine. Any optional cloud-session surface a provider exposes (e.g. VS Code Agent Sessions, Codex cloud) is used opportunistically, never required.
- **No monetization in this phase.** Monetization strategy is explicitly out of scope for the current discovery/specification work and for the MVP.
- **No credential harvesting.** Orpheus authenticates only through mechanisms each provider documents and sanctions (OAuth/device flows, provider CLIs, provider SDKs, API keys the user supplies). It does not read keychains, scrape browser sessions, or reverse-engineer undocumented auth flows.
- **No circumvention of provider restrictions.** Orpheus does not use account switching, multi-accounting, or routing tricks to exceed a provider's rate limits or ToS. Where a provider's terms prohibit a pattern Orpheus would otherwise use (see `docs/provider-capabilities.md` and `docs/technical-feasibility.md` for the Anthropic subscription-orchestration restriction specifically), Orpheus does not implement that pattern until the provider sanctions it.

## Target users (initial)

Individual developers and small teams who already hold one or more of: a ChatGPT Plus/Pro/Business plan, a Claude Pro/Max/Team plan, or a GitHub Copilot seat, and who want those tools to collaborate rather than operate as three disconnected chat windows.

## Success looks like

A developer opens one chat surface in VS Code, mentions `@cox` and `@cal` by the aliases they configured, and gets a multi-agent workflow (analysis → review → implementation → review) running across their existing Codex and Claude accounts, with session state, decisions, and permission grants persisted and resumable — without Orpheus ever asking for a new subscription or a new API key the user didn't already intend to use.
