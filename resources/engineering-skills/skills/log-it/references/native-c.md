# Native C Logging Checks

Use the project's actual logger and toolchain. These checks guide instrumentation; they do not establish that a specific defect exists.

## Preserve native behavior

- Match format specifiers to the actual argument types and the logger's supported formatting. Check null strings, buffer lengths, and the lifetime of every referenced object before reading it for a message.
- Do not dereference a suspected invalid pointer or read freed or uninitialized memory merely to print diagnostic state. Capture safe context while it is valid.
- Avoid argument expressions with side effects, repeated function calls, or new allocation and I/O solely for logging. Preserve error state needed by later code, including `errno` where relevant.
- Inspect call-context restrictions around locks, signal handlers, callbacks, and reentrant code before inserting a logging call. Do not assume a general logging API is suitable in every context.
- Use existing compile diagnostics to check the calls. Avoid large explanatory source comments; describe the diagnostic purpose in the response or requested investigation notes.

## GLib semantics when GLib is actually used

- Inspect the project's wrapper, log domain, handler or writer, build flags, and runtime filtering. Default GLib filtering is not evidence that a custom project logger uses the same policy.
- `g_warning()` is intended for unexpected external conditions, rather than routine end-user error reporting. Follow the actual project's conventions and established error-handling contract.
- `g_error()` is fatal. Do not add it as a stronger diagnostic message. Warnings can also become fatal under runtime or test settings; inspect those settings before choosing a level.
- Do not introduce `g_return_*` macros or critical assertions as substitutes for passive diagnostics. Such changes can alter control flow or failure behavior.
- Structured and traditional logging can behave differently under tests and handlers. Check the actual version and configuration instead of mechanically copying a logging test from another project.

## gvmd when it is the requested target

Read the checked-out logging configuration and existing calls around the affected operation. Establish the active domain, severity mapping, output destination, service or container configuration, and the actual binary used for the reproduction. Do not assume a default installation path or that rebuilding a local executable updates a running service.

Trace the supplied operation through the relevant code before placing probes. For a report-related problem, select safe stages and identifiers from the actual implementation; do not dump a report or request payload to gain context. Inspect database or dependency errors only where the call path implicates them.

Keep any instrumentation build separate from live service state unless deployment was requested. Do not migrate a database, modify logger policy, or restart a daemon merely to test whether a log would appear.

## References

- [GLib message logging](https://docs.gtk.org/glib/logging.html)
- [GLib warning messages](https://docs.gtk.org/glib/func.warning.html)
- [GLib fatal error messages](https://docs.gtk.org/glib/func.error.html)
- [GLib fatal log masks](https://docs.gtk.org/glib/func.log_set_fatal_mask.html)
- [gvmd source and documentation](https://github.com/greenbone/gvmd)

These are pointers to verify against the project's actual version. No gvmd source code or upstream documentation text is bundled.
