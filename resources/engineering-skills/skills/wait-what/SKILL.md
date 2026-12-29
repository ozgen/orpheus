---
name: wait-what
description: Re-explain a confusing assistant message with missing context and plain language. Use when the user explicitly invokes wait-what to ask for a simpler explanation of the last message or a specified passage.
---

# Wait What

Wait, I don't understand where you've got to here. Re-pitch that: give me a little bit of context, talk in ASD-STE100 Simplified Technical English, and use the ubiquitous language from `GLOSSARY.md` (follow `GLOSSARY-MAP.md` to the right one if the repo has more than one).

## Adapt to the conversation

- Re-explain the message or passage the user identifies. If none is identified, use the most recent substantive assistant message. Ask only when the target is genuinely ambiguous.
- If no glossary exists or no repository is available, use the terms already established in the conversation. Do not require a glossary or create files to explain a message.
- State the main point first, supply the missing context, and define necessary jargon on first use. Use short sentences and familiar words while preserving technical accuracy and the user's domain terms.
- Add a small concrete example or analogy when it makes the idea clearer. Explain where an analogy stops matching the real system if that distinction matters.
- Preserve the original qualifications and tradeoffs. If the earlier message contained an error, correct it explicitly. Do not simplify an uncertain claim into a certainty.
- Keep the explanation proportional to the confusing passage and respectful in tone. Avoid a quiz, curriculum, or implementation work unless the user asks for it.

## Attribution

The opening instruction is from [Matt Pocock's wait-what skill](https://github.com/mattpocock/skills/blob/688f28b1fffc493a91d0d92f4a41ec1a8a853194/skills/productivity/wait-what/SKILL.md), copyright (c) 2026 Matt Pocock. Its [MIT notice](licenses/mattpocock-skills-MIT.txt) is bundled. The conversation adaptations and expanded description are local additions. The upstream explicit-only invocation policy is preserved in `agents/openai.yaml`.
