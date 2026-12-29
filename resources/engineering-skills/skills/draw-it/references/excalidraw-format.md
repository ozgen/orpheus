# Native Excalidraw Files

Use the editor or SDK matching the user's environment when available. Consult the current official format before relying on version-specific element or binding fields.

## Scene envelope

A local `.excalidraw` file is plain JSON with this scene envelope:

```json
{
  "type": "excalidraw",
  "version": 2,
  "source": "https://excalidraw.com",
  "elements": [],
  "appState": { "viewBackgroundColor": "#ffffff" },
  "files": {}
}
```

Put native scene elements in `elements`. Keep image data referenced by image elements in `files`. Do not put Markdown fences, JSON comments, or a clipboard payload into the saved scene file.

## Element creation

- The bundled [starter scene](../assets/starter.excalidraw) is an original example using rectangles, text, grouping, and an arrow. It contains no project architecture or external assets.
- Give each element a unique `id` and an appropriate `type`. Keep coordinates and dimensions finite and element metadata valid. Use real JSON booleans and numbers rather than string values.
- Text is a native text element. Update its text, original text, dimensions, and placement consistently; labels should remain editable and readable.
- Arrow points are relative to the arrow's position. Keep the route and dimensions consistent. Do not confuse an arrow's direction with a dependency or ownership meaning.
- The starter groups each box with its label and uses an unbound arrow. Moving a grouped box moves its label; the sample arrow does not automatically follow moved boxes. Use the editor or current SDK bindings when connected resizing or movement is required.
- When using bindings, keep the target IDs, bound-element references, and any text-container links consistent. Binding formats can evolve; preserve the input's supported format or use the matching editor to normalize it rather than mixing versions.
- When duplicating or adapting the starter, update element and group IDs consistently. Avoid copying sample labels or relationships into the user's diagram without evidence.

## SDK and import checks

Excalidraw provides `convertToExcalidrawElements` for element skeletons, restore utilities for imported scene data, and serialization utilities for native exports. Use the signatures for the actual installed version; documentation examples and current source can differ.

Prefer a round trip through the available editor or its import/export utilities when practical. Inspect the resulting diagram before claiming visual verification. Without an editor, parse the JSON and check the scene structure and references, then state that editor import and rendering were not verified.

## Official references

- [Native JSON format](https://docs.excalidraw.com/docs/codebase/json-schema)
- [Creating elements programmatically](https://docs.excalidraw.com/docs/@excalidraw/excalidraw/api/excalidraw-element-skeleton)
- [Scene import and serialization utilities](https://docs.excalidraw.com/docs/@excalidraw/excalidraw/api/utils)
- [Restore utilities](https://docs.excalidraw.com/docs/@excalidraw/excalidraw/api/utils/restore)
