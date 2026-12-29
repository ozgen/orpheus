# Upstream Sources

Selected guidance was adapted from pinned upstream files. This repository does not vendor entire skill collections. Each installable skill includes the notices for the material it adapts. Conceptual security references are listed separately below.

| Source | Pinned commit | Adaptation |
| --- | --- | --- |
| [mattpocock/skills](https://github.com/mattpocock/skills/tree/688f28b1fffc493a91d0d92f4a41ec1a8a853194) | `688f28b1fffc493a91d0d92f4a41ec1a8a853194` | Dependency-aware discussion rounds from `grilling`; requirements-versus-standards review from `code-review`; test-evidence questions from `tdd`; the opening clarification instruction and invocation policy from `wait-what`; selected boundary and alternative-design questions from `codebase-design` and `DESIGN-IT-TWICE.md`; goal-oriented lessons and practice with feedback from `teach`; focused issue-reproduction checks and targeted instrumentation from `diagnosing-bugs`. |
| [microsoft/vscode](https://github.com/microsoft/vscode/tree/8234b3c8f7582ecdf78bc817d85df5e9ff373cab) | `8234b3c8f7582ecdf78bc817d85df5e9ff373cab` | Change-scope checks and concrete finding evidence from `.github/skills/code-review/SKILL.md`. |

## Included notices

- [Matt Pocock notice in refine-it](skills/refine-it/licenses/mattpocock-skills-MIT.txt)
- [Matt Pocock notice in review-it](skills/review-it/licenses/mattpocock-skills-MIT.txt)
- [Microsoft notice in review-it](skills/review-it/licenses/vscode-MIT.txt)
- [Matt Pocock notice in wait-what](skills/wait-what/licenses/mattpocock-skills-MIT.txt)
- [Matt Pocock notice in design-it](skills/design-it/licenses/mattpocock-skills-MIT.txt)
- [Matt Pocock notice in teach-it](skills/teach-it/licenses/mattpocock-skills-MIT.txt)
- [Matt Pocock notice in eval-it](skills/eval-it/licenses/mattpocock-skills-MIT.txt)
- [Matt Pocock notice in log-it](skills/log-it/licenses/mattpocock-skills-MIT.txt)

## Adaptation boundaries

The custom skills retain the requested workflows: discussion followed by a prompt and plan; GitHub review with separate defect, design, and style feedback. They use relevant repository conventions and preserve the user's global rules.

`wait-what` retains its upstream opening instruction and explicit-only policy. Local additions clarify target selection, behavior without a glossary, examples, accuracy, and scope. The Claude-specific `disable-model-invocation` frontmatter field is represented by the upstream `allow_implicit_invocation: false` setting in `agents/openai.yaml` for Codex.

`design-it` adapts boundary-design questions and comparison of alternative designs into an architecture proposal workflow. It preserves project terminology and does not inherit mandatory parallel agents, speculative flexibility, or fixed alternative counts. Architecture tradeoffs and book-informed questions are local additions.

`teach-it` adapts goal-oriented teaching, manageable lesson units, practice, feedback, and revisiting earlier material. It uses the conversation by default and does not inherit mandatory HTML lessons, a persistent learner workspace, community routing, or the upstream invocation configuration. `explain-it` is a custom workflow for direct plain-language explanations.

`eval-it` adapts focused feedback-loop and matching-reproducer guidance from `diagnosing-bugs` for issue validation, and requirement-coverage questions from `code-review` for checking a PR against its description. It does not inherit mandatory hypotheses, instrumentation, parallel reviewers, implementation changes, or automatic tracker updates. `ticket-it` is a custom workflow for concise titles, descriptions, and optional acceptance criteria.

`log-it` adapts targeted instrumentation and removable diagnostic tags from `diagnosing-bugs`. Its native C and GLib checks are local guidance with links to official documentation. It does not inherit mandatory hypothesis counts, automatic fixes, or cleanup that would remove the requested logs before the user can use them.

They do not inherit mandatory exhaustive interviews, parallel agents, tracker setup, automatic commits, or VS Code-specific instructions from upstream.

HashiCorp's `terraform-style-guide` was inspected at commit [5e30fa5c867ba6777c37e4206babfd08049c396f](https://github.com/hashicorp/agent-skills/tree/5e30fa5c867ba6777c37e4206babfd08049c396f). No text or files from that checkout are bundled. Terraform guidance uses the linked product documentation and the custom review workflow.

The book-informed references contain original engineering questions and links to the authors or publishers. Book text and examples are not bundled.

## Security references

`secure-it` contains original instructions informed by public concepts from the following sources. It does not bundle upstream skill text, scripts, or dependencies. These links are conceptual references, not pinned text adaptations. The [skill reference list](skills/secure-it/references/standards.md) records their scope.

| Source | Guidance used |
| --- | --- |
| OpenAI [security-best-practices](https://github.com/openai/skills/tree/main/skills/.curated/security-best-practices) and [security-threat-model](https://github.com/openai/skills/tree/main/skills/.curated/security-threat-model) | Framework-aware review, preventive coding, and architecture-grounded threat identification. |
| [Trail of Bits skills](https://github.com/trailofbits/skills) | Differential review, audit context, insecure defaults, false-positive verification, variant analysis, sharp edges, and post-patch validation inform risk-first review and related-path analysis. |
| [Matt Pocock skills](https://github.com/mattpocock/skills) | Small focused workflows, change review, and test evidence. The local `review-it` supplies the comment conventions and retains its bundled notices for existing adaptations. |
| [OWASP ASVS](https://asvs.owasp.org/), [Top 10](https://owasp.org/www-project-top-ten/), [API Security](https://owasp.org/www-project-api-security/), and [Cheat Sheet Series](https://cheatsheetseries.owasp.org/) | Web application and service requirements, common risks, and focused control guidance. |
| [OWASP MASVS](https://mas.owasp.org/MASVS/) | Mobile application security controls. |
| [OWASP Top 10 for Agentic Applications 2026](https://genai.owasp.org/top-10-for-agentic-applications-2026/) | Agent and tool security risks. |
| [CWE](https://cwe.mitre.org/) and [CVSS](https://www.first.org/cvss/) | Weakness classification and evidence-supported severity assessment; confidence remains separate from severity. |
| [Microsoft STRIDE threat modeling](https://learn.microsoft.com/en-us/azure/security/develop/threat-modeling-tool-threats) | Threat categories for design analysis. |
| [NIST SSDF](https://csrc.nist.gov/Projects/ssdf) | Secure development and vulnerability response practices. |

The extended `review-it` adds local defensive programming guidance for input boundaries, failure behavior, authorization, resource limits, and state mutations. It retains the existing defect, design, and style categories. Dedicated security review and remediation use `secure-it` when requested.

Security guidance is selected for the actual application and applicable versions. It does not provide a compliance attestation, a network penetration test, or a guarantee of security.
