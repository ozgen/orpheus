# TypeScript and JavaScript Review Focus

Identify runtime, module system, TypeScript compiler settings, framework, and package manager from the repository. Do not assume browser, Node.js, or a particular UI framework.

- Trace promises and asynchronous effects through rejection, cancellation, concurrent calls, and cleanup. Check whether an operation is awaited or deliberately detached and who observes failure.
- Check external data at runtime boundaries. Type assertions, non-null assertions, and declared interfaces do not by themselves validate received values.
- Inspect closures and mutable shared state for stale values or results arriving out of order. Use the actual framework lifecycle when reviewing effects, subscriptions, timers, or listeners.
- Trace missing, null, empty, zero, and false values where defaults or truthiness affect the specified behavior.
- Review date, numeric precision, object-key, and serialization behavior where contracts depend on it.
- Check module resolution, exports, dependency and lockfile consistency against the supported runtime and consumers.
- Use existing typecheck, lint, test, and build scripts after inspecting them. Avoid reporting formatter preferences or replacing established framework patterns without a concrete reason.

References: [TypeScript narrowing](https://www.typescriptlang.org/docs/handbook/2/narrowing.html), [ECMAScript specification](https://tc39.es/ecma262/). Consult the actual framework and runtime documentation for lifecycle and cancellation semantics.
