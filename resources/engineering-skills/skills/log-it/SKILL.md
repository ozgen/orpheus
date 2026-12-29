---
name: log-it
description: Add targeted diagnostic logging to requested code paths using the project's existing logger and severity conventions, including appropriate warnings for unexpected conditions. Use to instrument a suspected failure, trace relevant state, or plan logging for a hard-to-reproduce bug.
---

# Log It

Add a small amount of useful diagnostic logging around the reported problem. Follow applicable global and repository rules. Preserve program behavior and keep comments and messages concise.

## Identify the diagnostic question

- Use the symptom, issue, operation, or code path the user supplies. Ask for the missing target when necessary; do not instrument an entire repository because a failure location is unknown.
- Read relevant code, callers, existing logs, logging wrappers, configuration, and tests. Establish what the selected logger and severity actually do and where messages go.
- For native C or GLib-based code, including gvmd when that is the target, consult [native-c.md](references/native-c.md) before adding calls.
- Identify the observations that would distinguish plausible causes: for example, which branch ran, whether an operation failed, or what state existed at a relevant boundary. Tie each proposed log to a concrete diagnostic question rather than adding speculative entry and exit messages everywhere.

## Add focused messages

- Use the existing logging API, domain, formatting, and context fields. Do not add a logging dependency, framework, or new tracing architecture for this task.
- Add warnings for unexpected conditions when that fits the project's severity policy. Use debug or trace levels for routine flow observations where appropriate. Do not log every successful operation or expected input failure as a warning.
- Place messages near the relevant failure or state transition, with enough context to identify the operation and stage. Reuse an existing correlation or operation ID when available; do not change public interfaces just to carry a new ID.
- Include only useful, safe fields such as established identifiers, counts, return codes, or a suitably redacted error message. Avoid credentials, tokens, full report contents, raw request bodies, and unrelated personal data.
- Preserve existing error propagation, return values, state changes, resource ownership, evaluation order, and relevant error state. Do not turn diagnostics into new guards, retries, assertions, early returns, or a functional fix.
- Keep overhead proportional to the question. Avoid per-item warning floods, extra queries, expensive serialization, and unbounded payloads. Reuse existing log-level guards or rate controls when appropriate rather than inventing new thresholds or infrastructure.
- Check whether the requested level is visible through the actual logger and configuration. Do not raise global log levels or disable fatal-warning behavior merely to make a probe work without an applicable request.

If the user asks only for logging locations or a plan, return those locations with the observation each would provide. If the user asks to add logs, implement the focused changes within that scope without requiring approval for every individual call.

## Make temporary diagnostics easy to remove

Treat investigation-only probes as temporary unless persistent operational logging is requested. Use a short shared diagnostic tag when it fits existing conventions, and identify the touched locations in the result. Deliver the instrumented changes for the user to reproduce the problem; do not immediately remove the logs that were requested.

Remove temporary probes when cleanup is requested or when they are no longer needed within a separately authorized debugging task. Preserve useful existing operational messages.

## Check and report

Run relevant existing compile or static checks and focused tests when available and justified. Verify the inserted calls are reachable under the intended conditions, use valid arguments, and do not duplicate or change existing error handling. When a local reproducer is available, check that the messages provide the intended signal and do not expose sensitive values.

Report the added locations, levels, diagnostic purpose, how to observe the messages using the established project setup, and checks actually run. State when log visibility or runtime behavior was not verified. Do not claim that adding a warning proves a root cause.

Logging work does not by itself authorize attaching to or restarting a live service, changing production configuration, deploying an instrumented build, fixing the bug, or committing and publishing changes. Use an applicable request for those actions.

## Attribution

Targeted instrumentation, linking probes to diagnostic questions, and removable diagnostic tags adapt selected guidance from [Matt Pocock's diagnosing-bugs skill](https://github.com/mattpocock/skills/blob/688f28b1fffc493a91d0d92f4a41ec1a8a853194/skills/engineering/diagnosing-bugs/SKILL.md), copyright (c) 2026 Matt Pocock. Its [MIT notice](licenses/mattpocock-skills-MIT.txt) is bundled. This custom workflow adds requested logs without inheriting mandatory hypothesis counts, automatic fixes, or immediate removal of the requested instrumentation.
