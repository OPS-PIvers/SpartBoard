# Decisions recorded in the .claude code

These are the non-obvious decisions, invariants and platform quirks that used to sit as code comments in this area. They moved here so the code carries no comments. Each entry names the file it applies to; the topic tag is a search handle.

Status: accepted. 4 entries.

## `.claude/skills/gl-author/scripts/validate_gl_json.mjs`

- **tour-bindings-no-widget-content**: Tour bindings: the recorder writes `unmapped`; widget content never travels with a tour.

## `.claude/workflows/optimize-pass.js`

- **workflow-args-json-string**: Normalize args: the runtime may deliver the Workflow `args` global as a JSON string rather than a parsed object. Parse it once so ARGS.phase / ARGS.wave / ARGS.items resolve regardless of delivery form.
- **parallel-wave-file-isolation**: Union items into groups where any two items sharing a file land together, so parallel implementers in a wave NEVER edit the same file. Handles the bridging case (an item that overlaps two existing groups merges them).

## `.claude/workflows/perf-ux-pass.js`

- **perf-ux-pass-barrier**: ─────────────────────────────────────────────────────────────────────────── Phase 1+2 combined wall-clock: baseline builders and read-only finders are independent (harness only ADDS files under tests/perf/), so run them in one parallel() — the barrier IS needed because Synthesize wants all findings and the implementers must not start before the baseline exists. ───────────────────────────────────────────────────────────────────────────
