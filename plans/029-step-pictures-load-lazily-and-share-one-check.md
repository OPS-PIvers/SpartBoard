# Plan 029: Step pictures load as the reader reaches them, staff see each picture as it arrives, and a burst of public picture requests shares one link check

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report; do not improvise. When done, update the status row for this plan
> in `plans/README.md`, unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat 8351f7ae..HEAD -- components/tours/steps components/tours/web/WebTourHubPage.tsx components/tours/web/webTourHub.ts functions/src/tourPublicLink.ts`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: MED (part C touches the public link's security check)
- **Depends on**: none (plan 026 touches the same public page files at different lines; land 026 first if both are open)
- **Category**: perf
- **Planned at**: commit `8351f7ae`, 2026-11-28

## Why this matters

A tour's Steps view shows every step with its screenshot. It is what a signed-out reader gets from a public link (`/tour-steps/{token}`, likely on a phone) and what staff without the Chrome extension get at `/tour/{setId}`.

- **A.** Every picture is requested the moment the page opens, even for a 40-step tour where the reader sees two. No `<img>` uses `loading="lazy"`.
- **B.** On the staff page every picture stays a grey placeholder until the slowest one has downloaded, because the page waits for all of them before showing any.
- **C.** On the public page each picture is its own request to a Cloud Function, and each request re-runs the whole link check: a token query, a confirmer lookup, a read of the whole published tour, a fingerprint, and a Storage metadata read. A 30-step tour costs about 30 times that, and a class opening one link multiplies it again against a function capped at 10 instances.

## Current state

Files:

- `components/tours/steps/StepPicture.tsx` — one step's picture in the article.
- `components/tours/steps/StepsWalkthrough.tsx` — one picture at a time ("Walk through").
- `components/tours/steps/StepsView.tsx` — hosts both, and `PrintCopy`, a second hidden copy of the article that is mounted only while the Print button is pressed and printed 150 ms later.
- `components/tours/web/webTourHub.ts` — `loadPictures`.
- `components/tours/web/WebTourHubPage.tsx` — the staff page.
- `functions/src/tourPublicLink.ts` — the public endpoint; tests in `functions/src/tourPublicLink.test.ts`.

**A.** `StepPicture.tsx:140-147`:

```tsx
      {src ? (
        <>
          <img
            src={src}
            alt={labels.pictureAlt(index + 1)}
            decoding="async"
            className="absolute inset-0 h-full w-full object-contain"
            onError={() => setBrokenSrc(src)}
          />
```

The `<figure>` around it reserves its height with `aspectRatio` (`StepPicture.tsx:130-137`), so a picture that loads late does not shift the page.

`StepsView.tsx:44-63` (the print copy):

```tsx
/** What prints: the article alone, on its own page-sized layer, so no app chrome comes with it. */
const PrintCopy: React.FC<{
  heading: { title: string; subtitle?: string };
  onDone: () => void;
  children: React.ReactNode;
}> = ({ heading, onDone, children }) => {
  const done = useEffectEvent(onDone);
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('steps-printing');
    const finish = () => done();
    window.addEventListener('afterprint', finish);
    const timer = window.setTimeout(() => window.print(), 150);
```

The print copy is hidden on screen (`[data-steps-print] { display: none; }` in `index.css`), so a lazy image inside it would never start loading and would print blank. Print copies must stay eager.

**B.** `webTourHub.ts:77-100`:

```ts
export async function loadPictures(
  setId: string,
  steps: readonly WebTourSequenceStep[],
  read: (path: string) => Promise<ArrayBuffer> = loadWebTourPicture
): Promise<Map<string, LoadedPicture>> {
  const out = new Map<string, LoadedPicture>();
  await Promise.all(
    steps.map(async (step) => {
      const pic = step.web?.picture;
      if (!pic || !isWebTourPicturePath(setId, pic.path)) return;
      try {
        const bytes = new Uint8Array(await read(pic.path));
        const mime = sniffMime(bytes);
        if (mime) {
          out.set(step.id, { mime, bytes, w: pic.w, h: pic.h });
        }
      } catch (err) {
        logError('webTourHub.picture', err, { setId, stepId: step.id });
      }
    })
  );
  return out;
}
```

`WebTourHubPage.tsx:375-383` (inside the load effect; `urls` is a `Map<string, string>` owned by the effect and revoked in its cleanup):

```tsx
void loadPictures(setId, tour.steps).then((map) => {
  if (cancelled) return;
  map.forEach((pic, id) => {
    const blob = new Blob([pic.bytes as BlobPart], { type: pic.mime });
    urls.set(id, URL.createObjectURL(blob));
  });
  setPictures(map);
  setPictureUrls(new Map(urls));
});
```

`WebTourHubPage.tsx:402-420` already shows a step as ready as soon as `pictureUrls` has its id, as loading while `pictures === null`, and as failed after that. So filling `pictureUrls` one picture at a time is enough; `pictures` (the complete map, also handed to the extension on Start) must still be set only once, at the end.

**C.** `functions/src/tourPublicLink.ts:61-103`, the check every request runs:

```ts
/** The tour behind a token when every check passes; null for every refusal, so callers can't tell them apart. `only` limits the content check to one step's picture. */
export async function resolvePublicTour(
  token: unknown,
  deps: PublicLinkDeps,
  only?: string
) {
  if (typeof token !== 'string' || !PUBLIC_TOKEN_RE.test(token)) return null;
  const link = await deps.findLink(token);
  if (!link || link.record.off) return null;
  const { setId, record } = link;
  if (!(await deps.isAdmin(record.confirmedBy, record.kind))) {
    await latch(deps, setId, 'confirmer');
    return null;
  }
  const published = await deps.loadPublished(setId);
  ...
  return { setId, record, ...served };
}
```

`handlePublicRequest` (`:111-146`) calls it for the tour (no `p`) and again for each picture (`p` = step id), then serves the picture pinned to the confirmed Storage generation:

```ts
const resolved = await resolvePublicTour(query.t, deps, stepId).catch(
  (err: unknown) => {
    logger.error('[tourPublicLink] check failed', { err: String(err) });
    return null;
  }
);
if (!resolved) return { status: 404 };
if (stepId === undefined) {
  await deps.countView?.(resolved.setId);
  return { status: 200, tour: resolved.tour };
}
const path = resolved.sources.get(stepId);
if (!path) return { status: 404 };
// Pinned to the confirmed generation, so bytes swapped in after the check above are never sent.
const bytes = await deps
  .readPicture(path, resolved.record.pictures[path] ?? '')
  .catch(() => null);
```

Success answers are sent with `Cache-Control: private, max-age=60` (`OK_CACHE`, line 268), so a browser may already show a tour for up to 60 seconds after its link is turned off.

The decision this must respect (ADR 0003, `docs/adr/0003-tour-steps-view-can-be-public-per-tour.md`): a public link is served only while the admin or author who confirmed it is still one, the published pictures are the ones they confirmed, and the link is not switched off. Every refusal looks the same (404). Nothing in this plan may weaken which requests are refused; it may only reuse a check that passed a few seconds ago.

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

- Branch from `origin/dev-paul`: `git fetch origin dev-paul && git checkout -b improve/029-step-pictures-load-lazily-and-share-one-check origin/dev-paul`.
- Commit messages are one plain sentence saying what changed, for example `Fix board save race and make cross-board saves atomic`.
- The PR targets **`dev-paul`**, never `main`. Do not push or open a PR unless the person who gave you this plan told you to.
- Delete this plan file in the PR that finishes it and set its row in `plans/README.md` to DONE.

## Scope

**In scope**:

- `components/tours/steps/StepPicture.tsx`, `StepsWalkthrough.tsx`, `StepsView.tsx`, `StepsView.test.tsx`
- `components/tours/web/webTourHub.ts` and its test (find it: `ls components/tours/web/webTourHub*.test.*`; if none exists, add cases to `WebTourHubPage.test.tsx`)
- `components/tours/web/WebTourHubPage.tsx`, `WebTourHubPage.test.tsx`
- `functions/src/tourPublicLink.ts`, `functions/src/tourPublicLink.test.ts`

**Out of scope**:

- `functions/src/tourPublicLinkModel.ts`, the link record's shape, and `OK_CACHE` / `NOT_FOUND_CACHE`.
- Making the Hosting CDN cache pictures. A CDN copy would outlive a switched-off link.
- Resizing or re-encoding pictures. The recorder already scales them to 1600 px wide JPEG (`extension/src/sidepanel/pictures.ts` `finishPicture`).
- `components/tours/publicLink/**` (plan 026).
- The extension.

## Steps

### Step 1 (A): Lazy pictures in the article, eager in the print copy

- In `StepsView.tsx`, export a context: `export const StepsPrintContext = React.createContext(false);` with a one-line comment (`/** True inside the copy that prints, where pictures must load at once. */`). In `PrintCopy`, wrap `{children}` in `<StepsPrintContext.Provider value={true}>`.
- In `StepPicture.tsx`, read it (`const printing = useContext(StepsPrintContext);`) above the `if (!pic) return null;` line, and add `loading={printing ? 'eager' : 'lazy'}` to the `<img>`.
- If importing from `StepsView.tsx` into `StepPicture.tsx` creates an import cycle (check: does `StepsView.tsx` import `StepPicture`, directly or through `StepsArticle`?), put the context in a new file `components/tours/steps/stepsPrintContext.ts` and import it from both. Add that file to your scope report.
- `StepsWalkthrough.tsx` shows one picture at a time; leave its `<img>` eager.

**Verify**: `grep -n "loading=" components/tours/steps/StepPicture.tsx` → one match.

### Step 2 (B): Show each staff picture as it arrives

- In `webTourHub.ts`, add an optional fourth parameter to `loadPictures`: `onPicture?: (stepId: string, picture: LoadedPicture) => void`, called right after `out.set(...)`. The return value is unchanged.
- In `WebTourHubPage.tsx`, pass a callback that, unless `cancelled`, creates the object URL, stores it in `urls`, and calls `setPictureUrls(new Map(urls))`. In the final `.then`, stop creating URLs (they exist already) and keep only `setPictures(map)`. Every URL must still be in `urls` so the effect's cleanup revokes it.

**Verify**: `grep -n "onPicture" components/tours/web/webTourHub.ts components/tours/web/WebTourHubPage.tsx` → matches in both.

### Step 3 (C): Share one passed check across a burst of requests

In `functions/src/tourPublicLink.ts`:

- Add a small in-memory cache of **passed** checks, per function instance:

  ```ts
  /** How long a passed check is reused; far inside the 60 s a browser may already keep a page. */
  export const RESOLVE_REUSE_MS = 10_000;
  const passed = new Map<string, { at: number; value: ResolvedPublicTour }>();
  ```

  where `ResolvedPublicTour` is `NonNullable<Awaited<ReturnType<typeof resolvePublicTour>>>`.

- In `handlePublicRequest`, give it an optional third parameter `now: () => number = Date.now`. Before calling `resolvePublicTour`:
  - If `passed` has an entry for `query.t` younger than `RESOLVE_REUSE_MS`, use its value and skip the check.
  - Otherwise call `resolvePublicTour(query.t, deps)` **with no `only` argument**, so every picture's generation is checked, and on success store it. A reused full check is what lets later picture requests skip theirs.
  - Never store a `null`. A refusal is always re-checked.
  - Keep at most 200 entries; when over, delete the oldest (`passed.keys().next().value`).
- The picture is still read with `readPicture(path, resolved.record.pictures[path])`, pinned to the confirmed generation, exactly as today.
- Export `__resetResolveCacheForTests = () => passed.clear();` next to the existing `__resetRateLimitForTests`.
- Leave `countView` as it is: it runs once per tour request, cached or not.

There is an existing test named "checks only the asked-for picture on a picture request" (`tourPublicLink.test.ts`, around line 387). It asserts the behaviour this step replaces. Rewrite it to assert the new behaviour: the first picture request checks every picture once, and a second picture request within `RESOLVE_REUSE_MS` makes no further `findLink`, `isAdmin`, `loadPublished` or `pictureGeneration` calls.

**Verify**: `pnpm -C functions exec vitest run src/tourPublicLink.test.ts` → all pass.

## Test plan

- `components/tours/steps/StepsView.test.tsx`: an article picture has `loading="lazy"`; after pressing Print (see the existing tests around line 327 that check `steps-printing`), the pictures inside `[data-steps-print]` have `loading="eager"`.
- Hub: with a `read` that resolves one picture immediately and holds another, the first step's picture is shown as ready while the second is still loading. Use the injectable `read` parameter of `loadPictures` for a unit test of `onPicture` being called once per loaded picture and not for a failed one.
- `functions/src/tourPublicLink.test.ts`, calling `__resetResolveCacheForTests()` in `beforeEach` (add it beside any existing reset):
  1. Tour request then two picture requests inside 10 s: `findLink` is called once in total.
  2. A request after `now()` has moved past `RESOLVE_REUSE_MS` checks again.
  3. A refused token is checked again on the next request (refusals are not cached).
  4. A link switched off (`record.off`) is refused on the first request after the reuse window ends.
  5. The picture bytes are still read at the confirmed generation (the existing test "reads the picture of a served step only" must still pass).
  6. Every existing refusal test in `describe('handlePublicRequest refusals', ...)` still passes unchanged.

**Verify**: `pnpm exec vitest related --run components/tours/steps/StepPicture.tsx components/tours/steps/StepsView.tsx components/tours/web/webTourHub.ts components/tours/web/WebTourHubPage.tsx` → all pass.

## Done criteria

ALL must hold:

- [ ] Both vitest commands (root and functions) exit 0.
- [ ] `pnpm run type-check` exits 0, and `pnpm -C functions run type-check` exits 0.
- [ ] `grep -n "OK_CACHE = 'private, max-age=60'" functions/src/tourPublicLink.ts` → still one match (unchanged).
- [ ] `git status --short` lists only in-scope files (plus this plan file and `plans/README.md`).

## STOP conditions

Stop and report back if:

- The excerpts in "Current state" don't match the live code.
- Any refusal test in `tourPublicLink.test.ts` other than the one named in Step 3 needs changing to pass. That means the change altered what is refused.
- Step 3 seems to need a change to `resolvePublicTour` itself, to the link record, or to the latch (`latchOff`) logic.
- The print test shows pictures in the print copy with `loading="lazy"` and the context approach cannot fix it.

## Maintenance notes

- **For the reviewer (Paul): part C is a small trade.** A link that is switched off, or whose confirmer is removed, can keep being served by one function instance for up to 10 more seconds. A browser can already show it for 60. If that is not acceptable, drop Step 3 and ship A and B alone; they are independent.
- No feature flag: performance fixes with no visible change beyond pictures appearing sooner.
- Not unit-testable here: that lazy pictures actually defer network requests, and that a printed public tour has every picture. A human should open a long tour's public link with DevTools' network tab open (pictures should load as you scroll), then press Print and check the preview shows every picture.
- Deferred: a phone-width picture variant, and retrying one failed picture.
