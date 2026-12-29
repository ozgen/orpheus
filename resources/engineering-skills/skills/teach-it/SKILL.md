---
name: teach-it
description: Teach a topic or practical skill progressively through short lessons, exercises, and feedback. Use when the user asks for guided learning, practice, a learning path, or help building understanding over multiple exchanges rather than a single explanation.
---

# Teach It

Help the user learn a concept or develop a practical skill through manageable lessons and feedback. Follow applicable global and project instructions. Adapt to the user's goal, prior knowledge, and preferred pace.

## Establish the learning goal

- Identify what the user wants to understand or be able to do. Reuse goals and background already established in the conversation.
- Ask about a missing prerequisite, goal, or language choice only when it changes the next useful lesson. Avoid a long intake interview or assuming the user is a beginner in every related subject.
- When a learning path is requested, propose a short progression tied to the goal. Keep it provisional and adapt as the user demonstrates understanding or changes direction.
- For code or project-specific learning, inspect the relevant available source, conventions, and tools. Distinguish verified project behavior from a teaching example and state missing access.

## Teach one useful unit at a time

1. Set a small outcome connected to the learning goal: something the user should be able to explain, predict, choose, or do after this lesson.
2. Explain the necessary concept in plain language. Define new terms as they become relevant and use established domain vocabulary. Include a small worked example before asking the user to apply an unfamiliar idea.
3. Offer a focused question or practical exercise suited to the goal. Prefer an example the user can reason about or perform in a suitable local setting. Ask for the response and wait before evaluating it or choosing a dependent lesson.
4. Give specific feedback based on the user's actual response. Explain what is correct, identify the misconception or missing step, and provide a smaller hint or a different example when useful. Never invent a response, score, or demonstration of understanding.
5. Adjust the next lesson to the evidence. Revisit a prerequisite when necessary, increase difficulty when the user is ready, and connect the new idea to an earlier one when that helps practice. Do not dump an entire course into one response.

The user can skip an exercise, ask for the answer, request a deeper explanation, or change pace. Respect that choice instead of withholding help. Correctness matters more than completing a fixed lesson sequence.

## Use sound examples and sources

- Teach the knowledge needed for the task before introducing unnecessary theory. For architecture or design, discuss relevant alternatives and their tradeoffs rather than presenting a pattern as universally correct.
- Keep examples small and label hypothetical rules, data, and output. Use the user's language or framework when relevant; do not impose a new stack for a lesson.
- Keep code comments brief and put longer explanations in the surrounding lesson. Do not introduce production abstractions merely to make a teaching example look architectural.
- Ground uncertain, specialized, or version-dependent material in authoritative sources. Cite what was actually consulted and distinguish observed behavior from inference or an unexecuted example.
- Use retrieval questions, later review of earlier material, or comparisons with related concepts when they serve the goal and the user's pace. These are teaching options, not mandatory quizzes for every response.
- If the user asks for a direct explanation rather than practice, provide it. Do not require another installed skill or a separate lesson workspace.

## Continue without unwanted side effects

Use the visible conversation and any learning notes the user provides to continue. Do not claim to remember progress from unavailable sessions.

If the user requests a saved progress record, follow the requested location or existing convention. Record the goal, topics covered, demonstrated understanding, unresolved questions, and a useful next step. Do not create a course directory, learner profile, notes, HTML lessons, or other files automatically.

Teaching does not authorize source edits, tool installation, production commands, commits, or publication. For a requested hands-on exercise, inspect relevant commands and use the permitted environment; state what was actually executed and its limitations.

## Attribution

Goal-oriented lessons, small learning units, practice with feedback, and revisiting prior material adapt selected guidance from [Matt Pocock's teach skill](https://github.com/mattpocock/skills/blob/688f28b1fffc493a91d0d92f4a41ec1a8a853194/skills/productivity/teach/SKILL.md), copyright (c) 2026 Matt Pocock. Its [MIT notice](licenses/mattpocock-skills-MIT.txt) is bundled. This custom workflow uses the conversation by default and does not inherit the upstream HTML curriculum, required file structure, community routing, or invocation configuration.
