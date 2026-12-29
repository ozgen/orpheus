# Security

Current implementation status: [DEVELOPMENT](../DEVELOPMENT.md). Historical research and superseded proposals are preserved in [research](../specs/001-orpheus-foundation/research.md). Workspace ownership supersedes profile-wide exclusion. Provider authentication, permission and billing boundaries are unchanged.

Findings and principles from the discovery phase. This document records security requirements and implementation limits; historical discovery statements must be read with the later verification amendments.

## Core rule (from the product brief, reaffirmed by research)

**Permissions must be enforced by supported runtime mechanisms, never by prompt instructions alone.** Every provider researched backs this with an actual mechanism:

- **Codex app-server**: distinct approval-request RPCs for command execution, file changes, and permission grants, gated by `approval_policy`/`sandbox_mode` enforced by the sandbox, not by the model.
- **Claude Code / Agent SDK**: a documented 6-step evaluation chain (hooks → deny rules → ask rules → permission mode → allow rules → `canUseTool`) enforced by the CLI/SDK runtime. Documented pitfall to design around: **auto-approved tool calls never reach `canUseTool`**: a `PreToolUse` hook is required to observe them; `allowedTools` does not constrain `bypassPermissions` mode.
- **Copilot**: VS Code Workspace Trust gates file/command execution at the extension-host level; the Copilot SDK adds `onPermissionRequest` plus `permission.requested`/`permission.completed` events as an interceptable hook. The editor's own Copilot session exposes no equivalent interception point to a third-party extension: which is why Orpheus's permission-enforcement design must route Copilot work through the SDK, not assume it can observe the in-editor session.

Orpheus's own orchestration logic sits on top of these mechanisms and must never substitute a written instruction ("please ask before doing X") for an actual gate.

## Agents must not approve their own requests or grant permissions to others

This is a brief requirement, not yet something any researched provider enforces for Orpheus specifically: each provider's permission system is scoped to _that provider's_ tool calls within _that provider's_ session. Cross-agent delegation (e.g. Codex asking Claude to do something) therefore needs an Orpheus-level policy layer that:

- Treats a delegation request from Agent A to Agent B as a new permission decision, not an inherited one.
- Never lets Agent A's own approval state (e.g. it being in `bypassPermissions` mode) carry over to work it delegates to Agent B.
- Surfaces delegated actions to the user for approval according to the _receiving_ agent's configured permission mode, not the delegating agent's.

This is an architectural requirement for the orchestration core (see `docs/architecture.md`), not something any provider gives Orpheus for free.

## Workspace trust

VS Code's Workspace Trust model (`capabilities.untrustedWorkspaces`, `workspace.isTrusted`, Restricted Mode blocking code execution/debuggers/tasks) is the baseline Orpheus's own extension host operates under. No documented API exists for an extension to programmatically request workspace trust: Orpheus must respect the user's existing trust decision, never try to prompt around it.

## Subscription/account authorization: provider-specific legal postures

- **OpenAI**: SIWC ChatGPT-plan-usage explicitly sanctions what Orpheus needs (third-party, open-source, local app driving the user's own ChatGPT plan): but the program is in **preview**, requires PKCE + stable client identity (`ext_agent_host_id`, honest `agent_name_hint`/`name`/`title`/`version`), and requires Orpheus to manage token refresh itself (including restarting the app-server process on refresh).
- **Anthropic**: offering claude.ai login or rate limits inside Orpheus **requires prior Anthropic approval**, which Orpheus does not have. Until/unless obtained, Orpheus's sanctioned path for Claude is the user's own Anthropic API key (pay-per-token) or a cloud provider (Bedrock/Google Agent Platform/Microsoft Foundry), not subscription orchestration. This is a hard constraint on the MVP's Claude integration, not a future nice-to-have.
- **GitHub/Copilot**: Copilot SDK/CLI usage against the user's own entitlement is sanctioned by design. **Resolved 2026-12-16** (`docs/provider-capabilities.md` §4a): the Generative AI Services Terms only govern volume-licensing/enterprise customers; an individual Copilot subscriber (Orpheus's target segment) is governed by the standard GitHub Terms of Service §J and the Acceptable Use Policies, both now read directly — neither restricts SDK/CLI-based third-party orchestration of a user's own session. No remaining ToS blocker for this segment; enterprise/volume-licensed usage would need its own review if ever in scope.
- **Admin controls must be respected, not bypassed.** Claude Code's `forceLoginMethod`/`forceLoginOrgUUID`/`allowedProviders` managed settings can refuse an Orpheus-launched session outright on an enterprise machine. This is correct behavior; Orpheus must surface the resulting error to the user, never attempt a workaround.

## No account-switching to circumvent restrictions

Reaffirming the product brief directly: Orpheus's adaptive routing (`docs/architecture.md`) may select among the user's own configured accounts based on availability and quota, but must never use multi-accounting or account-switching as a means to exceed a single account's rate limits or ToS. The one documented exception where multiple _accounts_ are a first-class, sanctioned feature is the Copilot SDK (`account.list`/`setActive`): and even there, each account's own entitlement is the ceiling, not something to be pooled or laundered across accounts.

## Credential handling

No provider researched allows (or needs) Orpheus to read credentials through unsupported mechanisms:

