---
name: tell-it
description: Turn an engineering problem, finding, or update into a natural message for a team or a specified audience. Use for concise Slack-ready explanations and audience-specific communication drafts.
---

# Tell It

Help the user explain a problem to other people. Follow applicable global rules and any supplied communication conventions. Return a message the user can paste into the requested channel.

## Understand the message

- Use the supplied notes and established conversation context. Identify the problem, its impact, what is known, and any agreed next step or request. Inspect relevant source material when needed to verify a claim; do not turn drafting into an unsolicited investigation.
- Use the audience, channel, and purpose named in the prompt. Otherwise, write a concise Slack message for the user's engineering team. Ask only when missing context would materially change the message; leave nonessential unknowns out.
- Adapt the detail to what the audience needs to understand or decide. Engineers may need the failing path or a code link; a product or leadership audience may need user impact and the decision required. Preserve domain terms and explain unfamiliar ones briefly when useful.

## Draft naturally

- Lead with the problem or relevant update and explain why it matters. Add the cause, current status, workaround, or next step only when supported and useful. Include a clear ask when the user has an actual request for the audience.
- Use plain language, short paragraphs, and a few bullets when they improve scanning. Default to one compact, paste-ready Slack message. Follow a requested format instead; provide multiple versions only when requested.
- Sound like a colleague: direct, calm, specific, and respectful. Avoid canned greetings, generic praise, corporate filler, forced enthusiasm, unnecessary headings, and lengthy technical background. Do not add slang or deliberate mistakes to sound human.
- Distinguish observed symptoms, confirmed causes, suspected causes, and proposed fixes. Keep material uncertainty visible even when shortening the message.
- Do not invent impact, urgency, reproduction results, owners, deadlines, commitments, or team agreement. Use first-person claims only when supported by the user's account or work actually performed, and make the attribution clear when it matters.
- Keep useful links and identifiers. Include only the technical detail and sensitive context the intended audience needs; do not copy credentials or raw private logs into a draft.

Return the draft without a writing-process explanation. If a material fact prevents an accurate draft, ask a focused question or clearly mark the missing fact rather than filling it in.

## Keep the scope clear

Draft in the conversation unless the user requests a file. Drafting does not authorize sending a Slack message, posting a comment, or notifying anyone. Perform external actions only when explicitly requested and the destination is resolved.

Use an explanation or teaching workflow when the user wants to understand a topic themselves; use a ticket workflow when they request an issue title, description, or acceptance criteria. This skill prepares communication for an audience.
