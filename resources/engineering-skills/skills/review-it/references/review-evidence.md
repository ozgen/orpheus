# Review Evidence

## Requirements and standards are distinct

Check both questions independently:

- Does the change deliver the behavior promised by the request, issue, or specification?
- Does it follow this repository's applicable engineering standards?

Correct formatting does not establish correct behavior. Correct behavior does not excuse a documented contract or engineering-standard violation. Classify each confirmed finding using the skill's defect, design, and style categories rather than duplicating it in separate reports.

For a change with multiple requirements, map the relevant requirements to implementation paths and tests. An entirely missing promised path can matter even when the changed code works. If no specification exists, state the intent source available and the resulting limits; do not invent requirements or require an issue tracker to continue.

## Scope and causal connection

Account for each changed area. Establish whether it delivers the requested behavior, verifies it, documents it, regenerates a required artifact, or enables a necessary prerequisite.

If the connection is unclear, record the missing rationale. Explain independent cleanup as a scope or design concern when it adds review or regression risk. Do not declare an otherwise correct change a functional defect merely because the rationale is missing.

Trace an issue to a minimal changed location and the surrounding call path. Show the triggering condition and consequence. A suggested correction should address the cause rather than introduce unrelated behavior to hide the symptom.

## Tests that provide evidence

- Check that assertions observe required behavior through an appropriate existing interface. Do not reject a repository's established test level solely because another level is fashionable.
- Check the source of the expected result. If the test simply recomputes it with the same logic as the implementation, both can repeat the same error. Prefer a specification, independently worked example, or known-good fixture.
- Check mocks against actual types, documentation, recorded behavior, or contract tests. A mock that permits a response or failure the dependency cannot produce can create false confidence.
- For a claimed regression test, identify the behavior that would make it fail before the fix and pass afterward. Do not assume a green test demonstrates the regression was covered.
- Check whether multiple callers, concurrency, retries, or partial effects are necessary to trigger the bug. A shallow single-call test may miss the actual failure pattern.
- Prefer a focused reproducible scenario when verification is needed. A review does not authorize implementation changes or a new test harness by itself.

## Provenance

Adapted from these pinned MIT-licensed sources:

- [Microsoft code-review](https://github.com/microsoft/vscode/blob/8234b3c8f7582ecdf78bc817d85df5e9ff373cab/.github/skills/code-review/SKILL.md), copyright (c) 2015 - present Microsoft Corporation. [License](../licenses/vscode-MIT.txt).
- [Matt Pocock code-review](https://github.com/mattpocock/skills/blob/688f28b1fffc493a91d0d92f4a41ec1a8a853194/skills/engineering/code-review/SKILL.md) and [tdd](https://github.com/mattpocock/skills/blob/688f28b1fffc493a91d0d92f4a41ec1a8a853194/skills/engineering/tdd/SKILL.md), copyright (c) 2026 Matt Pocock. [License](../licenses/mattpocock-skills-MIT.txt).

The adaptation removes VS Code-specific cancellation rules, mandatory delegation, tracker setup, and implementation instructions.
