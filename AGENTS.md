# Agent Instructions

Project principles for Orpheus live in [.specify/memory/constitution.md](.specify/memory/constitution.md): read it before making any architectural or provider-integration decision.

Engineering conventions (code style, review process, workflow) follow the repository owner's global rules, which this file does not duplicate. If you have access to them, apply them; otherwise ask.

Current implementation status, pending work, and known blockers: [DEVELOPMENT.md](DEVELOPMENT.md).

Feature spec, plan, and task breakdown: [specs/001-orpheus-foundation/](specs/001-orpheus-foundation/).

## Documentation conventions

- Use the existing Spec Kit feature directory: spec.md for requirements and acceptance, plan.md for accepted technical decisions, tasks.md for implementation and verification, research.md for evidence and evaluated alternatives.
- Label decisions accepted, rejected, superseded or deferred. A proposal or successful fixture is not approval or live acceptance.
- Keep project-wide architecture, security, product vision, provider capabilities and roadmap in docs/. Keep DEVELOPMENT.md limited to current status, limitations, verification and next steps.
- Update existing documents for bugs and milestones; do not create standalone investigation or milestone reports. Consolidate useful evidence before removing redundant files and repair references.
- Preserve source links, runtime versions and verification limits. Keep documentation concise and avoid duplicating requirements across documents.
