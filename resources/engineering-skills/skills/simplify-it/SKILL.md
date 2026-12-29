---
name: simplify-it
description: Simplify verbose documentation, comments, explanations, or explicitly selected code while preserving meaning, required detail, and behavior. Use when the user asks to shorten, clarify, or simplify existing material, including newly written docs.
---

# Simplify It

Make the requested material easier to understand and maintain. Preserve its meaning, necessary detail, and any code behavior. Follow applicable global and repository rules, including the preference for short comments.

## Establish the target

- Use the text, file, diff, or recent output the user identifies. If the target is ambiguous, ask which material to simplify. Do not treat "clean everything" as permission for repository-wide deletion or unrelated cleanup.
- Read the whole target and relevant surrounding context before editing it. For technical claims or code, inspect the sources, contracts, and tests needed to understand what must remain true.
- Reuse the requested audience, format, language, and project conventions. Do not invent a word limit, change a public contract, or reinterpret a requirement to make the result shorter.

## Simplify documentation and explanations

- Remove filler, repetition, unnecessary introductions, and details that do not help the reader complete the task. Merge overlapping sections when that improves clarity.
- Prefer familiar words, precise terms, short sentences, and a direct structure. Keep established domain names and define necessary jargon instead of renaming concepts arbitrarily.
- Retain required behavior, prerequisites, meaningful examples, commands, limitations, compatibility details, and important failure or safety information. Do not remove qualifications that change the meaning of a claim.
- Preserve source attribution and links that support material claims. Do not shorten standard license text or required legal notices.
- Update the relevant sections without unrelated rewrites. If a detail may be necessary but its purpose is unclear, flag the uncertainty rather than deleting it silently.
- For newly written documentation, remove repeated explanations across the changed material while preserving the project's existing documentation structure.

## Keep comments concise

- Remove or shorten comments that repeat the code, signature, or name. Keep useful rationale, invariants, constraints, and non-obvious behavior.
- Avoid large explanatory comment blocks and unnecessary docstrings. Keep required public API, safety, and concurrency documentation accurate and concise.
- Move a longer explanation to appropriate project documentation only when that explanation is needed and the requested scope permits it. Do not create a new document merely to relocate unhelpful prose.

## Simplify code only when it is a requested target

- Prefer a local, readable simplification using existing functions and idioms. Reduce unnecessary nesting, duplicate work, or speculative abstraction when the equivalence can be established.
- Preserve interfaces, observable results, error behavior, side-effect order, resource ownership, concurrency guarantees, and compatibility. Do not change defaults or remove validation to reduce line count.
- Do not add a dependency, abstraction, architecture change, or unrelated refactor as cleanup. Do not modify tests merely to make the simplified implementation pass.
- Treat a suspected behavior change or defect as a separate finding. Ask before a significant design decision or a simplification whose behavioral equivalence cannot be established.

## Verify and return

Review the result against the original for lost meaning or changed behavior. Check relevant paths, links, examples, and existing documentation tooling for documentation changes. For code changes, run the focused existing checks justified by the affected behavior and report what actually ran.

Return the simplified text when the user supplies prose or asks for a rewrite. Edit files when the request targets files. Summarize the meaningful simplification and material uncertainty briefly; avoid adding a long explanation of every edit.

Do not delete files, discard user changes, edit unrelated configuration, or commit, push, publish, or deploy unless that action is covered by the user's request or existing authorization.
