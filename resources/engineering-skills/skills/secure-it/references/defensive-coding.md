# Defensive coding

Apply this guidance to the actual boundary and contract, not as a mechanical checklist.

- Establish preconditions, postconditions and invariants; identify which layer owns each. Validate untrusted data before sensitive work, including canonicalization, parsing, sizes, ranges, identifiers and required state. Do not silently substitute defaults for invalid security inputs.
- Fail fast at the smallest responsible boundary. Prefer guard clauses and straightforward error propagation; return the appropriate failure instead of success after a failed operation. Use startup validation for essential configuration, not process-wide crashes for routine invalid requests. Preserve appropriate user-facing error semantics; avoid leaking internal or sensitive details.
- Fail closed on missing identity, authorization decisions, invalid policy or unavailable security dependencies. Enforce server-side permission, ownership and tenant boundaries before protected reads or side effects. Keep deny-by-default consistent with the accepted policy.
- Maintain invariants across partial failures and concurrent operations. Verify transaction boundaries, atomic updates, lock scope, idempotency, cancellation and cleanup. Avoid check-then-act races; enforce security-relevant predicates at the mutation boundary when appropriate.
- Bound request bodies, collections, recursion, concurrency, retries and execution time according to system constraints. Retry only classified transient failures within a budget and with appropriate idempotency. Do not retry denied requests or mask persistent failures.
- Use language-native safe APIs, parameterized queries, context-aware encoding, established cryptographic libraries and framework security mechanisms. Avoid custom security primitives or unnecessary wrappers.
- Check external error and return values, resource ownership, lifecycle and security-relevant logging. Never swallow or misclassify failures. Log safe structured context without credentials, tokens or sensitive payloads.
- Prefer negative and boundary tests that verify denied operations have no unintended side effects. Test dependency failure, malformed input, permission and ownership variants, concurrency where relevant, and valid behavior.
- Do not duplicate validation across trusted layers without an identified trust boundary, different responsibility or concrete failure mode. Do not add a framework, middleware, abstractions or defensive code just to satisfy a checklist. Ask before changing implicit domain or access policy.
