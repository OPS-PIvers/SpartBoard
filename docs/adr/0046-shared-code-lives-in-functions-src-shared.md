# Code the app and the server both need lives once, in functions/src/shared

Status: accepted (2026-12-31). Replaces the statements in ADR 0031, 0032 and 0040 that functions cannot use app code and so need a mirror.

Functions compile and deploy only `functions/src`, so the app could not lend them code. The repo grew about 30 copies: some written by hand, some generated, each with a test that the two halves still matched. One of them, the live tour anchor list, was 103,000 generated lines.

The app has no such limit, so the direction is reversed. Shared code sits in `functions/src/shared/`, functions import it with a relative path, and the app imports it as `@/functions/src/shared/...`.

## Consequences

- A file in the folder imports only other files in the folder, by relative path. It uses no npm package, no `@/` path, no DOM and no Node API. `tests/sharedCode.static.test.ts` checks this.
- Relative imports there may end in `.ts`, because scripts load some of these files with plain Node. The compiler rewrites them for the deploy.
- A change to a shared file counts as a functions change, so the usual deploy scoping picks the functions that load it, and the app is rebuilt as always.
- Don't add a copy or a parity test for new shared logic. Move the file instead.
- `config/tourAnchors.ts` stays as a two-line re-export, because about 1,190 files import it.

## Still apart

These pairs differ on purpose or need more than a move: `tokenizeIpa`, `quizTranslationHash`, `quizAnswerVerdict`, `staysOpenAtClose`, `devDriveWriteGuard`, the paper sheet plan, `plcAssessmentMath`, and the generated widget schema, catalogue, frame and condition lists, which are read out of React components.
