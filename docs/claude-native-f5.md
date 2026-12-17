# Claude native CLI preparation

Status: local account management and native authentication are enabled in F5 and confirmed working live — account creation, executable detection, native sign-in and agent configuration all succeed. Subscription inference remains blocked pending authorization and billing verification; that separation is intentional, not a defect. Development mode does not waive provider terms.

## F5 account management available now

1. Press F5. Open Orpheus Management → Accounts → Add account → Claude (native CLI; development). The record and its independent directory are saved without sign-in or inference.
2. Verify Runtime shows the detected executable and `2.1.351 (Claude Code)`. Detection includes `~/.local/bin/claude`. If needed, set `orpheus.claudeExecutablePath` in VS Code User settings and select Check authentication. Missing/invalid runtime leaves the record editable and reports its specific error.
3. Select Authenticate, confirm opening the official runtime, and complete its native `auth login` flow. Select Check native sign-in in the notification afterward. Authentication status does not enable inference or delegation. No credentials enter an Orpheus form.
4. Configure a Claude agent in Agents. It must remain marked Execution blocked; chat execution stays unavailable. Rename the account and verify the binding/directory do not change.
5. Reload F5. Select Check authentication to revalidate native state; cached authentication is not trusted across reload. Reauthenticate uses the same account directory and invalidates prior delegation authority/provider session references.
6. Remove the account and verify its agents report Account removed. The confirmation states that runtime-owned authentication files remain and removal does not sign out the native runtime.

These live F5 steps are prepared, not executed here. Automated regressions use production account-management code with a fixture executable and simulated terminal.

**Active scope:** Finish this existing native CLI integration where officially permitted. The [Platform OAuth assessment](claude-platform-oauth-feasibility.md) is accepted and preserved, but all OAuth implementation is deferred, including identity-only sign-in. Keep the two potential methods independent. No mandatory backend, linked-billing infrastructure, new mocked adapter, non-functional sign-in option or automatic paid API fallback.

The original user-installed executable supplies authentication, billing, sessions and tools. Orpheus does not bundle it, read credentials, implement OAuth or require an API key. Existing Pro/Max subscriptions are the target. All native authentication choices remain available; their native billing rules still apply. Inherited authentication environment variables can override directory-backed sign-in. Separate `CLAUDE_CONFIG_DIR` directories isolate directory-backed state, not OS permissions, ambient credentials or every native authentication source.

## Runtime and permission design

- Resolve a user-level custom executable first, otherwise search the extension host PATH and standard native installation locations, including `~/.local/bin/claude`. Validate the target but retain its installation symlink so updates remain usable. Do not execute shell initialization scripts or request broader filesystem access.
- The runtime-check command reports extension-host resolution diagnostics and runs only `--version`. Require a recognizable Claude Code version at least 2.1.268 before native account connection, because authentication status must identify its configuration directory. An invalid configured path fails without an automatic fallback.
- Native authentication uses the original executable's `auth login` in a confirmed VS Code terminal. Read only native authentication-method/directory metadata afterward through `auth status`. Store executable/configuration references, not credentials. Account creation, rename, configuration and removal do not require inference authorization.
- Reuse the adapter's piped subprocess, UUID session identity, `--resume`, NDJSON stream and targeted SIGINT cancellation. Never resume the latest session implicitly or replay failed work automatically. Persist native IDs through the existing SessionStore. Native process-tree and cross-platform behavior still need acceptance testing.
- The user approved preparation of an explicit native mode. It provides **no filesystem or network confinement**. Require a native confirmation before every submitted or resumed turn; cancellation or denial must prevent launch. Native `default` tool policy remains active; actions requiring interactive approval fail in print mode rather than receiving invented approvals. Model/effort can be supplied explicitly; catalog discovery, quota, steering, manual compaction, standalone attach and approval resolution remain unsupported.
- Represent that mode conservatively as unrestricted filesystem/network access in Orpheus's existing policy and writer-reservation logic. Refuse workspace-free execution and any explicit restrictive policy. An unrestricted delegated receiver may run only after the existing delegation authorization, ceiling checks and native confirmation. Restricted inherited ceilings remain refused. No new MCP tools or permission bypass are introduced.

## Authorization boundary

| Boundary                | Required evidence or authority                                                                                                              | Does not establish                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Authentication          | The user completes the original runtime's native sign-in; runtime status confirms the selected account directory and method.                | Permission for Orpheus inference, a subscription billing guarantee or delegation authority. |
| Inference authorization | Permitted Orpheus integration scope under applicable terms; selected native entitlement/payer; Workspace Trust and confirmed native mode.   | Approval to share task content or relax a receiving agent's permissions.                    |
| Delegation permissions  | Existing Orpheus consent or matching directed grant, host-bound account/session identity, current receiver ceiling and native confirmation. | Provider authorization, billing entitlement or permission broadening.                       |

