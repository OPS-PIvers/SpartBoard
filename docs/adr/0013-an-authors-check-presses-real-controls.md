# An author's check presses real controls

When a web tour author checks a tour, or asks to be taken to a step in the middle of one, the extension plays the tour for them: it clicks, types and chooses on the real site. Until now the extension never acted on another site ([CHROME_EXTENSION.md](../plans/CHROME_EXTENSION.md)), and a check moved on with a Next button that did not click (WEB_TOURS_CLAUDE.md C12). That kept checks harmless but made them slow, and wrong for any Target behind a menu or dialog, which read "Not found" unless the author clicked the real control. Paul chose on 2026-11-29 to let the author's own run press, so a check tests what a teacher will meet and a fix at step 12 starts with the site really at step 12.

## Consequences

- Only an author's run presses: Check tour, Check from here, and playing up to a step for Fix on site, Retake or Record from here. A learner's tour still never clicks, types, selects or submits; the learner acts.
- A step can be marked "Don't press during a check". SpartBoard marks it for controls that read like Submit, Send, Delete, Save, Post, Pay or Publish, and the author can change it. The run stops there and the author presses or skips.
- A Type or Choose step can carry a Check value the run fills in. It is stored with the draft, readable by the tour's other authors and never published, so it must never be a password.
- Built 2026-11-30 at protocol 19. The list of what to press travels only in a check's start message; a learner's start has it stripped by the editor and ignored by the extension, and `extension/scripts/bench/autoCheckCheck.ts` shows both in a real browser.
- An unmarked step that does something lasting will do it on every check. Authors check against a test course or account where that matters.
- Plan: [WEB_TOUR_EDITING.md](../plans/shipped/WEB_TOUR_EDITING.md).
