# Plan 031: A web tour announces each step to screen readers, Escape leaves it, the side panel's tabs work from the keyboard, and the overlay uses the browser's language

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report; do not improvise. When done, update the status row for this plan
> in `plans/README.md`, unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat 8351f7ae..HEAD -- extension/src/overlay extension/src/sidepanel/PanelShell.tsx`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: MED (the overlay runs inside other websites)
- **Depends on**: none
- **Category**: bug
- **Planned at**: commit `8351f7ae`, 2026-11-28

## Why this matters

The Chrome extension plays a web tour on another website (Schoology, Google, and so on) as a spotlight, a tip and a bar, drawn in a closed Shadow DOM over the page. Compared with the tour runner inside SpartBoard itself, it is missing three things, and one more:

1. **No announcement.** When the tour moves to the next step, nothing tells a screen reader. The in-app runner has a live region that reads "Step 3 of 9. Title. Text".
2. **No Escape.** The in-app runner leaves a tour on Escape. The overlay has no key handling at all.
3. **Side panel tabs are half-labelled.** The Tours / Focus / Record buttons have `role="tab"` but no arrow keys, no `aria-controls` and no `tabpanel`.
4. **English only.** The overlay loads only `locales/en.json`, although `es.json`, `fr.json` and `de.json` each have the complete `tours` block (99 keys, same as English). The page that hands a tour to the extension is translated; the overlay it plays is not.

## Current state

Files:

- `extension/src/overlay/i18n.ts` — the overlay's own i18next instance.
- `extension/src/overlay/mount.tsx` — mounts the overlay into a closed shadow root.
- `extension/src/overlay/OverlayRoot.tsx` — the overlay's React tree. `TopOverlay` (line 168) draws the bar and tip in the top frame; `TargetOverlay` draws only a spotlight in a child frame.
- `extension/src/overlay/mount.test.tsx` — tests that render the overlay.
- `extension/src/sidepanel/PanelShell.tsx` — the side panel's tab strip.
- `components/tours/LiveTourRunner.tsx` — the in-app runner; the pattern to copy, **not** a file to edit.

`i18n.ts` (whole file):

```ts
import { createInstance } from 'i18next';
import { glPlayer, tours } from '@/locales/en.json';

