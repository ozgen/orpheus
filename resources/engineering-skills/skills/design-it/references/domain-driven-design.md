# Domain-Driven Architecture Questions

Use the questions that affect the requested architecture. These are original prompts reflecting the user's preference for DDD, not a prescribed set of patterns or a reproduced book summary.

## Start with the domain

- Describe the business scenarios, actors, decisions, and rules before choosing technical components. Use concrete examples to expose missing rules and ambiguous terms.
- Reuse the project's ubiquitous language. The same word can have different meanings in different contexts; make that distinction visible rather than forcing one shared model.
- Identify relevant business capabilities and model ownership. Classify core, supporting, or generic parts only when that distinction helps an investment or boundary decision and there is evidence for it.

## Propose strategic boundaries

- Establish or propose bounded contexts around a coherent model and language. Distinguish an existing boundary from a recommendation.
- Explain why the proposed boundary fits business responsibility, cohesion, invariants, ownership, or patterns of change. Avoid one service per entity or one boundary per database table.
- Show a context map when relationships matter: who supplies which model or contract, who consumes it, and where translation occurs. Do not invent organizational relationships or assign a named integration pattern without a reason.
- Evaluate shared models, explicit contracts, and translation boundaries against coupling, ownership, compatibility, and operational cost.
- Keep bounded contexts and deployment units separate in the analysis. Compare packaging choices, including existing modules, a modular monolith, or separate services, only where relevant to the requirements.

## Establish consistency and behavior

- Identify the invariant, its owner, and the operations that can violate it. Propose aggregate boundaries from the necessary consistency and lifecycle rules rather than from an object diagram alone.
- Discuss entities, value objects, domain services, repositories, or domain events only when they help express the behavior. Preserve language idioms and existing conventions.
- Identify when state changes, when effects become visible, and what happens if work fails between systems. Distinguish an atomic local rule from a cross-context workflow.
- Propose explicit semantics for retries, duplicates, ordering, and reconciliation when needed. Business compensation is a domain decision; ask when its meaning is missing.
- Keep domain events about business facts distinct from transport messages, commands, and implementation notifications. Do not invent an event catalogue for a simple synchronous change.

## Present the tradeoff

Explain how each viable boundary choice changes consistency, coupling, model clarity, operational responsibility, and evolution cost. Recommend the smallest design that satisfies the established invariants and quality requirements. State the cost the recommendation accepts and what would justify revisiting it.

DDD does not by itself select event sourcing, CQRS, microservices, layered architecture, or a framework. Respect the user's existing architecture and ask before making significant changes.

Source context: [Eric Evans's DDD Reference](https://www.domainlanguage.com/wp-content/uploads/2016/05/DDD_Reference_2015-03.pdf), [Martin Fowler on bounded contexts](https://martinfowler.com/bliki/BoundedContext.html). Consult the actual project and product documentation to establish its contracts and guarantees.
