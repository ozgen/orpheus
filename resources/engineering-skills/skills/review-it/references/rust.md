# Rust Review Focus

Read `Cargo.toml`, toolchain configuration, feature flags, targets, and runtime dependencies. Review behavior under supported feature combinations rather than assuming the default build covers all paths.

- Trace ownership of resources and effects across early returns, task cancellation, errors, and panic unwinding where supported.
- Review each changed unsafe block or FFI boundary against its stated safety invariants: pointer validity, lifetimes, aliasing, alignment, initialization, and ownership transfer. Do not assume surrounding safe code proves these invariants.
- Check conversions, arithmetic, indexing, and panic paths using actual input constraints and build behavior.
- For async code, identify blocking work on executors, locks retained across suspension, detached tasks, and cancellation after partial effects.
- Trace channels, shared ownership, and synchronization to their real callers. Compiler acceptance does not establish application-level ordering or absence of deadlocks.
- Check error and public API changes against callers, feature flags, serialization formats, and compatibility requirements.
- Use configured tests, formatting checks, and Clippy tasks. Treat a lint as evidence to assess, not automatically a defect or a reason for unrelated refactoring.

References: [Rust Reference](https://doc.rust-lang.org/reference/), [Rustonomicon](https://doc.rust-lang.org/nomicon/) for unsafe-code background; verify uncertain rules against maintained reference and library documentation.
