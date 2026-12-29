# Application security coverage

Select relevant areas based on actual architecture, assets, deployment, languages, versions and entry points. Cover backend, frontend and mobile/desktop boundaries together where present. Track unavailable evidence instead of marking unchecked controls as passed.

| Area | Inspect |
| --- | --- |
| Identity and sessions | Credential handling, password reset, MFA, token validation and audience, session rotation/revocation, authentication bypasses |
| Authorization | Object/function/property permissions, ownership, tenant scoping, default denial, service-account privilege, confused deputies and alternate entry points |
| Input and output | SQL/command/template injection, XSS, SSRF, unsafe deserialization, XML parsing, validation/canonicalization, context-aware encoding |
| HTTP and APIs | CSRF, CORS, cookies, cache isolation, redirects, request smuggling assumptions, mass assignment, pagination and resource budgets |
| Files and parsers | Traversal, symlink escape, upload type/size checks, archive extraction, parser bounds, safe temporary files |
| Business logic | Workflow order, replay, invalid transitions, duplicate operations, idempotency, quotas, purchase and entitlement checks |
| Data and privacy | Data classification, minimization, sensitive logs, exposure in errors or responses, deletion/retention, local and backup storage |
| Cryptography | Suitable established algorithms, randomness, key lifecycle, TLS validation, credential hashing and authenticated encryption |
| Concurrency and memory | Object lifetime, bounds, unsafe/FFI, races, TOCTOU, resource leaks, cancellation, integer overflow and exhaustion |
| Availability and error paths | Unbounded input/work, deadlocks, backpressure, retries, timeouts, fail-open behavior, partial writes and cleanup |
| Configuration and dependencies | Insecure defaults, debug interfaces, secrets, version-matched vulnerable packages, dependency trust, application artifact/update integrity |
| Mobile and desktop | OS storage, permissions, IPC, deep links, webviews, shared files, untrusted documents, update verification |
| AI and agents | Prompt/context poisoning, tool and MCP authorization, workspace isolation, command execution boundaries, secret egress, memory integrity, human approvals |
| Observability | Security-relevant events, redaction, audit integrity, useful error signals without unnecessary sensitive data |

Verify actual use and reachability before assigning severity. A vulnerable package version, risky API or generic missing control may require further evidence; distinguish advisory exposure, a confirmed vulnerable path and a hardening suggestion. Inspect actual policy, not role names alone. For unsupported frameworks use authoritative version-appropriate sources, and state limits. Keep infrastructure controls in scope only where directly relevant to application behavior and trust boundaries.
