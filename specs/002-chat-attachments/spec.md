**Feature Branch**: `002-chat-attachments`

**Created**: 2026-12-22
**Status**: Draft
**Input**: User description: "Implement file and image attachment support for Orpheus as the next incremental release feature — composer attach button, file picker, drag-and-drop, clipboard paste; multiple attachments with removable previews; source/text/log files and common image formats; survive queuing/editing/reordering/retrying/session recovery; reuse provider-native mechanisms, verified per pinned provider version rather than assumed; never silently discard an unsupported attachment; preserve workspace trust, permissions, account isolation and delegation authorization; local-first, no external storage/OCR/doc-processing."

Written by hand in GitHub Spec Kit's spec-template shape, matching the conventions already established in [001-orpheus-foundation/spec.md](../001-orpheus-foundation/spec.md).

## User Scenarios & Testing _(mandatory)_

### User Story 1: Attach and send an image or file (Priority: P1)

A developer drags a screenshot onto the composer, or picks a log file via the attach button, or pastes a copied image, and sends it alongside a prompt to a Codex- or Copilot-bound agent. The agent's own reply demonstrates it actually received and used the attachment.

**Why this priority**: this is the entire point of the feature — without a working end-to-end attach-and-send path for at least one real provider, nothing else matters.

**Independent Test**: can be demoed alone with one Codex or Copilot agent, one attachment, one prompt.

**Acceptance Scenarios**:

1. **Given** a trusted workspace and a Codex-bound agent whose selected model reports image input support, **When** the developer attaches a PNG via the picker and sends a prompt, **Then** the agent's reply demonstrates it saw the image, and the attachment appears in the conversation transcript.
2. **Given** the same setup, **When** the developer drags an image file onto the composer instead of using the picker, **Then** the same chip/preview and send behavior occurs.
3. **Given** the same setup, **When** the developer copies an image to the clipboard and pastes into the prompt box, **Then** it attaches as an image, not as garbled text.
4. **Given** a Copilot-bound agent, **When** the developer attaches a text/source/log file and sends a prompt referencing it, **Then** the agent's reply demonstrates it read the file's actual content.
5. **Given** a Copilot-bound agent, **When** the developer attaches a PDF and sends a prompt referencing it, **Then** the agent's reply demonstrates it read the PDF's native content.
6. **Given** a Codex-bound agent (no native PDF mechanism), **When** the developer attaches a PDF with a real text layer, **Then** the extracted text is sent and the agent's reply demonstrates it read the PDF's content.

### User Story 2: Attachments survive queuing, editing, reordering, retrying and session recovery (Priority: P2)

A developer attaches files to a prompt while an agent is busy (so it queues), edits the queued prompt's attachments before it dispatches, reorders it relative to another queued prompt, and — after a simulated extension restart mid-flight — retries an interrupted attachment-bearing task.

**Why this priority**: attachments must participate fully in the composer's existing queue/retry/recovery machinery, or they become a second-class, unreliable feature.

**Independent Test**: can be tested without any live provider call, purely against `SessionStore`/`Orchestration` state transitions.

**Acceptance Scenarios**:

1. **Given** a queued attachment-bearing prompt, **When** the developer edits it to add or remove an attachment before it dispatches, **Then** the eventually-sent turn reflects exactly the final attachment set.
2. **Given** two queued attachment-bearing prompts, **When** the developer reorders them, **Then** each prompt's own attachments travel with it.
3. **Given** an attachment-bearing task that was interrupted by a simulated extension restart, **When** the developer retries it, **Then** the same attachments are resent and the prior attempt is preserved in `previousAttempts`.
4. **Given** attachments staged in the composer but not yet sent, **When** the extension restarts, **Then** the draft and its attachments are still present (files were written to disk at attach-time, not send-time).

### User Story 3: Unsupported attachments, models and providers are always communicated, never silently dropped (Priority: P3)

A developer attaches an oversized file, an unrecognized binary type, or an image intended for a provider/model that doesn't support image input.

**Why this priority**: the constitution's "No Invented Facts" and this feature's explicit requirement rule out ever pretending an attachment was sent when it wasn't.

**Independent Test**: can be tested entirely offline against the validation/capability-gating logic.

**Acceptance Scenarios**:

1. **Given** a file larger than its kind's size limit, **When** the developer attaches it, **Then** a specific, visible rejection reason (with the actual size and limit) is shown — never a silent drop.
2. **Given** an unrecognized binary file, **When** the developer attaches it, **Then** it is rejected as unsupported with a clear reason.
3. **Given** a provider/model that has not been confirmed (via a live delivery probe) to support image input, **When** the developer attempts to send an image to it, **Then** the send is refused with a clear "not supported" error rather than silently sent as text-only.
4. **Given** a scanned PDF with no text layer, a password-protected PDF, or a corrupt PDF sent to a provider without native PDF support, **When** the developer sends it, **Then** the send is refused with a reason specific to that exact failure (scanned/encrypted/corrupt) — never sent as empty or garbled content.

### User Story 4: Delegation never silently forwards attachments (Priority: P4)

An agent delegates a task that had attachments on its parent turn.

**Why this priority**: the constitution's "Runtime-Enforced Permissions" principle and this feature's explicit requirement rule out any automatic attachment forwarding without an applicable authorization decision.

**Independent Test**: can be tested entirely offline against `Orchestration.delegate()`.

**Acceptance Scenarios**:

1. **Given** a parent task with attachments, **When** it is delegated under any authorization mode (allow/ask/deny), **Then** the delegated sub-agent never receives the original attachment files, and the delegation surface states that N attachment(s) were not forwarded.

### Edge Cases

- What happens when the same session is open in two windows and a draft attachment is staged in only one? (Must survive a cleanup sweep triggered from the other window — see plan.md's storage lifecycle.)
- What happens when an attachment's provider-side delivery mechanism requires reading a path outside the normal workspace sandbox? (Must never widen the provider's filesystem access to accommodate this — see plan.md.)
- What happens when a workspace is untrusted? (Attach button, drag-and-drop and paste are all rejected with the same trust message other mutating composer actions already use.)

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: The composer MUST offer a compact attach control alongside the existing model/reasoning/permissions controls, without moving or changing the behavior of any existing control.
- **FR-002**: The composer MUST support attaching files via a native file picker, drag-and-drop onto the composer, and clipboard image paste into the prompt box.
- **FR-003**: The composer MUST support multiple attachments per prompt, each shown as a removable preview (thumbnail for images, name/icon for text/source/log) above the text field.
- **FR-004** (amended 2026-12-22 — added PDF as a supported kind): Supported attachment kinds are: common image formats (PNG/JPEG/GIF/WebP), text/source/log files, and PDF documents, detected by extension, declared MIME type and content sniffing (PDF via its `%PDF-` magic bytes); anything else is rejected as unsupported, never silently accepted or silently dropped.
- **FR-005**: Attachments MUST survive prompt queuing, in-queue editing, reordering, retry (including after a simulated extension restart), and session recovery. Attachment bytes are written to Orpheus's own extension storage at attach-time, not send-time.
- **FR-006**: Per-provider attachment support MUST be verified by an actual live delivery probe against that provider's pinned version before `ProviderCapabilities.attachments` is set — a type definition or documented API shape is not sufficient evidence. A provider/model without a recorded positive probe result ships with attachments disabled for it.
- **FR-007**: Where a provider has a native attachment mechanism (Codex's `UserInput` content items; Copilot's `MessageOptions.attachments`), that mechanism MUST be used — Orpheus never builds a parallel local file-understanding or document-processing layer.
- **FR-008**: Any rejection (unsupported type, over a size limit, over the aggregate limit, over the per-prompt count limit, untrusted workspace, unsupported provider/model) MUST produce a specific, visible reason. Silent discarding of an attachment the user believed was attached is a defect.
- **FR-009**: Attach/drag-and-drop/paste MUST be rejected host-side (not merely hidden client-side) whenever the workspace is not trusted, mirroring the existing `submitPrompt()` trust gate.
- **FR-010**: Attachments MUST NOT be forwarded to a delegated sub-agent under any delegation authorization mode in this release. A delegation surface showing attachment-bearing parent tasks MUST state that attachments were not forwarded.
- **FR-011** (amended 2026-12-22 — added the PDF limit): Attachment size limits are: 10MB per image, 2MB per text/source/log file, 10MB per PDF, 25MB aggregate per prompt, 10 attachments per prompt — enforced against actual decoded byte size, never a claimed size.
- **FR-012**: Attachment storage cleanup MUST never delete a file still referenced by any current task, any `previousAttempts` snapshot, any history entry, or any draft (in this window or another) — liveness is computed from the session's own persisted state, not a separate ownership/locking mechanism. An activation-time sweep removes storage for sessions that no longer exist at all.
- **FR-013**: Ordinary prompt submission (dispatching immediately or queuing) with attachments MUST work exactly as without attachments. Only submitting in "steer" mode (redirecting an already-active turn) with attachments is unsupported in this release, and is rejected with a clear message rather than silently dropping the attachments.
- **FR-014** (added 2026-12-22): A PDF MUST be delivered through a provider's native document/file attachment mechanism where one is verified (the same live-probe bar as FR-006); where a provider has no native PDF mechanism at all but does support text attachments, Orpheus MUST fall back to local, text-layer-only extraction (never OCR, never an external upload service) and send the extracted text through that provider's existing text-attachment path. A PDF with no extractable text layer (e.g. a scanned document), a password-protected PDF, a corrupt/malformed PDF, and extracted text that exceeds the text size limit MUST each be rejected with a distinct, specific reason — never silently sent as empty, truncated, or OCR'd content. A provider with neither native PDF support nor text-attachment support refuses a PDF outright, the same as any other unsupported kind (FR-008).