[Anthropic's hosting provision](https://code.claude.com/docs/en/legal-and-compliance) permits running the unmodified runtime in products subject to acceptance of Commercial Terms and its stated conditions: preserve native authentication choices, users authenticate and pay under their own agreements, and no usage resale/intermediation. This is a published conditional permission, not an Orpheus-specific approval.

The [SDK overview](https://code.claude.com/docs/en/agent-sdk/overview) retains the third-party claude.ai login/rate-limit restriction and describes CLI subprocess use. The [CLI reference](https://code.claude.com/docs/en/cli-reference) also describes print mode as SDK usage. Choosing CLI-only therefore does not independently resolve classification of Orpheus's unified UI/MCP inference. A source-controlled inference authorization reference remains unset; no setting, environment variable, configured executable or native-mode confirmation bypasses it. Native authentication uses the original runtime's own flow independently; account configuration does not grant inference or delegation authority.

Send-ready clarification request for the owner, through [Anthropic's contact channel](https://claude.com/contact-sales) or an existing Anthropic representative: [docs/claude-anthropic-clarification-request.md](claude-anthropic-clarification-request.md). Not sent yet. Record the written response and applicable agreement acceptance before changing the gate. No approval is inferred from silence or third-party implementations.

**Native completion criteria — exactly two items gate `authorizationReference` in `claudeAccess.ts`, both required:**

1. **Anthropic's written scope clarification.** A reply to the request above confirming Orpheus's unmodified-CLI, unified-chat/MCP use falls within the published runtime-hosting provision (or granting the separate approval it requires), plus acceptance of any agreement that reply names.
2. **Native within-directory credential-expiration fallback, verified live.** Precedence from an _ambient host-environment_ credential is already closed: `claudeRuntime.ts`'s `AMBIENT_CREDENTIAL_ENV_VARS` list is stripped from every spawn and from the native `auth login` terminal, so an inherited `ANTHROPIC_API_KEY`/Bedrock-Vertex-Foundry switch/etc. can no longer override the connected account's subscription login. What remains open is narrower: whether the CLI's own behavior _inside one `CLAUDE_CONFIG_DIR`_ — when that directory's subscription login expires — silently falls back to a different saved credential in the same directory (e.g. a previously-used Console API key) rather than failing closed. This can only be verified against the real runtime's actual expiration behavior, not simulated, and must not be worked around by extracting credentials, disabling a native authentication method, inventing a subscription lock, or adding an automatic paid-API fallback as a substitute.

Native lifecycle/MCP acceptance below remains necessary after these two gates; do not substitute another mocked implementation. [Native authentication precedence and expiry](https://code.claude.com/docs/en/authentication#authentication-precedence).

## F5 acceptance after clearance

The runtime-check command is available now without authentication or inference: press F5, then run **Orpheus: Check Claude Runtime** from the Command Palette. Inspect **Output → Orpheus** for the actual extension host PATH and candidate results. To override detection, set `orpheus.claudeExecutablePath` in VS Code **User** settings to an absolute path or a path such as `~/.local/bin/claude`; workspace settings are ignored. No terminal PATH changes or reinstall are required. The local version-only check found the installed 2.1.351 runtime; the F5 host itself has not been exercised here.

For subscription testing, first resolve the authorization gate and review the native mode. All live acceptance items below are **not run**:

1. Add a Claude account; verify executable version and an independent account directory.
2. Confirm opening the official runtime, select native Pro/Max authentication, and verify native status for that directory.
3. Create a Claude agent; verify the UI describes native mode without sandbox or unsupported capability claims.
4. Confirm a turn in a trusted scratch workspace; verify one streamed response and an exact persisted native session ID. Denying confirmation must launch nothing.
5. Cancel a streamed turn; await confirmed child closure, preserve partial history, and resume that exact session after another confirmation.
6. Reload F5 and resume the persisted session. Verify other agents/accounts retain distinct IDs and account directories.
7. Discover MCP teammates and exercise cross-provider delegation with the existing explicit authorization. Verify denied/revoked grants, forged identities and restricted ceilings refuse execution; native confirmation cannot grant delegation authority.

Windows `.cmd` wrappers are unsupported; select the separately installed native executable. No installation, reinstall or macOS Full Disk Access is required by this integration.
