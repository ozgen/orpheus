---
name: document-it
description: Create or update engineering documentation from verified code and project conventions. Use for README files, API and configuration docs, architecture notes, runbooks, or concise comments and docstrings when documentation work is requested.
---

# Document It

Write useful, concise engineering documentation grounded in the actual implementation and the user's request. Follow applicable global and repository rules. Keep changes focused on the affected documentation.

## Establish the task and evidence

1. Identify the requested topic, audience, and deliverable from the conversation and existing docs. Ask only when a missing choice would materially change the result. If no topic or target is available, ask for it rather than inventing a documentation project.
2. Read relevant project instructions, existing documentation, source, public interfaces, configuration, tests, and build or documentation tooling. Inspect the paths needed to establish the behavior being documented.
3. Distinguish current behavior, accepted requirements, and proposed designs. If documentation and code disagree, establish which behavior is intended when that affects the task. Do not silently present a suspected defect as the intended contract.
4. Reuse the project's documentation location, terminology, structure, and generation process. Do not introduce a documentation platform, dependency, or directory hierarchy merely to write a document.

When source or access is unavailable, state the limitation and use supplied evidence. Mark unresolved facts clearly; do not invent commands, defaults, guarantees, error responses, operational targets, or architecture decisions.

## Write the requested documentation

Lead with what the reader needs to understand or do. Use short sentences, precise terms, and the project's existing format. Include sections only when they help the reader complete the task. Update affected sections without unrelated rewrites.

Apply the relevant guidance:

- **README and setup:** Establish the purpose, actual prerequisites, working setup commands, and a minimal usage example. Verify versions and configuration names from the project. Separate optional steps from required ones.
- **API and configuration:** Document established inputs, outputs, defaults, validation, failure behavior, and compatibility where relevant. Check the implementation, schemas, tests, and consumers. Use existing documentation generators when appropriate; do not hand-edit generated output without checking its source.
- **Architecture:** Explain the relevant responsibilities, dependencies, data ownership, and flow using the project's domain terms. Separate observed structure from proposals and confirmed decision rationale. Use a small diagram when it clarifies a relationship; avoid speculative architecture changes.
- **Decision records:** Follow the existing format. Preserve historical decisions and distinguish a proposal from an accepted decision. Do not invent the rationale for a past choice.
- **Runbooks:** Establish the relevant environment, prerequisites, diagnostic signals, actions, expected results, and recovery steps from verified procedures. Label unverified steps. Do not execute live operational actions just to validate the text.
- **Comments and docstrings:** Follow the concise-comment rules below and the repository's required API, contract, or safety documentation conventions.

Use the smallest example that explains the behavior. Distinguish illustrative output from output actually observed. Check version-sensitive external claims against authoritative documentation. Avoid machine-specific paths and credentials in reusable examples.

## Keep code comments short

- Do not add large explanatory comment blocks to source files or a docstring for every symbol.
- Explain why a choice exists, an important invariant, a constraint, or a non-obvious behavior. Omit comments that restate the code, signature, or name.
- Keep required API contracts, safety assumptions, concurrency constraints, and meaningful error behavior concise and accurate. Do not remove necessary documentation merely to shorten it.
- Put longer explanations in the appropriate project documentation when the task calls for them. Link to it from code only when that reference helps maintainers.
- Do not fix comment verbosity by renaming symbols, changing interfaces, or refactoring implementation outside the requested scope.

## Verify and report

- Check that documented names, paths, flags, defaults, examples, and links match the evidence and conventions used by the project.
- Run relevant existing documentation checks or builds when available and appropriate, after inspecting their commands. Do not add a tooling dependency or execute deployment or destructive commands merely to claim verification.
- Validate runnable examples with focused local checks when useful and permitted. Use an isolated location if they generate files. Clearly state when an example was not executed.
- Confirm that comments or docstrings do not change code behavior. Report implementation defects discovered during documentation work separately; do not fix them without an applicable request.
- Return a concise account of the files changed or the draft produced, checks actually run, and material unresolved facts. Do not claim documentation accuracy or test results beyond the evidence available.

Documentation work does not by itself authorize commits, pushes, external publication, or deployment. Perform those actions only when included in the user's request or existing authorization.
