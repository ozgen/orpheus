---
name: ticket-it
description: Draft or revise simple Jira and GitHub issue titles and descriptions from supplied notes, with acceptance criteria only when useful or requested. Use for preparing concise tickets rather than a full implementation plan or architecture proposal.
---

# Ticket It

Turn the supplied request, notes, or discussion into a concise ticket. Follow applicable global rules and any supplied team or repository issue template.

## Draft the ticket

- Reuse facts and decisions already established. Inspect relevant code or documentation when needed to verify a claim. Ask only about a missing fact that would materially change the ticket; do not invent requirements or turn drafting into a long interview.
- Write a short, descriptive **Title** naming the requested change or reported defect. Avoid filler, an invented prefix, or an arbitrary character limit.
- Write a brief **Description** explaining what needs to change and the relevant reason or scope. For a bug, include the supplied symptom, expected behavior, and reproduction details when they help; do not force a large bug template.
- Include **Acceptance criteria** when requested, required by an existing template, or useful to make completion unambiguous. Use a short list of observable outcomes grounded in the established requirements. Omit the section when it adds no value; do not invent extra work to fill it.
- Preserve existing domain terms, useful links, and material limitations. Distinguish a reported symptom from a verified defect. Keep a proposed solution visibly proposed until it is agreed.

Use the existing issue template when one applies. Otherwise, return only the title, description, and any useful acceptance criteria. Avoid mandatory user-story phrasing, lengthy background sections, implementation plans, or repeated explanations.

Do not invent a priority, label, assignee, estimate, issue type, project, or milestone. Missing publishing metadata does not block a draft; ask for required missing fields only when an actual tracker action needs them.

## Publishing

Return the draft in the conversation unless the user requests a file or explicitly asks to create or update an issue. For a requested tracker action, use an available authenticated integration or tool, resolve the destination and required fields, and apply the requested content. If access or a required field is missing, explain what is needed rather than claiming the issue was created.

Drafting does not authorize implementation changes, posting comments, or changes to issue status or assignment. Preserve the scope of any explicitly requested tracker action.
