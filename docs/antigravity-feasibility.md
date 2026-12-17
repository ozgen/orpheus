# Google Antigravity: fourth-provider feasibility

Reviewed: 2026-12-17. Documentation review only (`antigravity.google/docs/cli/acp/`, `/docs/ide/extensions/acp/`, `/docs/cli/reference/`, `/docs/faq/`, `/terms/`, `/docs/cli/commands/usage`), plus inspection of Orpheus's existing provider contract and the three implemented adapters. No install, no authentication, no CLI execution, no code changes.

**Verdict: a viable fourth-provider candidate via its official ACP interface, with fewer open questions than Claude had, and none of them legal.** Unlike Claude's still-unresolved "hosting vs. SDK product" classification (`docs/claude-code-feasibility.md`), Antigravity's own Terms explicitly name and permit the exact integration shape Orpheus needs: wrapping the unmodified harness in a third-party UI via ACP, and using it as a subagent from another harness. What remains are narrow, answerable technical gaps (account isolation, exact ACP/quota schemas, CLI distribution), not a standing permission question. This report does not implement anything or change `ProviderAdapter`.

## Confirmed permission basis

Antigravity's [Terms](https://antigravity.google/terms/) state that "running the unmodified Antigravity harness through its supported interfaces — such as wrapping it with a third-party user interface (e.g., via agent client protocol), calling it as a tool or subagent from another harness" is permitted, alongside "custom agents, MCP servers, skills, rules, hooks, plugins, or supported prompt extensions." This covers both halves of what Orpheus needs: a third-party chat surface over ACP, and agent-to-agent delegation through Orpheus's own MCP tools (`list_teammates`/`delegate_task`/`propose_plan`/`get_plan`).

The same Terms prohibit: using Antigravity entitlements/credentials (e.g. OAuth tokens) directly inside third-party software outside the official runtime; modifying or bypassing the runtime, or repurposing it as a raw model proxy; and sharing, pooling, or reselling entitlements across users. All three match Orpheus's existing posture for Claude/Codex/Copilot already — spawn the user's own unmodified binary, never touch its credential store, never pool accounts.