/** Its own i18next instance with only the tour strings, so the host page's storage is never read. */
export function createOverlayI18n() {
  const i18n = createInstance();
  void i18n.init({
    resources: {
      en: {
        translation: { tours, glPlayer: { readAloud: glPlayer.readAloud } },
      },
    },
    lng: 'en',
    fallbackLng: 'en',
    initAsync: false,
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
  });
  return i18n;
}
```

`mount.tsx:60-86`:

```tsx
const host = doc.createElement('div');
host.setAttribute('data-spartboard-tour-overlay', '');
host.setAttribute('style', HOST_STYLE);
host.setAttribute('data-tour-ignore', '');
const shadow = host.attachShadow({ mode: 'closed' });
adoptCss(shadow, css);
loadLexend(doc);
const container = doc.createElement('div');
// The host resets every inherited style, so the overlay sets its own font.
container.className = 'font-sans leading-normal antialiased';
shadow.appendChild(container);
doc.documentElement.appendChild(host);
const styled = sheetApplied(shadow, doc);
const i18n = createOverlayI18n();
let root: Root | null = createRoot(container);
```

`OverlayRoot.tsx:168-175` and `:278-284`:

```tsx
const TopOverlay: React.FC<Omit<Props, 'i18n'>> = ({
  state: given,
  styled,
  onAction,
}) => {
  const { t } = useTranslation();
  const boxRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLDivElement>(null);
```

```tsx
      <TourBar
        current={state.current}
        total={state.total}
        onBack={state.current > 1 || done ? () => onAction('back') : undefined}
        onNext={() => onAction(done ? 'exit' : 'next')}
        onExit={() => onAction('exit')}
```

The overlay state has `state.title`, `state.text`, `state.current`, `state.total` and `state.status` (see `aheadState` just above `TopOverlay`, which copies `title` and `text`).

The in-app runner's announcement (`components/tours/LiveTourRunner.tsx:2916-2928` and `:3218-3228`):

```tsx
const total = tour.steps.length;
const title = step.label?.trim() ? step.label : t('tours.stepFallbackTitle');
announcement = [
  t('tours.progress', { current: tour.index + 1, total }),
  title,
  step.text?.replace(/\*\*/g, '') ?? '',
]
  .filter(Boolean)
  .join('. ');
```

```tsx
<div
  aria-live="polite"
  aria-atomic="true"
  data-testid="tour-announcer"
  className="sr-only"
>
  {announcement}
</div>
```

`tours.progress` is "Step {{current}} of {{total}}" and `tours.stepFallbackTitle` is "Next step" (`locales/en.json`, inside `tours`); both are in the overlay's bundle already.

`PanelShell.tsx:104-131`:

```tsx
  const tabButton = (id: PanelTab, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={current === id}
      className={`flex-1 rounded-md px-3 py-1.5 text-sm font-semibold ${focusRing} ${
        current === id
          ? 'bg-white text-slate-900 shadow-xs'
          : 'text-slate-600 hover:text-slate-900'
      }`}
      onClick={() => setTab(id)}
    >
      {label}
    </button>
  );
  ...
        <div
          role="tablist"
          aria-label="Side panel"
          className="mx-4 mt-4 flex gap-1 rounded-lg bg-slate-200/70 p-1"
        >
          {tabButton('tours', 'Tours')}
          {showFocus && tabButton('focus', 'Focus')}
          {showRecord && tabButton('record', 'Record')}
        </div>
      )}
      {current === 'tours' && (
        <div className="flex flex-1 flex-col gap-3 p-4">
```

Design rules that bind this plan (from `docs/plans/CHROME_EXTENSION.md`, decision D3):

- The extension never clicks, types or submits on third-party pages.
- Content scripts never listen to `window.postMessage` and never treat the host page's DOM as instructions.
- Nothing is stored on the site.

Two deliberate limits in this plan, so you do not "improve" past them:

- **The overlay must not move keyboard focus when a step changes.** On other people's sites, many menus close when focus leaves them, and tour steps often point inside an open menu. Stealing focus would break the tour. The announcement is how a screen reader user learns about the new step.
- **Escape leaves the tour only when focus is inside the overlay** (on the tip or the bar). A page-wide Escape listener would end the tour whenever someone closes a menu on the site.

## Repo facts you need

- SpartBoard is React 19 + TypeScript + Vite + Firebase. There is **no `src/` directory**: code lives in root folders (`components/`, `functions/`, `extension/`, `locales/`), and `@/` means the repo root.
- `extension/` is the Chrome extension. It has its own type-check and lint pass; its tests run in the root Vitest suite.
- **Comments are one short line at most.** No multi-line comment blocks or docstrings. Put reasoning in the PR description.
- **`useEffect` only to sync with an outside system** (DOM events, timers, network, storage). Never to compute derived state.
- **Any on-screen string**: read `.claude/rules/ui-copy.md` first and follow it. Work is "submitted", never "turned in". Plain words, no em dashes.
- **Any change under `extension/`** must raise `"version"` in `extension/manifest.json` by one patch step in the same PR (read the current value; it was `0.1.54` when this plan was written).
- Never run `pnpm run validate`, full `pnpm run lint`, full `pnpm run test` or bare `tsc`. They are too heavy for this machine. Use the scoped commands below.

## Commands you will need

| Purpose                                            | Command                                                                                                                             | Expected on success |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Install (once)                                     | `pnpm run install:all`                                                                                                              | exit 0              |
| Tests for files you changed                        | `pnpm exec vitest related --run <changed source and test files>`                                                                    | all pass            |
| Functions tests (only if you changed `functions/`) | `pnpm -C functions exec vitest run <test file path relative to functions/>`                                                         | all pass            |
| Extension types (only if you changed `extension/`) | `pnpm -C extension run type-check`                                                                                                  | exit 0              |
| App types (once, at the end)                       | `pnpm run type-check`                                                                                                               | exit 0              |
| Lint and format                                    | happens in the commit hook (`eslint --fix --max-warnings 0`, `prettier --write` on staged files); a commit that succeeds has passed | commit succeeds     |

Do not write `pnpm run <script> -- <flags>`: the extra `--` makes Vitest ignore the flags.

## Git workflow

- Branch from `origin/dev-paul`: `git fetch origin dev-paul && git checkout -b improve/031-tour-overlay-announces-steps-and-speaks-the-browsers-language origin/dev-paul`.
- Commit messages are one plain sentence saying what changed, for example `Fix board save race and make cross-board saves atomic`.
- The PR targets **`dev-paul`**, never `main`. Do not push or open a PR unless the person who gave you this plan told you to.
- Delete this plan file in the PR that finishes it and set its row in `plans/README.md` to DONE.

## Scope

**In scope**:

- `extension/src/overlay/i18n.ts` and a new `extension/src/overlay/i18n.test.ts`
- `extension/src/overlay/mount.tsx`, `mount.test.tsx`
- `extension/src/overlay/OverlayRoot.tsx`
- `extension/src/sidepanel/PanelShell.tsx` (and a test for the tab strip: add to an existing side panel test file that renders `PanelShell`, or create `PanelShell.test.tsx`)
- `extension/manifest.json` (version bump only)

**Out of scope**:

- `components/tours/**` (the shared `TourBar`, `TourTip`, `TourSpotlight` and `LiveTourRunner`). If a fix seems to need a change there, STOP.
- `extension/src/playback/**`.
- Translating the side panel's own hard-coded English strings (`ToursTab.tsx`, `TourStepsPane.tsx`, `failureText.ts`). That is a separate, larger job.
- A keyboard shortcut that jumps focus into the tip (it needs a `commands` entry in the manifest and a decision from the maintainer).
- The `locales/*.json` files. No string is added or changed.

## Steps

### Step 1: Announce each step

In `OverlayRoot.tsx`, inside `TopOverlay`, build the same sentence the in-app runner builds and render it in a live region that is always mounted (a live region only announces changes made after it exists):

```tsx
const announcement =
  state.status === 'shown' || state.status === 'fallback'
    ? [
        t('tours.progress', { current: state.current, total: state.total }),
        state.title?.trim() || t('tours.stepFallbackTitle'),
        (state.text ?? '').replace(/\*\*/g, ''),
      ]
        .filter(Boolean)
        .join('. ')
    : '';
