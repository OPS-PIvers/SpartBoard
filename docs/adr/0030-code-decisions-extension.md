# Decisions recorded in the extension code

These are the non-obvious decisions, invariants and platform quirks that used to sit as code comments in this area. They moved here so the code carries no comments. Each entry names the file it applies to; the topic tag is a search handle.

Status: accepted. 58 entries.

## `extension/scripts/bench/run.ts`

- **tour-press-budget**: The catch-up handler runs inside the learner's press, so it may never search (TOURS_10X.md P2).

## `extension/scripts/propertyDefaults.ts`

- **tailwind-shadow-property**: Makes Tailwind's @property fallback unconditional so shadows, rings and transforms work inside the overlay's shadow root.
- **tailwind-shadow-property**: Tailwind v4 only applies its --tw-* defaults where @property is unsupported; Chrome ignores @property in a shadow root.

## `extension/scripts/remToPx.ts`

- **overlay-rem-px**: Rewrites rem to px at 16px so a host page's root font size can't rescale the overlay (D4).

## `extension/src/focus/chromeEnforce.ts`

- **focus-way-back**: Remember where an allowed tab is, so a late event can still send it back there rather than close it. Only a page the tab actually showed, so a redirecting address can't become the way back.
- **chrome-tabs-permission**: Addresses of our own pages by tab; without the "tabs" permission `tabs.query` hides chrome-extension:// URLs.

## `extension/src/focus/chromeFocus.ts`

- **chrome-push-version**: Below Chrome 121 an extension can't push without showing a notification; the alarm still checks.
- **push-vapid-rotation**: Subscribes with this listing's VAPID key; a key change (FS5 rotation) needs the old subscription dropped first.

## `extension/src/focus/page/FocusPage.tsx`

- **parked-tab-restore**: A parked tab Chrome never loaded is invisible to the worker, so the page restores itself once focus time is over (F10).

## `extension/src/focus/pageNotice.ts`

- **page-notice-csp**: Runs in the page through `chrome.scripting.executeScript({ func })`, so it must reference nothing outside itself. One host element per page, closed shadow root, inline styles only (CSSOM writes pass strict page CSPs).

## `extension/src/playback/controller.ts`

- **web-tour-fragment-navigation**: A reused tab whose start URL changed only the fragment never commits, so it needs the overlay here.
- **web-tour-check-run-logging**: How a run ended; a check run reports only `web-tour/check-end`, so it is never logged as a teacher's run.
- **web-tour-queue-deadlock**: In the reused tab's own queue, so a find reported there sees this seek; not awaited, so the two queues never wait on each other.
- **web-tour-session-quota**: Moves the run's pictures to another tab one at a time, so two full copies never share the session quota; false if it failed and was undone.
- **web-tour-tab-event-queue**: One event at a time per tab, so two frame reports can't overwrite each other's saved state.
- **web-tour-partial-chain**: Null when a parent isn't listed yet, so a partial chain never passes for a shorter path.
- **web-tour-take-me-back-loop**: Steps whose Take me back was used; it navigates once per step so it can't loop.

## `extension/src/playback/frameScript.ts`

- **web-tour-password-fields**: A check never types a password, whatever its step was given.

## `extension/src/playback/runRecorder.ts`

- **recorder-session-store-continuity**: The run is kept in the session store too, so a restarted worker continues it.

## `extension/src/playback/startMessage.ts`

- **web-tour-learner-press**: Only an author's check presses for itself; a learner's tour never does, whatever it carries.

## `extension/src/recorder/captureTarget.ts`

- **recorder-field-names**: A field's own name comes from its label, never its contents.
- **recorder-typed-values**: Typed and chosen values are the learner's, never part of a tour.

## `extension/src/recorder/contentRecorder.ts`

- **recorder-trusted-events**: Only real presses by the admin; the page can't make steps by dispatching events.
- **recorder-click-swallow**: While Click to blur is on, these never reach the page, so a pick can't follow a link.
- **recorder-trusted-events**: Only a real press starts the pick; the page can't press this for the author.
- **recorder-pill-shadow-root**: The top frame's "Recording" pill, in a closed shadow root the page can't restyle.

