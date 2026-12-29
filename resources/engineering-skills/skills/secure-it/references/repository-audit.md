# Repository security audit and design

## Establish a system model

Inventory source modules, runtime entry points, APIs, jobs, parsers, persistent stores, external dependencies, identity providers, privileged actions, deployment assumptions and tests. Identify confidentiality, integrity and availability assets. Map actual trust boundaries and existing controls, with file references. Identify realistic actors and capabilities, including authenticated low-privilege users and compromised upstream dependencies where relevant. State assumptions and unknowns.

## Audit

Choose coverage based on [application-security.md](application-security.md). Start with externally reachable, privileged and sensitive-data flows. Follow them across layers, including background jobs and alternate paths; inspect fail-open behavior and insecure defaults. Review manifest/lockfile advisory evidence against actual resolved versions and exposure. Use available, authorized local static analysis and existing tests where useful; tools are leads, not verdicts. Do not install tools, upload source, scan live targets or run untrusted code implicitly.

For each candidate, confirm the applicable security property, reachability, actual control decisions and realistic impact; search for refuting evidence and group common root causes. Mark uncertain issues separately, identify missing evidence and avoid fabricated severity estimates. Search comparable paths for related weaknesses without expanding into unrelated repositories.

Deliver: target/revision; system model; coverage table (examined, partial, not examined, not applicable with rationale); prioritized findings; suspected risks and optional hardening; testing evidence; residual risks and proposed next actions. Scale depth to repository size and risk; never label a sampled review exhaustive.

## Design mode

Use the system model for a focused threat model. Consider spoofing, tampering, repudiation, information disclosure, denial of service and elevation of privilege where applicable (STRIDE). Describe plausible abuse paths at the level needed to select defensive controls, impacted assets, existing controls, likelihood and impact. Propose minimal controls with tradeoffs, owners and verifiable acceptance criteria. Separate intended guarantees from assumptions. Ask about ambiguous security policy, acceptable risks and trust boundaries instead of deciding them silently. Do not modify code or policy in design mode.
