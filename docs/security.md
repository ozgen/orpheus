# Security

Findings and principles from the discovery phase. This is a requirements/principles document, not an implementation — no security code exists yet.

## Core rule (from the product brief, reaffirmed by research)

**Permissions must be enforced by supported runtime mechanisms, never by prompt instructions alone.** Every provider researched backs this with an actual mechanism:

- **Codex app-server**: distinct approval-request RPCs for command execution, file changes, and permission grants, gated by `approval_policy`/`sandbox_mode` enforced by the sandbox, not by the model.
- **Claude Code / Agent SDK**: a documented 6-step evaluation chain (hooks → deny rules → ask rules → permission mode → allow rules → `canUseTool`) enforced by the CLI/SDK runtime. Documented pitfall to design around: **auto-approved tool calls never reach `canUseTool`** — a `PreToolUse` hook is required to observe them; `allowedTools` does not constrain `bypassPermissions` mode.
- **Copilot**: VS Code Workspace Trust gates file/command execution at the extension-host level; the Copilot SDK adds `onPermissionRequest` plus `permission.requested`/`permission.completed` events as an interceptable hook. The editor's own Copilot session exposes no equivalent interception point to a third-party extension — which is why Orpheus's permission-enforcement design must route Copilot work through the SDK, not assume it can observe the in-editor session.

Orpheus's own orchestration logic sits on top of these mechanisms and must never substitute a written instruction ("please ask before doing X") for an actual gate.

## Agents must not approve their own requests or grant permissions to others

This is a brief requirement, not yet something any researched provider enforces for Orpheus specifically — each provider's permission system is scoped to _that provider's_ tool calls within _that provider's_ session. Cross-agent delegation (e.g. Codex asking Claude to do something) therefore needs an Orpheus-level policy layer that:

- Treats a delegation request from Agent A to Agent B as a new permission decision, not an inherited one.
- Never lets Agent A's own approval state (e.g. it being in `bypassPermissions` mode) carry over to work it delegates to Agent B.
- Surfaces delegated actions to the user for approval according to the _receiving_ agent's configured permission mode, not the delegating agent's.

This is an architectural requirement for the orchestration core (see `docs/architecture.md`), not something any provider gives Orpheus for free.

## Workspace trust

VS Code's Workspace Trust model (`capabilities.untrustedWorkspaces`, `workspace.isTrusted`, Restricted Mode blocking code execution/debuggers/tasks) is the baseline Orpheus's own extension host operates under. No documented API exists for an extension to programmatically request workspace trust — Orpheus must respect the user's existing trust decision, never try to prompt around it.

## Subscription/account authorization — provider-specific legal postures

- **OpenAI**: SIWC ChatGPT-plan-usage explicitly sanctions what Orpheus needs (third-party, open-source, local app driving the user's own ChatGPT plan) — but the program is in **preview**, requires PKCE + stable client identity (`ext_agent_host_id`, honest `agent_name_hint`/`name`/`title`/`version`), and requires Orpheus to manage token refresh itself (including restarting the app-server process on refresh).
- **Anthropic**: offering claude.ai login or rate limits inside Orpheus **requires prior Anthropic approval**, which Orpheus does not have. Until/unless obtained, Orpheus's sanctioned path for Claude is the user's own Anthropic API key (pay-per-token) or a cloud provider (Bedrock/Google Agent Platform/Microsoft Foundry) — not subscription orchestration. This is a hard constraint on the MVP's Claude integration, not a future nice-to-have.
- **GitHub/Copilot**: Copilot SDK/CLI usage against the user's own entitlement appears sanctioned by design, but the specific clauses on automated/programmatic access in GitHub's Generative AI Services Terms and the Marketplace Terms of Use could not be retrieved in this research pass (both returned 404 at their expected paths) — flagged as an open item requiring either a successful re-fetch or legal review before shipping a Copilot integration.
- **Admin controls must be respected, not bypassed.** Claude Code's `forceLoginMethod`/`forceLoginOrgUUID`/`allowedProviders` managed settings can refuse an Orpheus-launched session outright on an enterprise machine. This is correct behavior; Orpheus must surface the resulting error to the user, never attempt a workaround.

## No account-switching to circumvent restrictions

Reaffirming the product brief directly: Orpheus's adaptive routing (`docs/architecture.md`) may select among the user's own configured accounts based on availability and quota, but must never use multi-accounting or account-switching as a means to exceed a single account's rate limits or ToS. The one documented exception where multiple _accounts_ are a first-class, sanctioned feature is the Copilot SDK (`account.list`/`setActive`) — and even there, each account's own entitlement is the ceiling, not something to be pooled or laundered across accounts.

## Credential handling

No provider researched allows (or needs) Orpheus to read credentials through unsupported mechanisms:

- Codex: Orpheus runs its own SIWC OAuth/PKCE flow (`src/providers/codex/codexAuth.ts`) rather than reading `~/.codex/auth.json` or any other file the installed Codex VS Code extension manages — confirmed during implementation that an ambient authenticated session exists in `~/.codex` on at least one dev machine, and deliberately **not relied upon**, per the explicit decision to keep Orpheus's own account isolation separate from whatever the installed extension shares. Resulting tokens are stored via VS Code's `SecretStorage` API (`src/accounts/codexCredentialStore.ts`), never in the plain-JSON `storage` module used for non-secret account metadata.
- Claude Code: macOS Keychain or `~/.claude/.credentials.json` (0600) — per-account via `CLAUDE_CONFIG_DIR`, again mediated entirely through the CLI's own `/login`/`setup-token` flow.
- Copilot: GitHub OAuth session, PAT, or SDK-provided `tokenProvider` callback.

Orpheus's own responsibility is to orchestrate _these documented auth flows_ (triggering `/login`, holding the resulting config-dir path or access token in memory/at-rest per the provider's own convention) — never to parse keychains directly, scrape browser sessions, or store a provider's secret in a location the provider itself doesn't use.

## Open security questions carried to the roadmap

1. Legal review of GitHub's Generative AI Services Terms / Marketplace Terms of Use (texts not retrieved).
2. Whether to pursue Anthropic's "prior approval" path for subscription orchestration at all — Claude is deferred past this MVP entirely (resolved FR-008); this is a Phase 2 question, not an MVP one.
3. Design of the cross-agent delegation permission layer described above — this is net-new Orpheus logic with no provider precedent to lean on, and deserves its own spec once the PoC's basic delegation path is validated.
4. ~~The real Codex integration mechanism~~ — **resolved**: Option A (`@openai/codex` npm package for binary distribution + Orpheus's own JSON-RPC client), see `docs/technical-feasibility.md` §"Codex integration mechanism." Remaining sub-question: the real-provider test tier (live sign-in + `thread/start`/`turn/start`) has not yet run — see `DEVELOPMENT.md`.
