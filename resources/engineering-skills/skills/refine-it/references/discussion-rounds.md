# Discussion Rounds

Use this when an engineering idea has decisions that depend on other decisions.

1. List the decisions that materially affect the requested change. Identify which ones depend on answers still missing.
2. Ask the independent, currently answerable questions together. Give a recommendation with its tradeoff when enough context exists. Clearly distinguish the recommendation from a choice the user has accepted.
3. Look up relevant repository or product facts yourself. Ask the user for preferences, unavailable business context, or actual missing access.
4. Record the answers, then revisit the remaining decisions. Ask a downstream question only once its prerequisites are clear enough to make it meaningful.
5. Stop expanding the discussion when the material decisions for this task are settled. Do not explore hypothetical branches outside the requested scope. If the user asks to finalize sooner, preserve unanswered decisions and blocked steps explicitly in the draft.

For example, establish whether a workflow needs to survive process restarts before asking the user to choose a durable storage design. If durability is already established in the requirements, reuse that decision instead of asking again.

Adapted from [grilling](https://github.com/mattpocock/skills/blob/688f28b1fffc493a91d0d92f4a41ec1a8a853194/skills/productivity/grilling/SKILL.md), copyright (c) 2026 Matt Pocock, under the [MIT license](../licenses/mattpocock-skills-MIT.txt). The adaptation removes exhaustive questioning, prescribed formatting, and mandatory delegation.
