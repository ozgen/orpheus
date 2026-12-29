# Defensive programming review

Apply to changed behavior where relevant; do not force every item into every review.

- Identify trust boundaries, preconditions, postconditions and domain invariants. Reject malformed or invalid input early at the responsible layer; avoid repeating checks already guaranteed by trusted contracts.
- Fail fast at an appropriate operation boundary, not by terminating the whole service for expected bad input. Check errors explicitly and preserve their meaning. Do not silently swallow failures, return false success or use arbitrary fallback values.
- Fail closed for protected operations when authorization or required policy checks fail. Verify the existing read/write/delete permissions, ownership and tenant requirements as applicable; do not invent missing policy or assume authentication implies authorization.
- Examine partial writes, cancellation, cleanup, transaction boundaries, duplicate operations, check-then-act races and atomicity. Make sure rejected requests do not cause unintended side effects.
- Review bounded retries, timeouts, concurrency, memory and input limits in the affected behavior. Check for safety at the actual trust boundary rather than treating every missing guard as a defect.
- Look for meaningful negative, boundary, allowed and failure-path tests. Do not weaken existing protections or assertions. Flag a concrete defect only with evidence; classify policy questions and optional improvements separately.

Use the existing defect/design/style categories and suggested comment format. A security finding should include the affected scenario and evidence, not just a generic checklist item. For a dedicated AppSec review use the separate `$secure-it pr` workflow if available; for broad security analysis use `$secure-it repo`. Do not require those skills to perform this review, nor invoke a fix automatically.
