# Decisions recorded in the mcpApps code

These are the non-obvious decisions, invariants and platform quirks that used to sit as code comments in this area. They moved here so the code carries no comments. Each entry names the file it applies to; the topic tag is a search handle.

Status: accepted. 5 entries.

## `mcpApps/quizPreview/messages.ts`

- **mcp-preview-message-trust**: Messages the preview card posts as the teacher: only their own words plus ids, never stored item text another author could write.

## `mcpApps/quizPreview/supersede.ts`

- **quiz-preview-supersede**: Newer saved version wins, then the later card, then instance id, so two cards never both stay live.

## `mcpApps/sketchCanvas/canvasHost.ts`

- **sketch-canvas-model-context**: What Claude is told about the open canvas; ids and times only, never text an admin typed.

## `mcpApps/sketchCanvas/canvasMessages.ts`

- **sketch-canvas-model-context**: Messages the sketch canvas posts as the admin: their own words plus the sketch id, never stored sketch text.

## `mcpApps/sketchCanvas/componentStore.ts`

- **component-refresh-race**: Only the newest list is shown, so an older reply landing late can't hide a new save.
