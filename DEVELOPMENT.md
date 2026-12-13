# Orpheus — Development Status

This file is the handoff point for any agent or developer picking up this work without prior conversation context. Updated after every significant milestone.

## Current state (as of this entry)

Toolchain and provider-independent foundation (Parts B–C of the implementation plan) are built and green: `npm run typecheck && npm run lint && npm test` all pass. See `tasks.md` checkboxes in `specs/001-orpheus-foundation/tasks.md` for granular status (T001–T003, T010–T013, T014a, T015, T021–T024 done; T014b/T020/T025/T026 explicitly blocked/deferred).

## Completed

- Discovery, specification, architecture, constitution, roadmap, PoC plan (`docs/`, `.specify/memory/constitution.md`, `specs/001-orpheus-foundation/{spec,plan,tasks}.md`).
- GitHub Spec Kit adopted (`specify init --here --integration claude --force --ignore-agent-tools`, pinned to v1.5.0).
- Documentation corrections after the Claude-deferral and tech-stack-acceptance decisions (stale cross-provider/Claude references fixed across `architecture.md`, `security.md`, `technical-feasibility.md`, `roadmap.md`, `plan.md`, `tasks.md`).
- `.gitignore` split so `.claude/skills/` (shared Spec Kit scaffolding, reviewed) stays committed while `.claude/settings.local.json` and similar stay private.
- Root `AGENTS.md`/`CLAUDE.md` pointing to the constitution and this file.

## Completed (this increment)

- Toolchain: `package.json`, `tsconfig.json`, `eslint.config.js`, `.prettierrc.json`, `esbuild.js`, `.vscodeignore` — tasks.md T001–T003. `npm run compile` produces `dist/extension.js` (sourcemapped, `vscode` external).
- Provider-independent foundation — `src/storage`, `src/accounts`, `src/agents`, `src/sessions`, `src/providers/provider.contract.ts`, `src/extension.ts` — tasks.md T010–T013, T014a, T015.
- `Orchestration.handlePrompt`/`cancel` built and unit-tested against an in-memory fake Codex adapter (`tests/unit/orchestration/fakes/fakeCodexAdapter.ts`) — tasks.md T021–T024 (fake-only scope, by design).
- 9/9 unit tests passing; typecheck and lint clean.

## Pending (next increment, once T014b is unblocked)

## Explicitly NOT done (do not mark these complete based on anything in this increment)

- **No real Codex provider adapter exists.** T014b is blocked — see "Known blocker" below. No code spawns or depends on any Codex binary, SDK, or the Responses API.
- No chat UI (`ui/` module) — T020, deferred per the user's priority ordering (webview work comes near the end).
- No `permissions/` or `context/` modules — not founded yet; `context` founds the moment a concrete trigger (independent threads, delegation, etc.) is actually hit during implementation, not before.
- No mock-provider-integration or real-provider-integration tests (tasks.md T025/T026) — there is no real adapter yet to integration-test. Only the unit tier (orchestration against the fake) exists.
- Claude and Copilot adapters — Phase 2, out of scope for this MVP (Claude: resolved FR-008, deferred entirely; Copilot: pending GitHub ToS text review).

## Architectural decisions made during implementation

