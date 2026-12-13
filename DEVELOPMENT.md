# Orpheus — Development Status

This file is the handoff point for any agent or developer picking up this work without prior conversation context. Updated after every significant milestone.

## Current state (as of this entry)

Toolchain, provider-independent foundation, and the real Codex provider adapter (Option A) are built and green: `npm run typecheck && npm run lint && npm test` all pass (31 passing, 1 explicitly skipped). `npm run package` succeeds and was verified by extracting the resulting `.vsix`. F5 debugging is wired (`.vscode/launch.json`/`tasks.json`). See `tasks.md` checkboxes in `specs/001-orpheus-foundation/tasks.md` for granular status.

## Completed

- Discovery, specification, architecture, constitution, roadmap, PoC plan (`docs/`, `.specify/memory/constitution.md`, `specs/001-orpheus-foundation/{spec,plan,tasks}.md`).
- GitHub Spec Kit adopted (`specify init --here --integration claude --force --ignore-agent-tools`, pinned to v1.5.0).
- Toolchain: `package.json`, `tsconfig.json`, `eslint.config.js`, `.prettierrc.json`, `esbuild.js`, `.vscodeignore`, `.vscode/launch.json` + `.vscode/tasks.json` (F5 launches an Extension Development Host; `preLaunchTask` runs `npm run compile`).
- Provider-independent foundation: `src/storage`, `src/accounts`, `src/agents`, `src/sessions`, `src/providers/provider.contract.ts`, `src/extension.ts`.
- `Orchestration.handlePrompt`/`cancel`, unit-tested against an in-memory fake Codex adapter.
- **The real Codex provider adapter** (`src/providers/codex/{binaryResolver,jsonRpcClient,codexAdapter,codexAuth}.ts`) — Option A: `@openai/codex` (npm, pinned `0.177.4`) for platform-binary distribution, Orpheus's own NDJSON JSON-RPC client talking directly to `codex app-server`. See "Codex integration mechanism — resolved" below for the full story.
- `src/accounts/secretStore.types.ts` + `src/accounts/codexCredentialStore.ts` — Codex OAuth tokens live in VS Code `SecretStorage`, never in the plain-JSON `storage` module.
- Fake-process integration test tier: `tests/fixtures/codex/fakeAppServer.ts` + `tests/integration/providers-codex/{jsonRpcClient,codexAdapter}.test.ts`, exercising the real client/adapter code against realistic NDJSON traffic.
- Real-provider integration tier scaffolded and gated: `tests/integration/providers-codex/liveCodex.test.ts`, skipped unless `ORPHEUS_LIVE_CODEX=1`.
- Unit test of `activate()`/`deactivate()` (explicitly labeled as a unit test of those functions, not a VS Code Extension Host test) — `tests/unit/extension/activation.test.ts`; required changing `extension.ts`'s `vscode` import to type-only so it runs without the real `vscode` module.
- Packaging verified: `npm run package` → `.vsix` extracted and inspected directly — native `codex` binary present at the exact path `binaryResolver.ts` resolves, executable bit intact, installation-path-agnostic.
- Documentation corrections after the Claude-deferral/tech-stack-acceptance decisions, and again after the Codex-integration-mechanism research (stale cross-provider/Claude references and outdated option counts fixed across `architecture.md`, `security.md`, `technical-feasibility.md`, `provider-capabilities.md`, `roadmap.md`, `spec.md`, `plan.md`, `tasks.md`).
- `.gitignore` split so `.claude/skills/` (shared Spec Kit scaffolding, reviewed) stays committed while `.claude/settings.local.json` and similar stay private.
- Root `AGENTS.md`/`CLAUDE.md` pointing to the constitution and this file.
- `package.json`'s `repository` field set to the actual `origin` remote (`https://github.com/ozgen/orpheus.git`) — needed by `vsce package` to resolve README's relative links; confirmed with the user rather than invented.

