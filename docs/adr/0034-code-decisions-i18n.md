# Decisions recorded in the i18n code

These are the non-obvious decisions, invariants and platform quirks that used to sit as code comments in this area. They moved here so the code carries no comments. Each entry names the file it applies to; the topic tag is a search handle.

Status: accepted. 1 entries.

## `i18n/index.ts`

- **i18n-default-language**: Only use localStorage to persist user choice. Default to 'en' if no choice is made to avoid browser-language surprises.
