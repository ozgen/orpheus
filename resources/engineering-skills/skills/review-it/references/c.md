# C Review Focus

Identify the C standard, compiler options, target architecture, ABI, and ownership conventions. Do not silently apply C++ rules or assumptions from one platform.

- Trace allocation size, overflow in size calculations, bounds, pointer validity, and null termination against actual inputs.
- Establish ownership across every success and failure path. Check for use after free, double release, leaked resources, and invalid reuse after partial initialization.
- Review signedness, integer conversion, shifts, alignment, aliasing, and object lifetime where the changed expressions can produce undefined or unintended behavior.
- Check variadic formats and length units: bytes, elements, and characters can differ at interface boundaries.
- Check synchronization and memory ordering when shared state changes. `volatile` is not a substitute for establishing the required concurrency guarantees.
- Review FFI layouts, calling conventions, and buffer ownership against both sides of the interface.
- Prefer configured compiler diagnostics and existing tests. Use sanitizers where the build and target support them; state coverage limits rather than treating a clean run as proof of memory safety.

References: [SEI CERT C](https://wiki.sei.cmu.edu/confluence/display/c), [Clang sanitizer documentation](https://clang.llvm.org/docs/AddressSanitizer.html). Verify standard-dependent claims against the project's language standard and compiler documentation.
