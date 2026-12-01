# Plan 026: A public tour link says "try again" when busy, prints whole from the browser, carries the tour's name, and stays out of search engines

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report; do not improvise. When done, update the status row for this plan
> in `plans/README.md`, unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat 8351f7ae..HEAD -- components/tours/publicLink components/tours/web/WebTourHubPage.tsx index.css firebase.json`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: bug
- **Planned at**: commit `8351f7ae`, 2026-11-28

## Why this matters

A web tour can have a public link, `/tour-steps/{token}`, that anyone opens signed out: a parent, a substitute, another district. Four small things are wrong with that page today.

1. When the server is busy (it answers 429) or the reader's connection drops, the page says "This tour isn't available. The link may have been turned off". A working link reads as a dead one, and a class opening one link at once is exactly when the server answers 429.
2. Printing with Ctrl+P, or Print or Save as PDF from a phone's browser menu, prints one clipped screen. Only the page's own Print button prints the whole tour.
3. The browser tab, bookmarks and saved PDFs are all named "SpartBoard" instead of the tour.
4. The page has no `noindex` header, so a link posted on a public site can be indexed by search engines. The other signed-out token page, `/family/**`, already has that header.

## Current state

Files:

- `components/tours/publicLink/publicTourApi.ts` — fetches the tour. `fetchPublicTour` (line 118) turns every failure into `null`.
- `components/tours/publicLink/PublicTourPage.tsx` — the page. 138 lines.
- `components/tours/publicLink/PublicTourPage.test.tsx` — its tests.
- `components/tours/web/WebTourHubPage.tsx` — the signed-in staff page `/tour/{setId}`; its `Hub` has the same scrolling `<main>` (line 569).
- `index.css` — global styles, including the print rules.
- `firebase.json` — Hosting headers.
- `locales/en.json`, `es.json`, `fr.json`, `de.json` — strings. The page's keys are under `tourPublicLink` (`pageEyebrow`, `notFoundTitle`, `notFoundBody` near line 6402 of `en.json`).

`publicTourApi.ts:117-133`:

```ts
/** The public tour behind a token, or null for any refusal. */
export async function fetchPublicTour(
  token: string,
  signal?: AbortSignal
): Promise<PublicTourView | null> {
  const res = await fetch(`${PUBLIC_TOUR_API}?t=${token}`, {
    signal,
    credentials: 'omit',
    headers: { Accept: 'application/json' },
  });
  if (
    !res.ok ||
    !(res.headers.get('content-type') ?? '').includes('application/json')
  )
    return null;
  return parsePublicTour(await res.json());
}
```

`PublicTourPage.tsx:18-21` and `:54-65`:

```tsx
type Load =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'ready'; tour: PublicTourView };
```

```tsx
useEffect(() => {
  if (!token) return;
  const abort = new AbortController();
  fetchPublicTour(token, abort.signal)
    .then((tour) =>
      setLoad(tour ? { kind: 'ready', tour } : { kind: 'missing' })
    )
    .catch(() => {
      if (!abort.signal.aborted) setLoad({ kind: 'missing' });
    });
  return () => abort.abort();
}, [token]);
```

The page's root when the tour is ready (`PublicTourPage.tsx:102-105`):

```tsx
    <main
      data-testid="public-tour"
      className="h-screen h-dvh overflow-y-auto bg-slate-100 print:bg-white px-4 py-10 pb-16"
    >
```

The hub's root (`WebTourHubPage.tsx:569`):

```tsx
    <main className="h-screen h-dvh overflow-y-auto bg-white px-4 py-10 pb-16">
```

`index.css:236-244` (why browser print clips: the body never scrolls, the `<main>` does):

```css
html {
  overscroll-behavior: none;
  height: 100%;
}