## `extension/src/recorder/pageBlur.ts`

- **recorder-blur-filter**: Filter only: blur never moves anything, and no transition delays it.

## `extension/src/recorder/pressHold.ts`

- **recorder-press-hold-generation**: A late release from an earlier hold never lets a newer one go.
- **recorder-press-hold-native**: Pressing these does its work on the press itself (caret, native menu, drag), so they are never held.

## `extension/src/recorder/worker.ts`

- **recorder-worker-restart**: A worker that restarted with no panel open never resumes an old recording.
- **recorder-start-origin**: Recording starts only here: a press in the side panel, never a page message.
- **recorder-blur-serialization**: One picture at a time, so one click's blur is never lifted by another's.
- **recorder-bar-state**: Steps a recording has added, kept apart from the bar so a late click can't bring a finished bar back.
- **recorder-panel-port**: Whether a side panel is open; the worker can outlive the panel's port, so it asks Chrome.

## `extension/src/schoology/discussion.ts`

- **schoology-prompt-selectors**: The prompt's container, most specific first; generic rich text is never guessed, since a post uses it too.
- **schoology-discussion-prompt-only**: The Schoology discussion reader (docs/plans/IMPORT.md D10): the teacher's prompt only, never the posts under it.

## `extension/src/schoology/sendItem.ts`

- **schoology-send-fallback**: A reader that no longer matches Schoology's page lets the universal Send fall back (IMPORT D18); a refusal or outage doesn't.

## `extension/src/schoology/worker.ts`

- **schoology-picture-redirects**: Chrome hides where this goes, so only a trusted picture host's redirect is followed; only Schoology's own file links keep the sign-in.
- **schoology-picture-redirects**: Each redirect hop Chrome shows is checked before it is requested.
- **schoology-picture-ssrf**: A public web address: no IP literal, local name or intranet host, so a quiz can't reach into the teacher's network.

## `extension/src/send/contentScript.ts`

- **schoology-discussion-prompt-only**: A Schoology discussion's prompt (D10); never the generic read, which would take students' posts.

## `extension/src/send/readPage.ts`

- **send-form-values**: Never read: code, media, and every form control, so a typed value can't leave the page.

## `extension/src/serviceWorker.ts`

- **blocked-navigation-prerender**: Catches what the navigation events can't, such as a prerendered page being shown.
- **extension-interactive-auth**: Only a button press may show Chrome's sign-in prompt; opening the panel lists quietly.
- **extension-interactive-auth**: Interactive, since a click asked for it and Chrome may need to ask once.
- **extension-update-profiles**: Any profile may update, so a wrong-profile panel isn't stuck on an old version.
- **focus-call-queue**: Focus calls run one at a time, so a stalled connection must not hold the queue.
- **focus-sessions-profiles**: Focus sessions (CHROME_EXTENSION.md F3, F5): every district profile asks; the server's roster lookup refuses staff, who never enforce.
- **extension-interactive-auth**: A click sent it, so Chrome may ask to sign in once.
- **send-policy-race**: A staff answer that lands after the policy changed must not bring the item back.
- **extension-interactive-auth**: Interactive, since a click started it and Chrome may need to ask once.

## `extension/src/sidepanel/unsent.ts`

- **unsent-save-order**: Saves run one at a time, so an older save never lands after a newer one.
- **unsent-pictures-memory**: Session storage: unblurred pictures never outlive the browser on disk.
- **unsent-pictures-memory**: The uncropped screen and where the picture sits in it (0-1); kept in memory only, never in session storage.

## `extension/src/spartboardApi.ts`

- **extension-token-revoke**: Posts to one endpoint; a rejected token is dropped and fetched once more, since Chrome may have cached a revoked one.

## `extension/src/studentMode.ts`

- **student-mode-read-race**: One redraw at a time, each from the latest read, so a startup read and a policy change never interleave.
- **student-mode-read-race**: Only the newest read sets `known`, so a slow startup read can't undo a later change.

## `extension/src/tourList.ts`

- **extension-interactive-auth**: `ask` lets Chrome show its sign-in prompt; only a button press sets it.
