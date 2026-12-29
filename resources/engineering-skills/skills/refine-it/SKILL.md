---
name: refine-it
description: Discuss an engineering idea, resolve requirements and tradeoffs, then finalize a structured implementation prompt and an ordered implementation plan. Use for refining a proposed feature, fix, or technical change before implementation.
---

# Refine It

Help the user turn an engineering discussion into two deliverables: a self-contained implementation prompt and a step-by-step plan. Keep the discussion proportional to the change.

## Discuss

1. Identify the problem, intended result, and relevant existing behavior. Read applicable project instructions, related code, tests, and architectural decisions when a repository is available. If it is unavailable, state that limitation; do not invent its structure.
2. Keep track of established facts, user decisions, and unresolved questions. Do not treat a recommendation as an accepted decision. A changed requirement replaces the earlier version.
3. Ask only questions that affect scope, behavior, contracts, or a significant design choice. Find codebase facts yourself. Group independent questions into a concise round; wait for answers before making dependent decisions. For discussions with interdependent choices, use [discussion-rounds.md](references/discussion-rounds.md).
4. For a meaningful tradeoff, explain the simplest viable approach and relevant alternatives in terms of this project's constraints. Include costs and disadvantages. Preserve existing domain terms and architecture unless the user agrees to a change.
5. When the discussion touches code responsibilities, data, domain boundaries, architecture, or production behavior, consult only the relevant sections of [design-decisions.md](references/design-decisions.md). Use them to discover necessary decisions, not to impose patterns or an exhaustive questionnaire.

Continue the discussion until the user asks to finalize or already requests the final prompt and plan. Do not start implementation, create tracker issues, or edit application code as part of this skill. Save deliverables to files when requested; otherwise return them in the conversation.

## Finalize

Produce the two deliverables below. Scale their detail to the task. Omit irrelevant optional details instead of filling the output with boilerplate.

### Implementation prompt

Make this usable in a new agent session without the original conversation:

- **Objective:** The problem to solve and observable intended outcome.
- **Context and current behavior:** Relevant facts and existing implementation patterns. Cite inspected paths or interfaces when useful; distinguish verified details from user-provided context.
- **Scope:** Included work and explicit exclusions.
- **Required behavior:** Agreed requirements, important edge cases, failure behavior, and compatibility requirements. Include API, data, and configuration contracts only where established.
- **Decisions and constraints:** Accepted tradeoffs, repository conventions, applicable instruction locations, and limitations. Refer to the user's global rules rather than duplicating their full contents. Preserve task-specific constraints explicitly.
- **Acceptance criteria:** Observable checks that establish completion. Do not invent numeric performance targets, business rules, defaults, or fallback behavior.
- **Verification:** Relevant existing tests and tools; additional behavioral checks justified by the change; any environment or access requirements.
- **Open decisions:** Any material questions that remain. Clearly label an incomplete prompt as a draft and identify which work depends on those answers.

Do not instruct the implementing agent to guess open requirements. Do not imply authorization to commit, push, publish, or deploy unless the user has explicitly included that action.

### Step-by-step plan

Order concrete steps by dependency. Each step should state what it changes or establishes and how completion can be checked. Use the existing architecture and tooling; do not invent services, files, abstractions, or dependencies to fill a plan.

Prefer small, reviewable increments. Include cross-component contract checks when multiple components change. Include migration, mixed-version deployment, rollout, and recovery steps only when the change makes them necessary and the relevant choices are established.

Place unresolved decisions before dependent work and name the blocked steps. Do not provide duration estimates unless requested. Keep the plan consistent with the final prompt; do not introduce new requirements in the plan.

## Attribution

The discussion-round guidance adapts selected ideas from [Matt Pocock's grilling skill](https://github.com/mattpocock/skills/blob/688f28b1fffc493a91d0d92f4a41ec1a8a853194/skills/productivity/grilling/SKILL.md). Its [MIT notice](licenses/mattpocock-skills-MIT.txt) is included in this skill. The adaptation keeps questions proportional and does not require subagents or exhaustive interviews.