body {
  overflow: hidden;
  overscroll-behavior: none;
  height: 100%;
```

`index.css:590-608` (the existing print rules, used only while the page's own Print button is pressed):

```css
/* Steps view: the article prints alone, on a layer made only while Print is pressed. */
@media screen {
  [data-steps-print] {
    display: none;
  }
}
@media print {
  @page {
    margin: 16mm;
  }
  html.steps-printing body > *:not([data-steps-print]) {
    display: none !important;
  }
  html.steps-printing,
  html.steps-printing body {
    height: auto !important;
    overflow: visible !important;
    background: white !important;
  }
}
```

The app mounts in `<div id="root">` (`index.html:30`). The Steps view's button bar already has `print:hidden` (`components/tours/steps/StepsView.tsx:127`).

What the server sends (`functions/src/tourPublicLink.ts:286-292`), for reference only; do not change it:

```ts
if (rateLimited(clientKey(req.get('x-forwarded-for'), req.ip), Date.now())) {
  res.set('Cache-Control', NOT_FOUND_CACHE).set('Retry-After', '60');
  res.status(429).json({ error: 'busy' });
  return;
}
```

Every real refusal (link off, wrong token, pictures changed) answers `404`. That sameness is deliberate (ADR 0003: a reader must not learn why a link is off). A 429 is already visible to anyone, so telling it apart reveals nothing.

`firebase.json:218-229` (the block to copy):

```json
      {
        "source": "/family/**",
        "headers": [
          {
            "key": "X-Robots-Tag",
            "value": "noindex, nofollow"
          },
          {
            "key": "Referrer-Policy",
            "value": "no-referrer"
          }
        ]
      },
```

Convention for setting the tab title, from `components/family/FamilyPage.tsx:44-46`:

```tsx
useEffect(() => {
  if (title) document.title = title;
}, [title]);
```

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

- Branch from `origin/dev-paul`: `git fetch origin dev-paul && git checkout -b improve/026-public-tour-page-retry-print-noindex origin/dev-paul`.
- Commit messages are one plain sentence saying what changed, for example `Fix board save race and make cross-board saves atomic`.
- The PR targets **`dev-paul`**, never `main`. Do not push or open a PR unless the person who gave you this plan told you to.
- Delete this plan file in the PR that finishes it and set its row in `plans/README.md` to DONE.

## Scope

**In scope** (the only files you should modify):

- `components/tours/publicLink/publicTourApi.ts`
- `components/tours/publicLink/PublicTourPage.tsx`
- `components/tours/publicLink/PublicTourPage.test.tsx`
- `components/tours/web/WebTourHubPage.tsx` (one attribute on one `<main>`, and the title effect)
- `index.css` (print rules only)
- `firebase.json` (one new headers block)
- `locales/en.json`, `locales/es.json`, `locales/fr.json`, `locales/de.json` (three new keys under `tourPublicLink`)

**Out of scope** (do NOT touch):

- `functions/src/tourPublicLink.ts` and `functions/src/tourPublicLinkModel.ts`. The server already answers correctly.
- `components/tours/steps/**`. Retrying a single failed picture and lazy loading are plan 029.
- Link previews (`og:` tags). They need a server-rendered page and a decision about picture caching.
- The ring and dim in print: that is backlog item AB-184.

## Steps

### Step 1: Make `fetchPublicTour` tell "not found" from "try again"

In `publicTourApi.ts`, export a result type and return it:

```ts
export type PublicTourFetch =
  | { kind: 'tour'; tour: PublicTourView }
  | { kind: 'missing' }
  | { kind: 'retry' };
```

Rules, in this order:

- `res.status === 429` or `res.status >= 500` → `{ kind: 'retry' }`.
- Any other non-OK status, or a content type that is not JSON → `{ kind: 'missing' }`.
- OK and JSON: `parsePublicTour(...)` returns a tour or `null`; map `null` to `{ kind: 'missing' }`.

Do not catch the `fetch` rejection here; the page handles it (Step 2). Update the one-line comment above the function to match.

**Verify**: `grep -n "PublicTourFetch" components/tours/publicLink/publicTourApi.ts` → at least 2 matches.

### Step 2: Show a Try again state on the page

In `PublicTourPage.tsx`:

- Add `| { kind: 'retry' }` to `Load`.
- Add `const [attempt, setAttempt] = useState(0);` and put `attempt` in the fetch effect's dependency list.
- In the effect, map the result: `tour` → `ready`, `missing` → `missing`, `retry` → `retry`. In `.catch`, when the request was not aborted, set `{ kind: 'retry' }` (a network error is a reason to try again, not a dead link).
- Add a `TryAgain` component modelled on `NotFound` in the same file (same `<main>` classes, same eyebrow line), with `data-testid="public-tour-retry"`, a title, a body, and one button with `data-testid="public-tour-try-again"` that calls `setLoad({ kind: 'loading' })` and then `setAttempt((n) => n + 1)`. Button classes: copy the Start link's classes from the same file (`inline-flex min-h-11 items-center ... bg-brand-blue-primary ...`) and add `mt-4`. Put the comment `{/* no-tour-anchor: the public tour page runs outside the board, where live tours can't run */}` on the line above the button, as the Start link has.
- Render `<TryAgain />` when `load.kind === 'retry'`.

Add three keys under `tourPublicLink` in all four locale files, next to `notFoundBody`. English:

- `retryTitle`: `This tour couldn't load`
- `retryBody`: `The page is busy or the connection dropped. Try again in a minute.`
- `tryAgain`: `Try again`

Translate them for `es`, `fr` and `de` in the same plain register as the neighbouring `notFoundTitle` / `notFoundBody` strings in each file.

**Verify**: `for l in en es fr de; do node -e "const j=require('./locales/$l.json').tourPublicLink;if(!j.retryTitle||!j.retryBody||!j.tryAgain)process.exit(1)"; done; echo $?` → `0`.

