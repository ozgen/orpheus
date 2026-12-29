# Design and Operations Review

Use only the sections implicated by the diff. These are original review questions informed by the user's reading. They do not require a particular architecture, framework, or pattern.

## Clean Code

- Check whether names expose intent and match the domain. Explain a specific ambiguity before recommending a rename.
- Assess cohesion, mixed responsibilities, hidden side effects, and inconsistent abstraction levels through the maintenance or debugging cost they cause.
- Suggest extraction or deduplication when it simplifies a real concept; account for the indirection it adds.
- Review error handling and tests using language idioms and existing conventions. Do not impose exception-based handling on Go or Rust.
- Retain comments that explain rationale, contracts, or operational constraints. Flag misleading comments with evidence.
- Treat function size, SOLID principles, and test structure as context-sensitive heuristics. Avoid fixed line limits, universal interface requirements, and blanket one-assertion rules.

## Domain-Driven Design

- Identify the business invariant changed by the PR, its owner, and all affected write paths. Report an invariant violation using a concrete sequence of operations.
- Check whether naming and contracts preserve the project's domain language. Different bounded contexts may intentionally use different models and terms.
- Inspect changes that bypass aggregate rules, expose mutable domain state, or move business decisions into an adapter. Establish an actual consequence before recommending a different boundary.
- Trace translation between contexts. Do not treat database schemas, transport payloads, and domain models as automatically interchangeable.
- Distinguish a genuine boundary problem from a small procedural operation that needs no richer model. Do not demand aggregates, repositories, or domain events for every change.

## Designing Data-Intensive Applications

- Trace the source of truth, transaction boundary, and concurrent access paths. Verify that the actual isolation and locking behavior protects the required invariant.
- Check acknowledgement, commit, publish, and retry order. Identify whether a crash or timeout can lose an effect, repeat it, or leave multiple systems inconsistent.
- Review duplicate and out-of-order processing where the transport or callers permit them. Verify deduplication scope, persistence, and cleanup against the real requirement.
- Check whether cache or replica reads satisfy the specific freshness requirement. Avoid reporting eventual consistency as inherently incorrect.
- Inspect schema evolution and data migrations for existing readers, writers, persisted records, and rolling deployments. Check old and new representations where both can coexist.
- Investigate query shape, access paths, result size, contention, and amplification when performance is affected. Distinguish measured regressions from conditional concerns.

## Software Architecture: The Hard Parts

- Evaluate the changed boundary against the project's actual constraints: data ownership, coupling, deployment independence, latency, availability, and team responsibility where established.
- For proposed design feedback, state the affected scenario, current cost, alternative, and the cost of that alternative. Do not present one quality attribute as universally dominant.
- Review synchronous and asynchronous dependencies, shared libraries, and shared data for the coupling they introduce. A remote boundary is not automatically more modular or resilient.
- Check a multi-step workflow for ownership of intermediate state and recovery after partial completion. Compensation is a domain operation whose effects must be established, not assumed to be a perfect rollback.
- Respect relevant architecture decisions. Surface a conflict with evidence instead of silently substituting another architecture.
- Reserve broad redesign proposals for changes whose scope and demonstrated problems justify them. Keep unrelated opportunities outside the PR findings.

## Release It!

- Trace integration points under slow response, unavailable dependency, malformed response, and caller cancellation where the changed path can encounter them.
- Check timeout budgets, bounded retries, duplicate effects, retry amplification, and whether work stops after its caller is gone.
- Identify resource and concurrency bounds for connections, threads, tasks, queues, and result sets. Explain the path by which exhaustion can propagate to other work.
- Review isolation and overload behavior against the workload. Do not require circuit breakers, bulkheads, fallbacks, or load shedding without a relevant failure mode and appropriate semantics.
- Check initialization, shutdown, connection draining, version compatibility, and rollback feasibility when deployment behavior changes.
- Assess whether existing logs, metrics, and health signals can expose the new failure. Name the missing diagnostic signal and incident scenario before recommending additional instrumentation.

## Reporting discipline

A book principle is a reason to investigate. A defect needs a demonstrated violation and impact. A design suggestion needs a concrete tradeoff. An unknown domain rule belongs in an open question. Do not turn all questions in this file into mandatory findings or a checklist the user must answer.

## Sources

- [Clean Code — Robert C. Martin](https://www.informit.com/store/clean-code-a-handbook-of-agile-software-craftsmanship-9780132350884)
- [Designing Data-Intensive Applications — Martin Kleppmann](https://dataintensive.net/)
- [Domain-Driven Design Reference — Eric Evans](https://www.domainlanguage.com/wp-content/uploads/2016/05/DDD_Reference_2015-03.pdf)
- [Software Architecture: The Hard Parts — Ford, Richards, Sadalage, Dehghani](https://www.oreilly.com/library/view/software-architecture-the/9781492086888/)
- [Release It! — Michael Nygard](https://pragprog.com/titles/mnee2/release-it-second-edition/)

Use authoritative documentation for actual database, runtime, framework, and infrastructure versions when verifying guarantees. These questions are not evidence that a particular product offers them.
