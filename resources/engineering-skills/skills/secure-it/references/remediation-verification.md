# Remediation and verification

## Fix

- Retrieve the previous review/audit and selected findings. If none are available, ask for the report or run an explicitly requested review first. If the user asks to fix all findings, limit work to confirmed, in-scope findings; do not silently implement optional hardening.
- Recheck revision, actual behavior, current controls and policy. Mark stale findings or already-fixed issues rather than changing them again. If a security policy is undefined or fixing requires architectural changes, ask before choosing; continue independent fixes.
- Inspect working-tree changes; preserve unrelated user work. Fix at the appropriate boundary using existing mechanisms. Address the common cause only within authorized scope, not unrelated refactors.
- Add focused regression tests for allowed and denied behavior, boundary cases and absence of adverse side effects. Where feasible establish that the negative test detects the original failure. Use isolated synthetic data, avoid secrets and destructive tests. Run relevant existing tests and targeted checks; do not weaken controls or assertions to make tests pass.
- Report each ID, what changed, actual test commands/results, unverified paths, residual issues, and any needed rollout/compatibility decisions. Do not commit, push, deploy or publish unless separately requested.

## Verify

- Re-establish target revision and original finding; inspect the actual diff and all relevant entry points, not just the changed function. Verify the root cause no longer applies under the original conditions; check adjacent variants, alternate paths, failure behavior and unintended regressions.
- Evaluate tests for meaningful observable assertions. For security-sensitive mutations assert rejected operations leave protected state unchanged; confirm authorized behavior still works. Run safe isolated checks where possible.
- Report status per finding: resolved (with evidence), partial, unresolved, already absent, or unverified. Distinguish runtime verification from source-only assessment. No findings or passing tests do not establish total security.