### Step 3: Name the tab after the tour

In `PublicTourPage.tsx`, add an effect that sets `document.title` to the tour's title once it has loaded. `title` is computed after the early returns today, so compute a `tabTitle` before them:

```tsx
const tabTitle = tour ? tour.title.trim() || t('webTourHub.untitled') : '';
useEffect(() => {
  if (tabTitle) document.title = tabTitle;
}, [tabTitle]);
```

Place it after the `const tour = ...` line and before `if (load.kind === 'missing')`. Hooks must stay above every early return.

In `WebTourHubPage.tsx`, do the same inside the `Hub` component (the one whose `return` starts at the `<main>` on line 569): find where it has the loaded `tour` and add the same effect using `tour.title || t('webTourHub.untitled')`. It must sit above any early return in that component.

**Verify**: `grep -n "document.title" components/tours/publicLink/PublicTourPage.tsx components/tours/web/WebTourHubPage.tsx` → one match in each file.

### Step 4: Let the browser's own Print print the whole page

Add the attribute `data-print-flow=""` to two elements:

- the ready-state `<main data-testid="public-tour" ...>` in `PublicTourPage.tsx`;
- the `<main className="h-screen h-dvh overflow-y-auto bg-white px-4 py-10 pb-16">` in `WebTourHubPage.tsx` (line 569, the one inside `Hub`; leave the `OpenedTour` one alone).

In `index.css`, inside the existing `@media print { ... }` block shown above, after the `html.steps-printing` rules, add:

```css
html:has([data-print-flow]),
html:has([data-print-flow]) body,
html:has([data-print-flow]) #root,
[data-print-flow] {
  height: auto !important;
  overflow: visible !important;
}
```

Add one comment line above it: `/* A page marked data-print-flow prints whole from the browser's own Print. */`

**Verify**: `grep -n "data-print-flow" index.css components/tours/publicLink/PublicTourPage.tsx components/tours/web/WebTourHubPage.tsx` → matches in all three files.

### Step 5: Keep public tour pages out of search engines

In `firebase.json`, directly after the `/family/**` headers block shown above, add an identical block whose `"source"` is `"/tour-steps/**"`. Keep valid JSON (mind the commas).

Do not add `X-Frame-Options` or a `frame-ancestors` policy: the page can be embedded in Schoology or Google Sites today and should stay that way.

**Verify**: `node -e "const h=require('./firebase.json').hosting.headers.find(x=>x.source==='/tour-steps/**');if(!h||!h.headers.some(k=>k.key==='X-Robots-Tag'))process.exit(1)"; echo $?` → `0`. If `hosting` is an array in this file, adapt the one-liner to search each entry, and say so in your report.

## Test plan

In `components/tours/publicLink/PublicTourPage.test.tsx`, following the existing tests that expect `public-tour-missing` (around lines 142-169) for how `fetch` is mocked:

1. A `429` response shows `public-tour-retry`, not `public-tour-missing`.
2. A rejected `fetch` (network error) shows `public-tour-retry`.
3. A `404` still shows `public-tour-missing` (keep or extend the existing test).
4. Pressing `public-tour-try-again` after a 429, with the next `fetch` returning a valid tour, shows `public-tour`.
5. After a tour loads, `document.title` equals the tour's title.
6. The ready `<main>` has the `data-print-flow` attribute.

**Verify**: `pnpm exec vitest related --run components/tours/publicLink/PublicTourPage.tsx components/tours/publicLink/publicTourApi.ts components/tours/web/WebTourHubPage.tsx` → all pass, including the new tests.

## Done criteria

ALL must hold:

- [ ] The vitest command above exits 0 with the six cases covered.
- [ ] `pnpm run type-check` exits 0.
- [ ] `grep -c "tour-steps/\*\*" firebase.json` prints `1`.
- [ ] `git status --short` lists only files from the in-scope list (plus this plan file and `plans/README.md`).
- [ ] `plans/README.md` status row updated.

## STOP conditions

Stop and report back if:

- The excerpts in "Current state" don't match the live code.
- `PublicTourPage.test.tsx` mocks `fetchPublicTour` in a way that needs changes outside the in-scope files.
- The copy guard test (`tests/copyGuard.test.ts`) or a locale parity test fails on the new strings and the fix is not obvious.
- A step's verification fails twice after a reasonable fix attempt.

## Maintenance notes

- This is a bug fix: no feature flag. Add a `changelog.d/` note only if the person who assigned this asks; public links sit behind the `web-tours` preview.
- Step 4 could not be unit-tested (jsdom does not print). A human should press Ctrl+P on `/tour-steps/{token}` and on `/tour/{setId}` on the dev site and check every step prints.
- The `html:has(...)` rule applies to any page that adds `data-print-flow`. Reuse it rather than adding a second mechanism.
- Deferred: retrying one failed picture after a 429, and link previews.