### Key Entities

- **AttachmentRef**: an attachment's id, display name, detected kind, mime type, size, storage path (host-resolved only, never trusted from the webview), and status (ready/unsupported/tooLarge/removed).
- **Draft attachments**: attachments staged in a composer but not yet submitted, persisted on the `Session` record (not webview-local), keyed by agent id.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: 100% of attachment rejections across the F5 acceptance scenarios in plan.md show a specific, correct reason string; 0% are silent.
- **SC-002**: An attachment-bearing queued task that is interrupted by a simulated extension restart and then retried resends the exact same attachment set, verified by automated test.
- **SC-003**: No delegated task in any authorization mode ever receives a parent task's attachment files, verified by automated test.
- **SC-004**: Every provider's `capabilities.attachments` flag is backed by a recorded `[D]`ocumented (not `[A]`ssumed) outcome in `docs/provider-capabilities.md` before shipping that provider's attachment support.
- **SC-005** (added 2026-12-22): A PDF with no text layer, a password-protected PDF, a corrupt PDF, and extracted text over the size limit each produce a distinct, specific rejection reason, verified by automated test; none are silently accepted as empty or truncated content.

## Assumptions

- Codex, Copilot and Claude attachment support all shipped after a live Phase 0 probe against a real account confirmed genuine delivery for each (not just a non-erroring call). Claude's probe additionally found that FR-008 in `001-orpheus-foundation/spec.md` had gone stale — native execution was already approved and shipped in the development host before this feature existed, but the spec text still said "unavailable"; it has been reconciled to describe the already-approved scope accurately, without expanding it.
- Antigravity attachment support, if its live Phase 0 probe does not pass, ships with `capabilities.attachments` unset and a clear "not supported" UI message — not as a defect, but as an accurately-recorded capability gap pending future verification. As of this writing it is blocked on an unrelated environment issue: the pinned CLI version (`1.5.32`) its probe requires is not available on this machine (only `1.6.1` is), and Orpheus's own adapter already refuses to connect to a version mismatch.
- PDF support (added 2026-12-22): inspecting the pinned Codex app-server's own generated `UserInput` TypeScript bindings (`codex app-server generate-ts` against `0.177.4`) showed a closed union (text/image/localImage/audio/localAudio/skill/mention) with no document/PDF content type at all and an `inputModalities` enum of only text/image/audio — so Codex has no native PDF mechanism to probe, and ships PDF support via local text-layer extraction (approved explicitly, see below) rather than a native path. Copilot's live PDF probe passed: a real PDF sent as a path-backed `file` attachment (the same mechanism already used for text/source/log) was read by the runtime's own native document pipeline and the model correctly answered a question about its content — `capabilities.attachments.pdf = true`. Claude's PDF probe (a native Messages-API `document` content block, added to `claudeAdapter.ts` for the probe) was blocked by an unrelated Bash auto-mode safety classifier before it could run against the real account; per explicit user decision, Claude ships with PDF support unset for now (the probe code was reverted, not left half-verified) and a PDF sent to a Claude agent uses the same local-extraction fallback as Codex, since Claude already supports text attachments. Antigravity remains fully blocked (see above) and was not considered for PDF. The local-extraction fallback (`pdfjs-dist@6.5.438`, Apache-2.0, pure JavaScript — its only native dependency, `@napi-rs/canvas`, is strictly optional and used solely for page-rendering/canvas features this fallback never calls, confirmed both by inspecting its `package.json` and by an empirical esbuild-bundle check showing it is never statically pulled in) was explicitly approved by the user before being added as a new dependency, text-only (no OCR), gated to providers that support text attachments, and raises the declared Node floor from `>=22.12.0` to `>=22.13.0` (pdfjs-dist's own declared minimum).
