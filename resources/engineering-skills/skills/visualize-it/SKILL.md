---
name: visualize-it
description: Create or update engineering diagrams from verified code, documentation, or an explicitly proposed design. Use for architecture, DDD context maps, sequence diagrams, data flows, deployment views, or visual comparisons of design options.
---

# Visualize It

Make an engineering structure, interaction, or tradeoff easier to understand with a focused diagram. Follow applicable project instructions, terminology, and diagram conventions.

## Establish what the diagram should show

1. Identify the question, target system or passage, audience, and requested output from the conversation. Reuse an existing design proposal when supplied. If no target is available, ask for it rather than inventing a system.
2. Read the relevant code, configuration, schemas, documentation, or agreed design. Distinguish verified current behavior, proposed elements, and unknowns. Do not fill missing architecture with plausible components.
3. Use the project's existing notation and location when updating documentation. Otherwise, Mermaid in Markdown is suitable for a small engineering diagram. Use a requested format when supported; state a rendering limitation instead of silently substituting an unavailable format.

## Choose a focused view

Use the view that answers the question; do not generate every diagram type automatically:

- **System context or component view:** Actors, responsibilities, dependencies, and relevant system boundaries.
- **DDD context map:** Bounded contexts, model ownership, upstream and downstream relationships, and translation boundaries established by the evidence or explicitly proposed design.
- **Sequence diagram:** Ordering, synchronous and asynchronous interactions, state changes, and relevant failure or retry paths.
- **Data flow or data model:** Data producers, consumers, source of truth, stores, transformations, and established relationships.
- **Deployment view:** Actual or proposed deployment units and their relevant infrastructure connections.
- **Before/after or option comparison:** Comparable views with consistent labels and scope, highlighting the change and its benefits or costs.

Split a complex subject into a few focused views when one graph would become hard to read. A small diagram plus a short explanation is preferable to a wall of boxes or labels.

## Keep the semantics accurate

- Label arrows with their meaning when it is not obvious: calls, publishes, consumes, reads, writes, owns, or depends on. Distinguish message direction from dependency direction.
- Use established domain names. Separate bounded contexts, aggregates, databases, and deployment units where those distinctions matter; do not imply a one-to-one mapping between them.
- Keep abstraction levels consistent within a view. Identify any intentional mix of domain, logical, and deployment concepts with clear boundaries or a legend.
- Show only relationships supported by the evidence or clearly labeled as proposed. Surface a material unknown in the explanation rather than drawing a confirmed relationship.
- Preserve meaningful timing, consistency, failure, and ownership qualifications. A diagram should not imply a transaction or delivery guarantee that has not been established.
- When visualizing tradeoffs, use the same criteria and scenario for the compared options. Tie advantages and disadvantages to the supplied design rationale; do not invent scores or measurements.

## Produce and check the output

- Return the diagram in the conversation unless the user requests a file or the task specifies an existing document to update. For an editable diagram, include the source when useful.
- Use existing renderers or tools when available and appropriate for the requested artifact. Do not add a renderer, external service, or project dependency just to draw a diagram without an applicable request.
- Check the source syntax and rendered layout when a renderer is available. If rendering was not performed, state that instead of claiming visual verification. For a file, check links and references to embedded assets.
- Keep labels readable and distinguish categories with labels, boundaries, or line styles rather than color alone. Add a short textual interpretation when it helps readers understand the view.
- Conclude with the main observation and material uncertainty. Avoid a long accompanying report unless requested.

Visualizing an existing or supplied design does not authorize implementation changes or new architectural decisions. If design choices remain open, identify them; propose a design only when the user asks for that work. Do not publish, deploy, or send private system details to an external rendering service without an applicable request.
