# Java Review Focus

Identify the JDK version, build tool, framework versions, and local nullability conventions. Load Kotlin guidance too for mixed JVM changes.

- Follow checked and unchecked exceptions to the calling boundary. Check whether handling suppresses a failure, changes retry behavior, or loses thread interruption.
- Trace ownership of closeable resources, executors, futures, and shared mutable state. Check completion, exceptional completion, cancellation, and shutdown paths.
- Review synchronization and visibility against actual access paths. Do not prescribe a concurrency primitive without identifying the violated guarantee.
- For framework-managed transactions or asynchronous methods, verify the actual invocation path and configuration. Do not assume an annotation applies through every call.
- For persistence changes, trace transaction scope, lazy access, query count, ordering, and pagination using actual ORM behavior and data access patterns.
- Check equality, hashing, mutable map keys, and collection exposure where they affect the changed behavior.
- Keep public API and serialization compatibility grounded in known consumers. Use the repository's existing Maven or Gradle tasks for checks.

References: [Java documentation by version](https://docs.oracle.com/en/java/javase/), [Java concurrency tutorial](https://docs.oracle.com/javase/tutorial/essential/concurrency/) for foundational concepts; consult current JDK and framework docs for version-specific behavior.
