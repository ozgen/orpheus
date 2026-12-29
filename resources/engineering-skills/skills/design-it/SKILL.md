---
name: design-it
description: Propose software architecture with Domain-Driven Design as the primary lens for business domains, compare explicit tradeoffs, and recommend a design grounded in project constraints. Use for boundaries, data ownership, integration, deployment, reliability, or significant architectural changes.
---

# Design It

Produce an architectural design proposal with viable alternatives, explicit tradeoffs, and a reasoned recommendation. Use Domain-Driven Design as the primary lens for business-domain architecture. Follow applicable global and repository instructions. Keep the scope proportional to the requested change.

## Establish the architectural problem

1. Identify the problem, scope, users or external actors, required outcomes, and relevant quality requirements. Use requirements already established in the conversation; do not restart an interview unnecessarily.
2. Inspect relevant code, existing architecture documentation, manifests, deployment configuration, interfaces, data models, and decision records. Reuse established terminology and architectural conventions. If no repository is available, work from supplied context and state that limitation.
3. Separate verified facts, accepted constraints, proposed decisions, and unresolved questions. Ask about missing requirements that would materially change the architecture. Investigate discoverable technical facts yourself.
4. Establish which attributes drive this decision: for example, consistency, availability, latency, throughput, changeability, operational effort, or cost. Do not invent workload figures, budgets, service levels, business invariants, or priorities.

For business-domain work, use the relevant questions in [domain-driven-design.md](references/domain-driven-design.md) before proposing context boundaries or ownership. Preserve existing domain decisions unless the user agrees to revisit them. For a technical or infrastructure concern with no material domain-model decision, keep the design focused on that concern.

## Propose alternatives and tradeoffs

- Use the simplest viable approach within the existing architecture as a baseline. Describe meaningful alternatives for the architectural decision; avoid straw-man options, arbitrary option counts, and speculative flexibility.
- Compare options against the same required behavior, workload evidence, and failure scenarios. Consider only relevant dimensions rather than filling a generic checklist.
- Explain what each option improves and what it worsens. Include the engineering and operational cost, coupling, failure impact, data guarantees, and migration difficulty where they affect the decision.
- Use a concise comparison table when alternatives make it useful. Describe qualitative tradeoffs honestly; do not invent numeric scores, performance claims, or costs. Name the evidence or experiment needed to resolve uncertain comparisons.
- Recommend an option with reasons tied to established constraints. State the main disadvantage the recommendation accepts and conditions that would make another option preferable.
- Keep recommendations and illustrative contracts explicitly proposed until the user accepts them. If a material requirement is unresolved, make the recommendation conditional and identify the dependent decision.

## Develop the relevant architecture

Describe the parts needed to assess the proposal:

- **System boundaries and responsibilities:** Identify actors, components or services, ownership, and dependency direction. Reuse existing boundaries where they serve the requirement. Do not equate every bounded context or module with a separately deployed service.
- **Data ownership and consistency:** Establish the source of truth, readers and writers, relevant invariants, transaction boundaries, schema compatibility, and recovery from partial effects. Treat consistency guarantees as requirements or proposed choices, not assumptions.
- **Interactions and contracts:** Explain the important request or event flows, synchronization choices, ordering, duplicate handling, and error semantics. Include a small proposed contract or sequence only when it clarifies an architectural boundary.
- **Deployment and operation:** Explain relevant deployment units, integration points, scaling constraints, observability, overload behavior, and failure isolation. Identify what happens when dependencies slow down, fail, or recover.
- **Evolution and transition:** For a change to an existing system, explain the affected boundaries, mixed-version behavior, migration order, reversibility, and recovery constraints. Distinguish application rollback from reversing persisted data changes.
- **Verification:** Propose concrete scenarios, existing checks, or focused experiments that would test the required properties and uncertain claims. Do not claim guarantees or performance have been verified without evidence.

Prefer a small context, component, data-flow, or sequence diagram when it clarifies the architecture. Use the project's notation; Mermaid is suitable for a small Markdown diagram. Label proposed elements and distinguish them from the current structure. Do not generate every diagram level automatically.

Keep implementation sketches brief. Discuss class, function, or type details only where they establish an architectural contract. Architectural rationale belongs in the proposal or relevant documentation, not large source-code comment blocks.

## Apply engineering principles in context

- **Clean Code:** Favor clear responsibilities and names, cohesive boundaries, and manageable dependency direction. Account for the indirection and maintenance cost of a new abstraction.
- **Domain-Driven Design:** Ground the design in business scenarios, domain language, bounded contexts, context relationships, ownership, and invariants. Use the supporting guide for the relevant strategic and tactical choices. Introduce tactical patterns only when the domain problem justifies them.
- **Designing Data-Intensive Applications:** Examine actual data guarantees, concurrency, retries, replication or cache behavior, and schema evolution where relevant.
- **Software Architecture: The Hard Parts:** Make competing quality attributes and coupling explicit. Compare alternatives within the same context and identify the cost of the selected tradeoff.
- **Release It!:** Consider integration failures, resource exhaustion, fault propagation, deployment, and recovery where the design affects them.

These are decision lenses, not requirements to adopt microservices, event sourcing, CQRS, sagas, circuit breakers, or an interface for every implementation. Preserve language and framework idioms. Consult authoritative product documentation for version-dependent guarantees.

For boundary design, consider how much complexity callers must understand and where changes concentrate. An abstraction should earn its place by hiding useful complexity; removing a pass-through may be simpler than adding another layer. Explore genuinely different boundaries when that could change the tradeoff, without requiring parallel agents or speculative extension points.

## Return the proposal

Present the problem and established constraints, relevant current architecture, viable options and tradeoffs, recommended architecture, and material risks or open decisions. For business-domain designs, include the relevant domain boundaries, relationships, and invariants. Include only the diagrams and contract details needed to assess it. Keep accepted decisions distinct from proposals and list the evidence still needed.

Return the proposal in the conversation unless the user requests a file or the task already specifies one. Do not start implementation, generate application scaffolding, rewrite architecture records, or publish externally without an applicable request. A later request to implement should use the agreed design and existing global engineering rules; a later request to finalize a prompt and plan can build on these decisions without repeating the design discussion.

## Attribution and source context

Selected boundary-design and alternative-design questions adapt [Matt Pocock's codebase-design](https://github.com/mattpocock/skills/blob/688f28b1fffc493a91d0d92f4a41ec1a8a853194/skills/engineering/codebase-design/SKILL.md) and [Design It Twice](https://github.com/mattpocock/skills/blob/688f28b1fffc493a91d0d92f4a41ec1a8a853194/skills/engineering/codebase-design/DESIGN-IT-TWICE.md), copyright (c) 2026 Matt Pocock. Its [MIT notice](licenses/mattpocock-skills-MIT.txt) is bundled. This adaptation preserves project terminology and does not require the upstream glossary, multiple agents, or a fixed number of alternatives. The architecture workflow and book-informed questions are local additions, not reproduced book text.

Book context: [Clean Code](https://www.informit.com/store/clean-code-a-handbook-of-agile-software-craftsmanship-9780132350884), [Domain-Driven Design Reference](https://www.domainlanguage.com/wp-content/uploads/2016/05/DDD_Reference_2015-03.pdf), [Designing Data-Intensive Applications](https://dataintensive.net/), [Software Architecture: The Hard Parts](https://www.oreilly.com/library/view/software-architecture-the/9781492086888/), [Release It!](https://pragprog.com/titles/mnee2/release-it-second-edition/).
