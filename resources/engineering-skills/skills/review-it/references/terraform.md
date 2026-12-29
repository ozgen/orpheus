# Terraform Review Focus

Read Terraform version constraints, provider locks, module interfaces, backend configuration, and the environments affected. Distinguish module code from root configuration and Terraform from a different compatible tool.

- Trace resource addresses through renames, module moves, `count`, and `for_each` changes. Verify migration declarations or documented migration steps where existing objects must be preserved.
- Inspect additions, replacements, and deletions using supplied plan evidence when available. Without a plan or state, label uncertain replacement or drift claims; do not assert that nothing will be destroyed.
- Review provider selection, aliases, dependency constraints, and output/input compatibility for module consumers.
- Check dependencies and unknown values against the actual resource graph. Do not prescribe explicit dependency edges when references already establish them.
- Inspect access and exposure changes, secret references, and sensitive output/state handling without printing credential values. A sensitivity annotation is not evidence that a value is absent from state.
- Connect configuration changes to deployment consumers and environmental differences. Flag a default only if its actual effect conflicts with requirements or established behavior.
- Prefer existing CI results and local check modes such as `terraform fmt -check` and configured validation. Initialization, provider downloads, plans, refresh, and backend operations require understanding their environment and effects; do not run them automatically as if they were inert parsing. Never apply or manipulate state as part of a review.
- Keep style and file-organization preferences grounded in the repository. Do not recommend provider upgrades merely because newer releases exist.

References: [Module refactoring](https://developer.hashicorp.com/terraform/language/modules/develop/refactoring), [sensitive data](https://developer.hashicorp.com/terraform/language/manage-sensitive-data), [validation](https://developer.hashicorp.com/terraform/cli/commands/validate).
