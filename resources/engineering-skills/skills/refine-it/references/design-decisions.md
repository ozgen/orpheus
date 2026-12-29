# Questions for Engineering Decisions

Use the sections that affect the proposed change. These are original prompts inspired by the user's engineering reading, not a summary of the books or mandatory architecture rules.

## Code clarity and responsibilities

- Use established domain names and cohesive responsibilities when discussing a design.
- Consider the cost of understanding control flow, dependencies, and failure handling before proposing extraction or reuse.
- Apply these ideas using the language's idioms. Do not prescribe function-length limits, exceptions in every language, or an interface for every implementation.

## Domain model

- Which business rule must remain true, and who owns enforcing it?
- Do terms match the project's domain language? Is the same term being used for different concepts across contexts?
- Does a change cross an established domain boundary? Identify the owner and translation contract before choosing an integration.
- If a rule must hold atomically, identify the necessary transaction or aggregate boundary. Do not assume one aggregate equals one table, service, or process.
- Use a simple model for simple behavior. Introduce tactical DDD patterns only when they solve a demonstrated domain problem.

## Data and distributed behavior

- Identify the source of truth, readers, writers, and required invariants.
- Which reads require current data, and where is staleness acceptable? Ask about the user-visible requirement before selecting a consistency mechanism.
- What happens if an operation succeeds but its acknowledgement is lost? Can retries, duplicate delivery, or reordering repeat or corrupt effects?
- If multiple stores or services change, identify partial completion, reconciliation, and recovery. Do not assume a database transaction covers an external effect.
- Establish relevant access patterns, expected load, and schema compatibility from evidence or user decisions; do not invent scale targets.

## Architectural tradeoffs

- Identify which quality attribute the change needs to improve and what it may worsen: latency, availability, consistency, cost, operability, or development effort.
- Compare alternatives against the same concrete scenario and constraints. A local call, shared library, asynchronous message, and remote service have different operational costs.
- Consider data ownership, dependency direction, runtime coupling, and the ability to change or deploy components independently when relevant.
- Distinguish an easy-to-reverse decision from a migration that changes persistent data or public contracts. Record the rationale where the project already records decisions when the user requests documentation.
- Do not infer microservices, event sourcing, CQRS, sagas, or a new abstraction from a book reference alone.

## Production behavior

- For changed dependencies, establish timeout, cancellation, retry, and concurrency expectations. Ask about missing budgets rather than choosing arbitrary numbers.
- Identify overload behavior and what bounds queues, connections, memory, or background work where the new path can exhaust them.
- How will operators detect a failed or degraded outcome, and what evidence will distinguish likely causes?
- For a deployable behavior change, identify startup, shutdown, compatibility during rollout, and recovery after partial deployment where relevant.
- A circuit breaker, bulkhead, fallback, or retry is an option with costs; require a concrete failure scenario and an agreed semantic outcome before adding one.

## Source context

Consult authoritative technical documentation for the actual product and version when a decision depends on its guarantees. The books inform the questions, not the answers for every system.

- [Clean Code — Robert C. Martin](https://www.informit.com/store/clean-code-a-handbook-of-agile-software-craftsmanship-9780132350884)
- [Designing Data-Intensive Applications — Martin Kleppmann](https://dataintensive.net/)
- [Domain-Driven Design Reference — Eric Evans](https://www.domainlanguage.com/wp-content/uploads/2016/05/DDD_Reference_2015-03.pdf)
- [Software Architecture: The Hard Parts — Ford, Richards, Sadalage, Dehghani](https://www.oreilly.com/library/view/software-architecture-the/9781492086888/)
- [Release It! — Michael Nygard](https://pragprog.com/titles/mnee2/release-it-second-edition/)