- Toolchain: TypeScript, esbuild (bundler), ESLint + Prettier, `@vscode/vsce` (packaging), Node's built-in `node:test`/`node:assert` via `--experimental-strip-types` (no test-framework dependency). Target **Node 22 LTS** for `engines.node` and any future CI — the sandbox's installed Node may be newer, but nothing in this toolchain requires more than 22.6+.
- `providers/provider.contract.ts` is built and usable before any real adapter exists — this is the seam that let `orchestration` be implemented and tested without a resolved transport decision.
- **Node's `--experimental-strip-types` does not support TypeScript constructor parameter properties** (`constructor(private readonly x: T)`) — it's type-*stripping*, not a real transform, and that shorthand needs code synthesis, not erasure. All classes in `src/` use explicit field declarations + constructor-body assignment instead. Worth remembering if this ever migrates to a different runner — the parameter-property shorthand would then become safe to use again, but there's no pressing reason to switch back.
- Relative imports in `src/`/`tests/` carry explicit `.ts` extensions (e.g. `from '../storage/storage.ts'`) — required by Node's native TS support, enabled via `tsconfig.json`'s `allowImportingTsExtensions` + `moduleResolution: bundler`.
- `package.json` intentionally does NOT set `"type": "module"` — doing so breaks `esbuild.js`/`eslint.config.js`'s `require()` calls (CJS) and risks the bundled `dist/extension.js` (CJS output, loaded by the VS Code extension host via `require`) being misinterpreted. The cosmetic `MODULE_TYPELESS_PACKAGE_JSON` warning Node prints when running tests is expected and harmless — not worth the tradeoff to silence.
- `npm audit` reports 8 moderate, dev-only transitive vulnerabilities (via `@vscode/vsce`'s `cheerio`→`css-what`/`minimatch` chain, and `esbuild`'s dev-server CORS issue, which we never expose — no `serve()` call anywhere). Not fixed via `--force` to avoid an unplanned breaking esbuild bump; revisit if `@vscode/vsce` ships a fix upstream.

## Known blocker: real Codex integration mechanism (user-gated, not an engineering choice)

Three documented options, full comparison in `docs/technical-feasibility.md` §"Codex integration mechanism":

1. `@openai/codex-sdk` (npm project dependency) — reuses Codex's full agentic loop; still wraps a CLI binary; own OAuth/SIWC sign-in required.
2. Separately-installed `codex` CLI, user-run, wired as optional/configurable.
3. Direct Responses API via SIWC — no binary dependency, but Orpheus would own the entire agentic loop (ruled out as a default — not being built regardless of which option wins).

**Explicitly ruled out**: a custom agentic loop (tool execution, sandboxing, shell execution) against the raw Responses API, and any home-grown sandboxing/shell-execution framework, regardless of which option is eventually chosen. Direct reuse of the user's already-installed, already-authenticated Codex VS Code extension was investigated and found **not officially supported** (no exported API, no documented URI handler, no documented way to reuse its session) — this is a documented limitation, not something still being searched for.

**Resolution path**: present options 1–3 with auth/distribution/security/feature-parity tradeoffs once the provider-independent foundation is complete, for the user to decide. Do not implement any of them unilaterally.

## Test results

- `npm run typecheck` — clean, no errors.
- `npm run lint` — clean, no errors (after adding an `argsIgnorePattern: '^_'`/`varsIgnorePattern: '^_'` exception to `@typescript-eslint/no-unused-vars` for intentionally-unused loop/parameter bindings).
- `npm test` — **9/9 passing**: `agents.test.ts` (4), `sessions.test.ts` (2), `handlePrompt.test.ts` (3). All unit-tier only, against `fakeCodexAdapter.ts` — zero tests touch a real process or real credentials.
- `npm run compile` — succeeds, produces `dist/extension.js` + sourcemap.
- Mock-provider-integration and real-provider-integration tiers: **0 exist**, by design — there is no real adapter yet to exercise at either tier (see Known blocker).

## External blockers

- No `codex` CLI is installed in this development environment, and completing OpenAI's OAuth/SIWC sign-in requires the user's own interactive browser session — neither is relevant yet since no real adapter is being built this increment, but will matter once option 1 or 2 above is chosen.
- GitHub's Generative AI Services Terms / Marketplace Terms of Use text could not be retrieved during discovery research (404s) — gates Phase 2 Copilot work, not this increment.

## Recommended next task

Finish toolchain setup (Part B) and the provider-independent foundation (Part C) per the approved implementation plan, run `npm run typecheck && npm run lint && npm test`, then present the three Codex-integration options to the user as a decision request before writing any real adapter code.