Per the [FAQ](https://antigravity.google/docs/faq/), personal Google Accounts — including the free tier — can use Antigravity on any individual plan, with Google One AI Pro/Ultra raising quota; no API key is required for subscription use. This is the same "no new paid key needed" shape as Claude Pro/Max and Codex's ChatGPT sign-in.

## Documented technical fit

Full 20-dimension table in [`docs/provider-capabilities.md` §6](provider-capabilities.md). Summary of what's confirmed vs. open:

| Concern | Status |
| --- | --- |
| Native auth / subscription | **Confirmed.** `agy login` / `agy acp --login` OAuth for personal Google Accounts and Gemini Enterprise; credentials cached and reused between CLI and ACP. |
| Third-party ACP + agent-to-agent orchestration | **Confirmed**, explicitly, by name — see above. The one question Claude's process couldn't close is already closed here. |
| ACP channel | **Confirmed to exist**: `agy acp` is a stdio JSON-RPC server; JetBrains/Android Studio/Zed install it natively from the ACP Registry. **Open**: exact method names (`session/new`/`session/prompt`/`session/cancel`/`session/request_permission` or equivalent) aren't enumerated on the fetched pages — needs direct schema confirmation (ACP is Zed's open cross-vendor protocol; Google's implementation should conform to it, but must be checked, not assumed). |
| Model / reasoning-effort discovery | **Confirmed and well-documented**: `agy models [--json]`, `--model`/`/model`, `--effort low..max`/`/effort`. Better-documented than Claude's (no catalog command there). |
| MCP integration | **Confirmed, same direction as today's architecture**: `--ide-mcp-port` lets the agent consume the *editor's* MCP server — i.e. Orpheus stays the MCP server, Antigravity's agent is the client, exactly like Claude/Codex/Copilot today. No redesign of `mcpServerHost.ts` needed in principle; **open**: whether a TCP port specifically is required or whether ACP's own session parameters can carry MCP server definitions instead (cheaper to adopt if so). |
| Quota retrieval | **Confirmed to exist, better than Claude's dead end**: `agy usage`/`agy quota --json` (CLI v1.5.22+) reports per-model-group remaining quota (percent or count) and reset time, structurally close to Codex's `account/rateLimits/read`. **Open**: exact JSON field names — treat as "needs live verification once installed," the same caveat Codex's quota shape carried before a live check corrected it. Also: unavailable when signed in via `GEMINI_API_KEY`, which independently argues for excluding that path. |
| Independent account isolation | **Open — the main technical gap.** No documented env var/flag equivalent to `CLAUDE_CONFIG_DIR`/`CODEX_HOME` was found for relocating `agy`'s credential/config store (`~/.gemini/antigravity-cli/settings.json`) per account. Until this is confirmed, Orpheus cannot claim independent multi-account support for this provider. |
| Paid-usage / credential-fallback prevention | **Risk identified, same shape as Claude's `AMBIENT_CREDENTIAL_ENV_VARS` fix.** A `modelProvider: "gemini"` setting plus `GEMINI_API_KEY` env var switches to direct pay-per-token billing, bypassing subscription login and losing `agy usage` visibility entirely. An adapter must strip/pin this off before every spawn. Full list of other ambient Google-credential env vars (ADC-style: `GOOGLE_APPLICATION_CREDENTIALS`, `GOOGLE_GENAI_USE_VERTEXAI`, `GOOGLE_CLOUD_PROJECT`, etc.) is unconfirmed from the fetched pages — needs the full config reference, not guessed. |
| CLI distribution / license | **Open.** Binary is `agy`; install method and license weren't stated on the fetched reference page. Doesn't block the integration shape (Orpheus only ever spawns the user's own separately-installed binary, same as Claude/Codex/Copilot), but the capabilities-matrix licensing row needs a real citation before it's written as fact. |

## Smallest recommended integration (for a future, separate implementation plan)

Depend on the user's own separately-installed `agy` executable, same as the other three providers. A new `src/providers/antigravity/` module would mirror the existing shape with no core redesign:

- `antigravityRuntime.ts` — PATH/standard-location detection and `--version` gating, modeled directly on `claudeRuntime.ts`'s `resolveClaudeExecutable()`/`readClaudeVersion()` (not Codex's npm-bundled-binary resolver, since `agy` isn't distributed that way).
- `acpClient.ts` — a JSON-RPC-over-stdio client against the ACP schema, modeled on `codex/jsonRpcClient.ts`'s pending-request/abort-signal shape, spawning `agy acp` per session.
- `antigravityAdapter.ts` — implements `ProviderAdapter`: `submitPrompt`/`streamResponse` over ACP prompt/update messages, `cancel` over ACP's cancellation method, `resolvePermissionRequest` over ACP's permission-request flow, `listModels` via `agy models --json`. `readQuota` capability starts `false` until the `agy usage --json` schema is live-verified — the same caution Claude's `readQuota: false` used while its own quota question was open.
- `antigravityAdapterRegistry.ts` — implements `AdapterRegistry`. Cannot claim independent per-account isolation until the config-directory question above is resolved; if no such mechanism exists, the registry must say so rather than assume it.
- Composition-root wiring in `src/extension.ts` (same shape as the other three), a `provider: 'antigravity'` discriminator threaded through `agentPermissions.ts` and `delegationAuthorization.ts`'s `delegationSecurity()`.
- No authorization gate analogous to Claude's `nativeExecutionAuthorization.ts` is assumed necessary by default — there is no unresolved legal classification driving that gate here. Whether any consent UI is still warranted (e.g. around the ACP permission-request flow, or first-time paid-usage confirmation) is a decision for the actual implementation plan, not asserted here.

This mirrors the existing `ProviderAdapter`/`AdapterRegistry` contract (`src/providers/provider.contract.ts`) without new abstractions: the registry/capability-flag pattern already accommodates a provider that under-implements some methods (quota, resume) and strongly implements others (model/effort discovery).

## Required before implementation

1. Confirm an account-isolation mechanism for `agy` (config/credentials directory override) exists and how to invoke it — without this, multi-account support for this provider cannot be offered.
2. Confirm the full ambient-credential-env-var list to strip (beyond `GEMINI_API_KEY`) from Antigravity's own config/CLI reference docs.
3. Confirm `agy`'s install/distribution method and binary license.
4. Confirm the ACP method/schema names Antigravity actually implements (cross-reference the published ACP spec, or probe a live install, the way Codex's quota shape was corrected in `docs/provider-capabilities.md` §2b).
5. Confirm whether MCP wiring goes through `--ide-mcp-port` specifically or through ACP session parameters, to decide whether `mcpServerHost.ts` needs a TCP-port variant for this provider.
6. Live-verify `agy usage --json`'s actual field names once installed.

None of these are showstoppers, and none require asking Google for permission — the permission question Claude's process had to leave open is already answered in Antigravity's own published Terms.