- Codex: Orpheus runs its own SIWC OAuth/PKCE flow (`src/providers/codex/codexAuth.ts`) rather than reading `~/.codex/auth.json` or any other file the installed Codex VS Code extension manages: confirmed during implementation that an ambient authenticated session exists in `~/.codex` on at least one dev machine, and deliberately **not relied upon**, per the explicit decision to keep Orpheus's own account isolation separate from whatever the installed extension shares. Resulting tokens are stored via VS Code's `SecretStorage` API (`src/accounts/codexCredentialStore.ts`), never in the plain-JSON `storage` module used for non-secret account metadata.
- Claude Code: macOS Keychain or `~/.claude/.credentials.json` (0600): per-account via `CLAUDE_CONFIG_DIR`, again mediated entirely through the CLI's own `/login`/`setup-token` flow.
- Copilot: GitHub OAuth session, PAT, or SDK-provided `tokenProvider` callback.

Orpheus's own responsibility is to orchestrate _these documented auth flows_ (triggering `/login`, holding the resulting config-dir path or access token in memory/at-rest per the provider's own convention), never to parse keychains directly, scrape browser sessions, or store a provider's secret in a location the provider itself doesn't use.

## Open security questions carried to the roadmap

1. ~~Legal review of GitHub's Generative AI Services Terms / Marketplace Terms of Use~~ (**resolved 2026-12-16**: texts retrieved and read; no blocker found for individual-subscriber use — see §"Subscription/account authorization" above).
2. Whether to pursue Anthropic's "prior approval" path for subscription orchestration at all: Claude is deferred past this MVP entirely (resolved FR-008); this is a Phase 2 question, not an MVP one.
3. Design of the cross-agent delegation permission layer described above: this is net-new Orpheus logic with no provider precedent to lean on, and deserves its own spec once the PoC's basic delegation path is validated.
4. ~~The real Codex integration mechanism~~ (**resolved**: Option A (`@openai/codex` npm package for binary distribution + Orpheus's own JSON-RPC client), see `docs/technical-feasibility.md` §"Codex integration mechanism." Remaining sub-question: the real-provider test tier (live sign-in + `thread/start`/`turn/start`) has not yet run) see `DEVELOPMENT.md`.

## Implementation verification: 2026-12-13

The handoff adapter contained placeholder turn and approval RPC shapes. The
correction uses schemas generated by the installed `@openai/codex@0.177.4`
(`codex app-server generate-ts`), rather than treating fixture success as proof
of protocol compatibility. Command/file approvals are server-initiated requests:
responses preserve the original string or numeric ID and use `accept`/`decline`.
Unknown requests fail closed. Permission-profile grants are denied with an empty
profile scoped to the turn. No session-wide grants or unrestricted mode are offered.

The user selected read-only sandboxing with on-request escalation for the first
live conversation. Both new/resumed threads and turns explicitly enforce that
mode with user review. VS Code Workspace Trust must gate submission and approval.
Orpheus uses a separate runtime home for each account and removes inherited API
keys; the explicit SIWC token is the only supported inference credential.

Authentication must validate the ID token and granted plan-usage scope before
saving a new account. The user approved `jose` for this validation. Real OAuth,
sandbox enforcement and inference remain unverified until the interactive test.

## Runtime regression safeguards: 2026-12-13

Workspace-free turns use a named native filesystem profile rather than assuming
that cwd or legacy read-only mode prevents repository reads. It grants minimal
system reads and reads only under the conversation's managed directory, disables
network access, and uses `approvalPolicy: never`. If experimental profiles cannot
be negotiated, this mode fails closed. Native no-inference tests verify an allowed
read and a denied unrelated repository read; this is separate from live inference.
Profile configuration follows the [pinned runtime source](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/core/src/config/permissions.rs)
and was accepted by the installed 0.177.4 binary.

Orpheus independently validates delegation authorization, account/provider bindings,
workspace trust, originating session/thread, and active-task context. Unknown
receiving-agent authorization values deny delegation. Cycles cannot re-enter an
active agent. Parent cancellation invalidates dependent work and approvals. Storage
keys reject namespace traversal, session mutations serialize, and JSON replacements
are atomic. These safeguards do not implement unspecified global/account/session/task
policy configuration: the full multi-layer policy requirement stays open in T042.

## Chat presentation and approval review

The presentation increment supersedes the earlier one-time-only approval UI.
Explicit user choices can now select the pinned native v2 session, amendment and
permission-profile options. Runtime enforcement, trust and workspace-free gates
remain intact. The browser sends only request-scoped option IDs; the adapter owns
and validates native response payloads. Unknown/stale choices cannot grant access.

Markdown is tokenized with approved marked 18.4.1 and rendered through a fixed
DOM allowlist. No response HTML, scripts, event attributes, remote image loads or
command links execute. HTTP(S) links open only on a user click. Local references
are resolved against the active conversation workspace, checked with real paths,
and opened through a dedicated VS Code handler rather than arbitrary commands.

## Session permission selection and clipboard acknowledgements

Composer settings are scoped to a conversation and logical agent; they do not
mutate persistent agent defaults or resolve pending approvals. Only pinned native
Codex values are offered. Full access is an explicit user selection with a risk
confirmation, applies only to subsequent execution and remains subject to native
managed restrictions. Workspace-free profiles continue to enforce their stronger
restrictions. Unknown permission values fail closed.

Shorter approval labels retain request-scoped IDs and exact native decisions;
complete proposed persistent rules are exposed as expandable details, never
pre-authorized. Code and response copy actions use the VS Code clipboard API,
acknowledge successful writes before showing confirmation, and never invoke shell
or provider execution. Model HTML remains inert. Clicking a local file link opens a VS Code text preview.
Absolute links can point outside the conversation, including in general chat. Relative
links need a unique match across selected roots. External relative links and common
sensitive paths such as dotfiles and private keys require confirmation. This check
uses path names and cannot identify every file containing secrets. A preview never
adds a repository, attaches file content or changes agent permissions.
