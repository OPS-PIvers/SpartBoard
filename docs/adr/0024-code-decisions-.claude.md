# Decisions recorded in the .claude code

These are the non-obvious decisions, invariants and platform quirks that used to sit as code comments in this area. They moved here so the code carries no comments. Each entry names the file it applies to; the topic tag is a search handle.

Status: accepted. 1 entry.

## `.claude/skills/gl-author/scripts/validate_gl_json.mjs`

- **tour-bindings-no-widget-content**: Tour bindings: the recorder writes `unmapped`; widget content never travels with a tour.
