# Go Review Focus

Read `go.mod`, relevant build tags, and existing package patterns first. Use the project's Go version; do not apply old loop-variable assumptions without checking it.

- Trace goroutine ownership: what starts each goroutine, what stops it, and what happens if its caller returns, cancels, or stops consuming results.
- Follow contexts through blocking calls. Check whether cancellation and deadlines reach the real operation rather than only the wrapper.
- Check channel send, receive, and close ownership against all return paths. Verify synchronization around shared maps and mutable state before claiming a race.
- Follow errors through wrapping and matching. Check error-interface nil behavior at actual return sites, and verify that cleanup does not hide the meaningful error.
- Check body, file, timer, and connection lifecycle; pay attention to deferred work in long loops and resource ownership across function boundaries.
- Check slices, backing arrays, and pointer escape behavior when mutations cross goroutines or retained buffers.
- Run existing tests and analysis appropriate to the changed packages. Use the race detector when a concurrency concern warrants it and the environment supports it; do not describe an unexecuted race check as passing.
- Keep idiom suggestions separate from defects. Require a concrete reason before recommending interfaces, channels, or additional goroutines.

References: [Go specification](https://go.dev/ref/spec), [context package](https://pkg.go.dev/context), [race detector](https://go.dev/doc/articles/race_detector).