```

and, as the first child of what `TopOverlay` returns:

```tsx
<div
  aria-live="polite"
  aria-atomic="true"
  data-testid="tour-announcer"
  className="sr-only"
>
  {announcement}
</div>
```

Read `TopOverlay`'s `return` first: if it returns a fragment, add the div inside it; if it returns a single element, wrap in a fragment. Check the exact status names in `extension/src/overlay/overlayState.ts` (`STATUSES`, line 77) and use the ones that mean "a step is on screen" (a found step, and the picture fallback). Do not announce while the status is a seeking or waiting one, or the reader hears the old step again.

`sr-only` is a Tailwind class; the overlay's CSS is built from the classes found in `extension/src/overlay/**`, so using it in this file is enough.

**Verify**: `grep -n "tour-announcer" extension/src/overlay/OverlayRoot.tsx` → one match.

### Step 2: Escape leaves the tour when focus is in the overlay

In `mount.tsx`, after `shadow.appendChild(container);`, add a key listener on `container` (inside the shadow root, so it only sees keys pressed while focus is in the overlay):

```ts
container.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  e.stopPropagation();
  onAction('exit');
});
```

Do not add any listener on `doc`, `window` or the host page's elements.

**Verify**: `grep -n "addEventListener('keydown'" extension/src/overlay/mount.tsx` → one match, on `container`.

### Step 3: Use the browser's language

In `i18n.ts`:

- Import the same two pieces from each locale:

  ```ts
  import { glPlayer as glEn, tours as toursEn } from '@/locales/en.json';
  import { glPlayer as glEs, tours as toursEs } from '@/locales/es.json';
  ```

  and likewise `fr` and `de`.

- Export a pure picker:

  ```ts
  export type OverlayLanguage = 'en' | 'es' | 'fr' | 'de';
  /** The overlay language for a browser UI language such as "es-419"; English for anything else. */
  export const overlayLanguageFor = (
    ui: string | undefined
  ): OverlayLanguage => {
    const base = (ui ?? '').toLowerCase().split('-')[0];
    return base === 'es' || base === 'fr' || base === 'de' ? base : 'en';
  };
  ```

- Change `createOverlayI18n` to take `lng: OverlayLanguage = 'en'`, register all four under `resources` in the same shape as English, and pass `lng`. Keep `fallbackLng: 'en'`.

In `mount.tsx`, pick the language from Chrome, never from the page:

```ts
const ui = (() => {
  try {
    return chrome.i18n.getUILanguage();
  } catch {
    return undefined;
  }
})();
const i18n = createOverlayI18n(overlayLanguageFor(ui));
```

The `try` matters: tests and the bench run without `chrome.i18n`.

**Verify**: `pnpm -C extension run type-check` → exit 0.

### Step 4: Real tabs in the side panel

In `PanelShell.tsx`:

- Give each tab button `id={`panel-tab-${id}`}`, `aria-controls={`panel-pane-${id}`}` and `tabIndex={current === id ? 0 : -1}`.
- Add `onKeyDown` on the `role="tablist"` div: ArrowRight and ArrowLeft move to the next and previous **visible** tab (the list is `tours`, then `focus` if `showFocus`, then `record` if `showRecord`), wrapping at the ends; Home and End go to the first and last. Moving selects the tab (`setTab`) and focuses its button (`document.getElementById(...)?.focus()` in the handler, not in an effect).
- Give each pane's wrapper (`{current === 'tours' && (<div ...>`, and the matching ones for `focus` and `record`) `role="tabpanel"`, `id={`panel-pane-${id}`}` and `aria-labelledby={`panel-tab-${id}`}`.
- When the tab strip is not shown (`!(showRecord || showFocus)`), the Tours pane must not carry `role="tabpanel"` or `aria-labelledby` (there is no tab to label it).

**Verify**: `grep -c 'role="tabpanel"' extension/src/sidepanel/PanelShell.tsx` → at least 1.

### Step 5: Raise the extension version

Raise `"version"` in `extension/manifest.json` by one patch step.

## Test plan

- `extension/src/overlay/i18n.test.ts` (new): `overlayLanguageFor` returns `es` for `es`, `es-419` and `ES-mx`; `fr` for `fr-CA`; `de` for `de`; `en` for `en-US`, `pt-BR`, `''` and `undefined`. And `createOverlayI18n('es').t('tours.progress', { current: 2, total: 5 })` differs from the English string and contains `2` and `5`.
- `extension/src/overlay/mount.test.tsx`, following its existing render tests (it dispatches a `keydown` at line 104 already, so the harness supports key events):
  1. Rendering a shown step puts "Step 1 of 3", the title and the text in `[data-testid="tour-announcer"]`.
  2. Re-rendering with the next step changes the announcer's text.
  3. A seeking state leaves the announcer empty.
  4. An Escape `keydown` dispatched on an element inside the overlay calls `onAction('exit')`; one dispatched on `document.body` does not.
     The shadow root is closed; use whatever handle the existing tests in this file use to reach inside it.
- Side panel: with Focus and Record shown, ArrowRight on the Tours tab selects Focus and moves focus to it; ArrowLeft from Tours wraps to Record; the visible pane has `role="tabpanel"` labelled by the selected tab.

**Verify**: `pnpm exec vitest related --run extension/src/overlay/i18n.ts extension/src/overlay/mount.tsx extension/src/overlay/OverlayRoot.tsx extension/src/sidepanel/PanelShell.tsx` → all pass.

## Done criteria

ALL must hold:

- [ ] The vitest command above exits 0.
- [ ] `pnpm -C extension run type-check` exits 0.
- [ ] `grep -n "\.focus(" extension/src/overlay/OverlayRoot.tsx extension/src/overlay/mount.tsx` → no matches (the overlay does not move focus).
- [ ] `git diff --stat origin/dev-paul -- components/tours locales` → empty.
- [ ] `extension/manifest.json` version is higher than on `origin/dev-paul`.

## STOP conditions

Stop and report back if:

- The excerpts in "Current state" don't match the live code.
- The overlay state has no title or text field under the names used here.
- Importing four locale files makes `pnpm -C extension run build` fail or a size check in the build complain. (Run the build once at the end: `pnpm -C extension run build` → exit 0. It writes only to the git-ignored `extension/dist/`.)
- A test in `mount.test.tsx` shows the live region is unreachable because of the closed shadow root and the file has no existing way in.

## Maintenance notes

- **For the reviewer (Paul): one behaviour change.** A Chrome set to Spanish, French or German now gets the overlay's own words (Next, Back, "Step 2 of 5", "Find this button") in that language. The tour's content stays in the language its author wrote. If you would rather tie this to something else, the only line to change is the `overlayLanguageFor(ui)` call in `mount.tsx`. Accessibility fixes and translations of existing strings need no feature flag.
- A human should check with ChromeVox on a Chromebook: start a tour, press Next, and confirm the new step is read without focus leaving the page; Tab to the tip and press Escape to leave.
- The playback benchmark (`pnpm -C extension run bench`, CI runs it with `--budget`) times the overlay; three extra `tours` blocks add a little to the injected bundle. If CI's Chrome Extension bench fails on this PR, report it rather than raising a budget.
- Deferred, each needing a decision: a keyboard shortcut to jump into the tip, and translating the side panel.