## Explicitly NOT done yet

- **No live round trip against a real Codex account.** `thread/start`, `turn/start`, `turn/interrupt`, `thread/resume`, `thread/compact/start`, and the approval-response RPC are implemented per docs prose and exercised only against the fake fixture server — never claim these "experimentally verified" until the real-provider test tier actually runs. Deliberately not probed live during development (would invoke the agent / consume real usage on the user's account) — see "Codex integration mechanism" below for what _was_ live-probed (read-only).
- The SIWC OAuth/PKCE sign-in flow (`codexAuth.ts`) is implemented but **not yet exercised** — requires the user's own interactive browser session.
- No composition-root wiring: `extension.ts` does not yet construct/wire `storage → accounts → agents → sessions → providers/codex → orchestration`. That lands alongside `ui/` work.
- No chat UI (`ui/` module) — deferred per the user's priority ordering (webview work comes near the end). Blocks tasks.md T020/T026.
- No `permissions/` or `context/` modules — not founded yet; `context` founds the moment a concrete trigger (independent threads, delegation, etc.) is actually hit during implementation, not before.
- Claude and Copilot adapters — Phase 2, out of scope for this MVP (Claude: resolved FR-008, deferred entirely; Copilot: pending GitHub ToS text review).
- Multi-platform packaging: only `darwin-arm64` (this dev machine) has been verified. Other platforms would need their own `npm install`+`vsce package --target` runs — not attempted.

## Architectural decisions made during implementation

- Toolchain: TypeScript, esbuild (bundler), ESLint + Prettier, `@vscode/vsce` (packaging), Node's built-in `node:test`/`node:assert` via `--experimental-strip-types` (no test-framework dependency). Target **Node 22 LTS** for `engines.node` — nothing in this toolchain requires more than 22.6+.
- `providers/provider.contract.ts` is provider-agnostic and was built before any real adapter existed — the seam that let `orchestration` be implemented and tested independently of the transport decision.
- **Node's `--experimental-strip-types` does not support TypeScript constructor parameter properties** — type-_stripping_, not a real transform. All classes in `src/` use explicit field declarations + constructor-body assignment instead.
- Relative imports in `src/`/`tests/` carry explicit `.ts` extensions, required by Node's native TS support (`tsconfig.json`'s `allowImportingTsExtensions` + `moduleResolution: bundler`).
- `package.json` intentionally does NOT set `"type": "module"` — would break `esbuild.js`/`eslint.config.js`'s `require()` calls and risk the bundled CJS `dist/extension.js` being misinterpreted. The cosmetic `MODULE_TYPELESS_PACKAGE_JSON` test-run warning is expected and harmless.
- `extension.ts` imports `vscode` as `import type * as vscode` (type-only) — keeps the file unit-testable without the real `vscode` module; revisit once real API calls (not just type annotations) are needed.
- `npm audit` reports 8 moderate, dev-only transitive vulnerabilities (`@vscode/vsce`'s `cheerio` chain; `esbuild`'s dev-server CORS issue, which we never expose). Not force-fixed to avoid an unplanned breaking esbuild bump.
- `CodexAdapter`'s constructor takes an injectable `resolveProcessSpec` (defaults to the real binary; tests inject the fake fixture's `{command, args}`) — the seam that lets the real `jsonRpcClient`/`codexAdapter` code be integration-tested without a live binary.

## Codex integration mechanism — resolved (Option A)

Full comparison in `docs/technical-feasibility.md` §"Codex integration mechanism" (five options, A–E) and `docs/architecture.md`. Summary of what happened and why:

1. First evaluated reusing the user's already-installed, already-authenticated Codex VS Code extension directly — **not officially supported** (no exported API, no URI handler, no documented session-sharing mechanism).
2. Investigated a direct-Responses-API path (bypassing any Codex binary) — technically works for raw inference, but has no persistence, no quota API, and critically **no sandboxing/file-editing/shell-execution/approval system**, meaning Orpheus would have to build the entire agentic loop itself. Ruled out as a default.
3. Compared `@openai/codex-sdk` against raw app-server by reading the SDK's **actual shipped `.d.ts`** (not docs prose) — confirmed it is a materially thinner wrapper: no interactive approval callback, no account-level quota read, no compaction control, no model/reasoning discovery method, no first-class SIWC auth option.
4. **Selected Option A**: depend on `@openai/codex` (not `@openai/codex-sdk`) purely for its npm `optionalDependencies`-based platform-binary distribution, and have Orpheus's own code speak app-server's JSON-RPC protocol directly — full capability parity, no global CLI, no custom downloader.
5. Built it, and **live-probed the real installed binary read-only** (`initialize`, `account/read`, `account/rateLimits/read`, `model/list` — explicitly never `thread/start`+`turn/start`, which would invoke the agent) to get real response shapes instead of guessing from docs prose. This caught a real error: `account/rateLimits/read`'s actual shape (`rateLimits.primary.usedPercent`/`windowDurationMins`/`resetsAt`) does not match the earlier docs-prose-derived guess (`used`/`limit`/`remainingPercent`) — corrected in `provider.contract.ts` and `docs/provider-capabilities.md` §2a/2b.
6. **Important side-finding, flagged to the user and confirmed before proceeding**: this dev machine already has an ambient authenticated ChatGPT Plus session at `~/.codex` (likely shared with the installed VS Code extension's own config). Orpheus's `codexAuth.ts` deliberately does **not** rely on this — it implements its own SIWC OAuth/PKCE flow for explicit account isolation, per the user's explicit choice.

## Test results

- `npm run typecheck` — clean.
- `npm run lint` — clean.
- `npm test` — **31 passing, 1 skipped** (the gated live-provider test). Breakdown: `agents` (4), `sessions` (2), `orchestration`/fake (3), `extension` activation unit test (2), `providers-codex/binaryResolver` (6), `providers-codex/codexCredentialStore` (4), `providers-codex` fake-process integration — `jsonRpcClient` (4) + `codexAdapter` (6), `providers-codex/liveCodex` (1, skipped).
- `npm run compile` — succeeds.
- `npm run package` — succeeds; `.vsix` extracted and inspected: native binary present at the resolved path with its executable bit, `@openai/codex`'s own `package.json` (`"license": "Apache-2.0"`) preserved (that package ships no separate `LICENSE` file in its npm tarball — confirmed by extracting it — so there's nothing more to preserve than what's already included). **Package size ~139 MB** — flagged, not addressed.
- Real-provider tier: **0 of the documented-only RPCs verified live.** Only the four read-only handshake RPCs above were live-probed, with the user's explicit sign-off on scope (read-only, no `thread/start`+`turn/start`).

## External blockers

- Real-provider testing of `thread/start`/`turn/start`/`turn/interrupt`/`thread/resume`/`thread/compact/start`/approval-response requires the user's own interactive SIWC sign-in (or explicit approval to use the ambient `~/.codex` session, which was declined in favor of explicit isolation) — not scheduled yet.
- GitHub's Generative AI Services Terms / Marketplace Terms of Use text could not be retrieved during discovery research (404s) — gates Phase 2 Copilot work, not current work.
- Multi-platform `.vsix` packaging (5 of 6 platform binaries) untested — only `darwin-arm64` verified on this machine.

## Recommended next task

Either (a) begin composition-root wiring in `extension.ts` + start the `ui/` module (the next item in the user's priority ordering), or (b) with the user present, run the real-provider test tier end-to-end (interactive SIWC sign-in, then the first real `thread/start`+`turn/start`) to upgrade the documented-only RPCs to experimentally-verified. Either is reasonable; neither is started without the user's direction given both involve decisions (UI design; live account usage) that warrant it.
