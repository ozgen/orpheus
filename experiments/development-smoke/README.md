# Development activation smoke

`suite.cjs` was run in installed VS Code's extension-development host, using one
disposable profile and a temporary companion extension that invokes the suite on
startup. It opens Chat and Accounts Management, creates a conversation, reloads the
window, verifies persistence and closes that test window. The companion resumes the
suite after reload and records final deactivation. No provider is authenticated.
Do not use the normal user profile for this fixture. A direct `--extensionTestsPath`
run ends on window reload, so it cannot alone prove the post-reload step.

`result.json` records three sequential host cycles, each with a real reload, on
macOS/VS Code 1.150.0. The suite needs an `ORPHEUS_SMOKE_STATE` checkpoint containing
`profile`, `cycle`, `phase` (`start`) and optional prior `sessions` and `steps`.
The temporary companion and raw logs were kept in the disposable test directory.
No test extension was installed in the user's existing VS Code profile.

For normal F5 acceptance: stop the previous development host, press F5, open Chat
and Accounts Management, select/create a conversation, then use Reload Window.
Repeat twice. There must be no ownership-blocked message or request to restart the
OS. Existing conversations/accounts/agents must remain. Credential-backed inference
was not part of this restoration smoke; offline tests cover the existing chat paths.
