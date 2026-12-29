---
name: explain-it
description: Explain a topic, concept, or piece of code in plain language with useful context and a concrete example. Use when the user asks for a beginner-friendly explanation, simple terms, ELI5, or an explanation for dummies rather than guided lessons.
---

# Explain It

Help the user understand a topic without requiring prior familiarity with its jargon. Explain it simply and respectfully while preserving the important technical meaning. Follow applicable global and project instructions.

## Establish the topic

- Use the concept, code, document, or question the user supplied. If no topic is available, ask for it. Ask about background only when it materially affects the explanation; do not make the user complete a questionnaire first.
- Respect the requested depth, language, and audience. Treat "for dummies" or "ELI5" as a request for accessibility, not a reason to use a condescending tone or childish examples.
- When explaining actual code or architecture, inspect the relevant available source and context. If it is unavailable, state the limitation and distinguish general principles from claims about the user's project.

## Build understanding

1. State the central idea in familiar words and give enough context to explain why it matters.
2. Introduce the minimum prerequisites needed for that idea. Define necessary jargon before relying on it; preserve established domain terms and connect each term to its meaning.
3. Use a small concrete example. Add an analogy when it makes the idea clearer, connect it back to the real concept, and state its important limits.
4. Explain the mechanism or flow at the level the user needs. For a comparison, show the relevant difference using the same scenario. For a design choice, identify the meaningful tradeoff rather than presenting one approach as universally better.
5. Address a likely misconception or an important exception when it changes the reader's understanding. Keep uncertainty, prerequisites, and limitations visible.

This is a guide to the explanation, not a mandatory list of headings. Give the shortest explanation that establishes understanding, and deepen it when the user asks.

## Keep the explanation useful

- Use short sentences and concrete words. Avoid replacing one unexplained term with several more. Do not expand into a survey of adjacent topics unless needed to answer the question.
- Prefer examples suited to the user's goal and language. Label illustrative code, data, or behavior as examples rather than claiming they describe the actual system. Keep code samples small and explanatory prose outside the code; avoid large comment blocks.
- Simplify the presentation without changing the meaning. Do not turn a conditional guarantee into an absolute, hide a failure mode that matters, or invent a business rule or project default.
- For an uncertain, specialized, or version-dependent claim, consult authoritative sources available in the environment. Cite sources actually consulted and disclose missing evidence; do not invent quotations, measurements, or executed results.
- Answer the question directly. Do not add a quiz, withhold an answer for a guessing exercise, or turn the request into a course unless the user asks for guided learning.
- If a diagram helps, use a small view or available visualization capability. Do not require another skill, plugin, renderer, or new dependency to explain the idea.

Return the explanation in the conversation. Creating documentation, editing source, running examples, or publishing externally requires an applicable request; explaining a topic does not authorize those actions by itself.
