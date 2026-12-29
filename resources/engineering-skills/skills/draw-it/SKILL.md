---
name: draw-it
description: Draw or edit a supplied software design as an editable Excalidraw diagram. Use when the user requests Excalidraw architecture sketches, DDD context maps, system interactions, or an editable .excalidraw scene rather than a generic diagram format.
---

# Draw It

Represent the supplied design in Excalidraw, keeping shapes, labels, and connectors editable. Follow applicable global and repository instructions and use established domain terms.

## Establish the drawing

1. Identify the design, source diagram, code, or description the user wants drawn. Reuse an existing design proposal from the conversation. If there is no target, ask for it rather than inventing an architecture.
2. Read relevant sources and distinguish current structure, accepted decisions, proposed elements, and unknowns. Keep the requested scope and abstraction level clear.
3. Use an existing Excalidraw integration when available and appropriate for the user's target. Confirm the intended canvas before editing an existing drawing. Do not install an integration or change its configuration merely to draw a diagram.
4. When no live integration is available, create a local native `.excalidraw` file. Read [excalidraw-format.md](references/excalidraw-format.md) first. Use the user's path or existing diagram location; otherwise choose a descriptive filename in the working workspace. If files cannot be created in the environment, provide the JSON with save instructions and state that no file was created.

## Draw a focused view

- Select the view that helps the user: architecture, DDD context map, sequence or interaction, data flow, deployment, or a comparison of proposed options. Do not create every view automatically.
- For DDD diagrams, label bounded contexts and their relationships with the domain's language. Distinguish domain boundaries, aggregates, databases, and deployment units; do not imply a one-to-one mapping between them.
- Give shapes short labels, group related concepts, leave room for labels and connectors, and use consistent alignment and reading direction. Split an overcrowded drawing into focused views instead of shrinking everything.
- Label meaningful relationships, such as calls, publishes, consumes, reads, or writes. Show arrow direction accurately and distinguish synchronous, asynchronous, or ownership relationships where relevant.
- Mark proposed structure explicitly. Represent material unknowns in a note or accompanying explanation rather than drawing unsupported facts as confirmed connections.
- Use labels and boundaries as well as color. Keep longer architectural rationale in the design documentation instead of filling the canvas with paragraphs.

## Keep the scene editable

For new file-based drawings, [starter.excalidraw](assets/starter.excalidraw) provides a small native scene with editable boxes, labels, and a connector. Replace its illustrative content with the actual design; do not treat the sample relationship as a project fact.

Preserve unrelated elements, IDs, images, layers, and scene settings when editing an existing file. Update the requested area rather than rebuilding the whole scene. Use stable IDs for retained elements and unique IDs for additions. Keep grouping and binding references consistent.

Prefer the available editor or the matching Excalidraw SDK version for element creation and serialization. A simplified element skeleton is not a complete native element unless it is converted or restored appropriately. Do not substitute a flattened image or Mermaid source for the requested editable scene.

## Check and deliver

- Parse generated JSON and check the scene envelope, unique element IDs, finite coordinates, non-negative dimensions, and valid grouping, binding, text-container, and image references as applicable.
- When an editor or renderer is available, open or restore the scene and inspect its layout. Check clipped or overlapping labels, connector placement, and readability. Report when only structural checks were possible; valid JSON does not establish a visually verified drawing.
- Export a PNG or SVG preview when requested or useful and supported, while retaining the native editable scene. Do not install tooling or use an external rendering service without an applicable request.
- Return the file or canvas link, a short description of the view, and material limitations. For a local file, explain that it can be opened or imported in Excalidraw. Do not claim a live canvas was created or updated when only a file was written.

Drawing an existing design does not authorize implementation changes or new architectural decisions. Preserve the existing request scope. Uploading, sharing, committing, or publishing the drawing requires an applicable request; do not send private architecture to a public service merely to render it.
