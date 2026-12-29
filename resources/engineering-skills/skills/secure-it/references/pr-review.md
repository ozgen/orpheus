# Differential application security review

1. Establish PR identity, intent, linked requirements, review discussion, base and head SHAs. For local work, agree on the comparison; include relevant staged, unstaged and untracked changes when reviewing a working tree. Inspect the complete diff, renames, deleted code, manifests and relevant tests. Account for truncation.
2. Prioritize security-sensitive changes: access control, trust boundaries, parsing, secrets, cryptography, resource limits, state mutations, error/cleanup paths, dependencies and security configuration. Read surrounding code, callers, consumers and applicable contracts. Compare pre-change and post-change behavior; use history when useful to understand removed protections and regressions.
3. For each candidate, establish untrusted entry point, relevant data/control flow, existing protections, conditions and concrete impact. Test whether a control elsewhere refutes the finding. Assess affected callers and cross-layer consequences, not merely changed lines.
4. Use safe, existing checks or bounded local regression tests in an isolated environment if feasible. Review test assertions against the actual security property. Label code-based evidence separately from runtime reproduction; report skipped checks. Do not execute untrusted PR hooks or scripts.
5. Report introduced or materially worsened vulnerabilities as PR findings. Separate serious pre-existing issues in nearby code without attributing them to the author; avoid scope creep.

## Suggested comments

Use stable finding IDs (SEC-01, SEC-02...), security severity, confidence, CWE if appropriate, and smallest verified file:line/range, with diff side and pinned link if available. Explain the affected condition, impact and evidence in the report. Place a short, natural, paste-ready comment beside it, with a specific correction or genuine question. For concerns without an appropriate diff anchor, use General review comment. Do not duplicate the whole finding in the comment or prescribe a policy the project has not defined. If no actionable findings are supported, say so.

Example (illustrative, not a finding): “This delete path checks that the user is signed in, but does not check the documented delete permission. Can we enforce that at the same boundary as the other device mutations and add a denied-request test?”

Return comments in chat by default. If explicitly asked to post, verify the current head SHA and correct inline anchors first, refresh stale findings, and omit sensitive details. Do not approve or merge.
