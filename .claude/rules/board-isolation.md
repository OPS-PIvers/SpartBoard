---
paths:
  - 'utils/widgetConfigPersistence*'
  - 'config/widgetDefaults.ts'
---

# Board isolation: config keys are per-board unless explicitly allowlisted

**Every widget config key belongs to its board and only its board.** A teacher running a
separate board per class section must be able to keep a different To-Do list, link set,
roster, or note on each one. Content must never follow a widget type across boards.

The one exception is **visual appearance**, which persists per-user so a teacher who picks
a font once doesn't re-pick it on every board. That carry-over is driven by the closed
`APPEARANCE_CONFIG_KEYS` allowlist in `utils/widgetConfigPersistence.ts`.

Rules when adding or changing a widget config:

- **The allowlist is closed by default.** A new config key is automatically per-board. You
  do not need to register anything to keep data isolated — that is the default and it is
  the safe one.
- **Only add a key to the allowlist if it is purely visual** and carries no lesson content,
  student names, or teacher-authored text. If you are unsure, leave it off: the cost of
  omitting a key is "styling didn't stick," while the cost of adding a content key is a
  teacher's data leaking between class sections.
- **Never add a nested key.** The allowlist only matches top-level keys. Per-item colors
  inside `cards`, `nodes`, or custom-widget blocks travel with their content and need no
  entry.
- **Explicit "save as preset" features do not use this path.** Stations presets and the
  Hotspot Image library write to `savedWidgetPresets`, a separate profile field the
  defaults machinery never touches.

This inverts an earlier blocklist design that leaked Checklist `items` and Links `urls`
across every board on the account. Deny-by-omission fails toward data leakage; the
allowlist fails toward a cosmetic annoyance.
