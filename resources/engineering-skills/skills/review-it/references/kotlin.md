# Kotlin Review Focus

Identify compiler, coroutine library, target platform, and framework versions. Do not assume Kotlin means Android or that Java interoperability is absent.

- Trace nullability across platform types, casts, assertions, deserialization, and Java boundaries. Show the real input or call path that breaks an assumption.
- Check coroutine scope ownership, parent-child lifetime, dispatchers, cancellation propagation, and cleanup. Inspect broad exception handlers for cancellation handling in the actual context.
- For flows, trace hot versus cold behavior, collection lifecycle, buffering, replay, and cancellation where observable results depend on them.
- Check mutable shared state and suspension points; a coroutine does not make concurrent access safe by itself.
- For Android changes, verify lifecycle-aware work and collection, state restoration, and main-thread use against the app's chosen architecture.
- For server changes, inspect blocking work and framework-managed transactions in their actual execution context; use Java guidance for shared JVM concerns.
- Distinguish Kotlin idiom preferences from behavioral issues. Use existing Gradle tasks and configured analysis tools.

References: [Coroutine cancellation and timeouts](https://kotlinlang.org/docs/cancellation-and-timeouts.html), [coroutine context and dispatchers](https://kotlinlang.org/docs/coroutine-context-and-dispatchers.html).
