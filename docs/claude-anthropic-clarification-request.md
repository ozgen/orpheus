# Clarification request for Anthropic

Send as-is through [Anthropic's contact channel](https://claude.com/contact-sales) or to an existing Anthropic representative. Not sent yet — this file is the ready-to-send text; background and implementation detail live in [claude-native-f5.md](claude-native-f5.md) and are intentionally not repeated here.

Status update: `claude-native-f5.md`'s authorization boundary now cites Anthropic's published hosting-provision carve-out as the basis for enabling native execution, so sending this is no longer a precondition for that gate. It remains worth sending for an explicit, Orpheus-specific confirmation on the record.

---

> Subject: Scope confirmation for a VS Code extension that launches the user's own Claude Code CLI
>
> Orpheus is a local, GPLv3 VS Code extension with no mandatory backend and no inference resale. For Claude specifically, it would only ever launch the user's own, separately installed, unmodified Claude Code executable — never a bundled copy.
>
> - **Authentication:** users authenticate directly in the executable's own native terminal flow (`claude auth login`); every native authentication method stays available, including an existing Pro/Max subscription. Orpheus never extracts credentials, implements its own OAuth, or requires an API key.
> - **Billing:** users pay under their own existing agreement with Anthropic. Orpheus does not intermediate or resell usage, and does not fall back to any other payer automatically.
> - **Integration surface:** Orpheus drives the CLI through its documented print-mode (`-p`) streaming, explicit session resume, and cancellation, and additionally runs a local MCP server so a user can authorize delegation between Claude and the other coding-agent providers Orpheus supports, all inside one unified chat UI.
>
> Does this fall within the published runtime-hosting provision — including Pro/Max usage — or does Orpheus's unified-chat/MCP integration require separate approval under the SDK's third-party subscription restriction? Please confirm the permitted scope and any required agreements or additional conditions.

---

Record the written reply and any agreement it names in `src/providers/claude/claudeAccess.ts`'s authorization comment alongside the existing citation. No approval is inferred from silence or from how a third-party implementation behaves.
