# AGENTS.md

`CLAUDE.md` is the source of truth for this repo. Read it first, then `components/CLAUDE.md` before changing UI and `components/widgets/CLAUDE.md` before changing a widget. The files in `.claude/rules/` say which paths they cover.

Checks do the rest: tests and lints fail on the rules they guard, so run `pnpm check:changed` rather than rereading prose.
