# Plan 027: The extension's Tours tab never hangs, every error offers a next step, and View steps then Start downloads pictures once

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report; do not improvise. When done, update the status row for this plan
> in `plans/README.md`, unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat 8351f7ae..HEAD -- extension/src/serviceWorker.ts extension/src/tourList.ts extension/src/spartboardApi.ts extension/src/sidepanel`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: LOW
- **Depends on**: none
- **Category**: bug
- **Planned at**: commit `8351f7ae`, 2026-11-28

## Why this matters

Staff play web tours from the Chrome extension's side panel (the Tours tab). Five things go wrong there today:

1. The panel's calls to SpartBoard have no timeout. On a stalled school connection the tab shows "Loading tours..." forever, and one stuck Start disables every Start button until the panel is reopened.
2. Just opening the panel can pop Chrome's Google sign-in prompt, because opening always refreshes the list interactively. The Focus tab in the same file follows the opposite rule ("Only a button press may show Chrome's sign-in prompt").
3. Only the "offline" error has a button. "Signed out" and "needs a newer extension" are dead ends, although the worker can already sign in and already has an update check.
4. A personal Chrome profile is told "Sign in to Chrome with your Orono account", which is the wrong advice: the person is signed in, to the wrong profile.
5. Pressing a tour's row (View steps) and then Start downloads every picture twice. Each download can be up to 8 MB of base64.

## Current state

Files (all under `extension/src/`):

- `serviceWorker.ts` — the MV3 worker; answers the panel's messages.
- `spartboardApi.ts` — `callSpartBoard` and the `ApiFailure` type.
- `tourList.ts` — the panel/worker message types and `parseTourPanelMessage`.
- `tourListWorker.ts` — `createTourListWorker().refresh(interactive)`.
- `updateCheck.ts` — `createUpdateCheck`, returns `'available' | 'none' | 'throttled'`.
- `sidepanel/PanelShell.tsx` — loads the list when the panel opens.
- `sidepanel/ToursTab.tsx` — the list and its error state.
- `sidepanel/TourStepsPane.tsx` — the steps of one tour.
- `sidepanel/failureText.ts` — the error wording.
- Tests beside them: `tourList.test.ts`, `tourListWorker.test.ts`, `spartboardApi.test.ts`, `sidepanel/ToursTab.test.tsx`, `sidepanel/TourStepsPane.test.tsx`.

`serviceWorker.ts:86-91` (no timeout) and `:400-405` (Focus has one):

```ts
const api: ApiDeps = {
  base: __SPART_FUNCTIONS__,
  ...chromeTokens,
  fetch: (input, init) => fetch(input, init),
  online: () => navigator.onLine,
};
```

```ts
// Focus calls run one at a time, so a stalled connection must not hold the queue.
const focusApi: ApiDeps = {
  ...api,
  fetch: (input, init) =>
    fetch(input, { ...init, signal: AbortSignal.timeout(15_000) }),
};
```

In `callSpartBoard` (`spartboardApi.ts:74-87`) a rejected `fetch`, including an aborted one, returns `{ ok: false, why: 'offline' }`.

`serviceWorker.ts:126-145` (Start loads the tour):

```ts
// Interactive, since a click started it and Chrome may need to ask once.
const loaded = await callSpartBoard(
  api,
  'webTourLoadV1',
  { setId, protocol: EXTENSION_PROTOCOL_VERSION },
  true
);
if (!loaded.ok) return loaded;
const opened = openedTour(setId, loaded.value);
```

`serviceWorker.ts:565-598` (the panel handler):

```ts
chrome.runtime.onMessage.addListener((message: unknown, sender, reply) => {
  if (sender.id !== chrome.runtime.id || sender.tab) return false;
  const msg = parseTourPanelMessage(message);
  if (!msg) return false;
  const answer = async (): Promise<
    TourListReply | TourStartReply | TourStepsReply
  > => {
    if ((await getChromeProfile()) !== 'staff')
      return { ok: false, why: 'signed-out' };
    if (msg.type === 'tours/steps') {
      // Interactive, since a click asked for it and Chrome may need to ask once.
      const loaded = await callSpartBoard(
        api,
        'webTourLoadV1',
        { setId: msg.setId, link: true, protocol: EXTENSION_PROTOCOL_VERSION },
        true
      );
      if (!loaded.ok) return loaded;
      const tour = panelStepsOf(loaded.value);
      return tour ? { ok: true, tour } : { ok: false, why: 'not-found' };
    }
    if (msg.type === 'tours/list') {
      const cached = msg.refresh ? undefined : await loadList();
      return cached ? { ok: true, list: cached } : tourList.refresh(true);
    }
```

`getChromeProfile()` (`profile.ts`) returns `'staff'`, `'other'` (signed in, not a district address) or `'none'`.

The server's `webTourLoadV1` returns the same tour with or without `link: true`; `link: true` only adds a `link` field (`functions/src/webTourExtension.ts:654-662`). So a reply fetched for View steps is usable for Start.

`serviceWorker.ts:447-451` (the update check, built inline inside the options of another call):

```ts
  checkForUpdate: createUpdateCheck({
    requestUpdateCheck: () => chrome.runtime.requestUpdateCheck(),
    reload: () => chrome.runtime.reload(),
    later: (fn) => setTimeout(fn, 500),
  }),
```

`tourList.ts:104-108`:

```ts
export type TourPanelMessage =
  | { type: 'tours/list'; refresh: boolean }
  | { type: 'tours/start'; setId: string; tabId: number | null }
  | { type: 'tours/steps'; setId: string };
```

`sidepanel/PanelShell.tsx:72-80` (opening the panel):

```tsx
  useEffect(() => {
    // The cached list shows at once; opening the panel also refreshes it (H6).
    void send<TourListReply>({ type: 'tours/list', refresh: false }).then(
      (r) => {
        if (r?.ok) setReply(r);
        loadList(true);
      },
      () => loadList(true)
    );
```

`loadList(refresh)` (`PanelShell.tsx:57-70`) sends `{ type: 'tours/list', refresh }`. The Try again button calls `loadList(true)` through `onRetry` (`PanelShell.tsx:143-145`).

`sidepanel/ToursTab.tsx:125-140` (the error state):

```tsx
if (!reply.ok) {
  return (
    <div className="flex flex-col items-start gap-2">
      <p className="text-slate-700">{FAILURE_TEXT[reply.why]}</p>
      {reply.why === 'offline' && (
        <button
          type="button"
          className={`${secondaryBtn} inline-flex items-center gap-1.5`}
          onClick={onRetry}
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Try again
        </button>
      )}
    </div>
  );
}
```

`sidepanel/failureText.ts` (whole file):

```ts
export const FAILURE_TEXT: Record<ApiFailure, string> = {
  'signed-out': 'Sign in to Chrome with your Orono account to see tours.',
  'no-access': "Web tours aren't available for your account yet.",
  'not-set-up': "Web tours aren't set up yet.",
  'not-found': 'That tour is no longer published.',
  offline: "Tours couldn't load. Check your connection and try again.",
  'needs-update':
    'This tour needs a newer version of the SpartBoard extension. It updates on its own within a few hours, or close and reopen Chrome to get it now.',
};
```

The side panel's strings are plain English literals in the components (not `t(...)`); keep that convention here. The side panel has no tour anchors (`tourAttr`) and needs none.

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

- Branch from `origin/dev-paul`: `git fetch origin dev-paul && git checkout -b improve/027-side-panel-tours-timeouts-and-error-actions origin/dev-paul`.
- Commit messages are one plain sentence saying what changed, for example `Fix board save race and make cross-board saves atomic`.
- The PR targets **`dev-paul`**, never `main`. Do not push or open a PR unless the person who gave you this plan told you to.
- Delete this plan file in the PR that finishes it and set its row in `plans/README.md` to DONE.

## Scope

**In scope**:

- `extension/src/serviceWorker.ts`
- `extension/src/spartboardApi.ts` (the `ApiFailure` union only)
- `extension/src/tourList.ts`, `extension/src/tourList.test.ts`
- `extension/src/sidepanel/PanelShell.tsx`, `ToursTab.tsx`, `ToursTab.test.tsx`, `TourStepsPane.tsx`, `TourStepsPane.test.tsx`, `failureText.ts`
- `extension/src/tourLoadCache.ts` and `extension/src/tourLoadCache.test.ts` (create)
- `extension/manifest.json` (version bump only)

**Out of scope**:

- `extension/src/playback/**` and `extension/src/overlay/**`.
- `extension/src/focus/**` and `sidepanel/FocusTab.tsx`.
- `functions/**`. No server change is needed.
- Translating the side panel (plan 031).
- The 6-hour alarm refresh (`tourList.refresh()` with no argument) stays as it is.

## Steps

### Step 1: Give tour calls a timeout

In `serviceWorker.ts`, change `api.fetch` to add `signal: AbortSignal.timeout(45_000)`, written the way `focusApi` does it. 45 seconds, not 15, because `webTourLoadV1` carries pictures. `focusApi` spreads `api` and overrides `fetch`, so it keeps its own 15 seconds.

**Verify**: `grep -n "AbortSignal.timeout" extension/src/serviceWorker.ts` → two matches (45_000 and 15_000).

### Step 2: Opening the panel lists quietly; only a button may prompt

- In `tourList.ts`, add an optional field to the list message: `{ type: 'tours/list'; refresh: boolean; ask?: boolean }`. In `parseTourPanelMessage`, accept `ask` only when it is a boolean, and return `ask: msg.ask === true`.
- In `serviceWorker.ts`, change `tourList.refresh(true)` in the `tours/list` branch to `tourList.refresh(msg.ask === true)`.
- In `PanelShell.tsx`, give `loadList` a second parameter `ask = false` and send it. The open effect keeps calling `loadList(true)` (quiet). The `onRetry` handler calls `loadList(true, true)`.

**Verify**: `grep -n "ask" extension/src/tourList.ts extension/src/serviceWorker.ts extension/src/sidepanel/PanelShell.tsx` → matches in all three files.

### Step 3: Tell the wrong profile apart from signed out

- In `spartboardApi.ts`, add `| 'wrong-profile'` to `ApiFailure` with a one-line comment: `/** Chrome is signed in, but not with a district account. */`.
- In `serviceWorker.ts`, in the Tours handler only, replace the profile check with: read `const profile = await getChromeProfile();` then return `{ ok: false, why: 'wrong-profile' }` for `'other'` and `{ ok: false, why: 'signed-out' }` for `'none'`. Leave the Focus handler's check alone.
- In `failureText.ts`, add: `'wrong-profile': 'Tours play only in a Chrome profile signed in with your Orono staff account. Switch profiles and open this panel again.'`
- `Record<ApiFailure, string>` makes TypeScript list every other place that needs the new key. Fix each one the compiler reports inside the in-scope files. If it reports a file outside the scope list, STOP.

**Verify**: `pnpm -C extension run type-check` → exit 0.

### Step 4: Give "signed out" and "needs update" a button

In `ToursTab.tsx`'s error state (excerpt above):

- `offline`: unchanged.
- `signed-out`: a button "Sign in" that calls `onRetry` (which now asks, from Step 2). Use the same `secondaryBtn` classes; no icon needed.
- `needs-update`: a button "Update now". Add a message type `{ type: 'tours/update' }` to `TourPanelMessage` and `parseTourPanelMessage`. In `serviceWorker.ts`, hoist the inline `createUpdateCheck({...})` shown above into `const checkForUpdate = createUpdateCheck({...});` above its current use, pass `checkForUpdate` where it was, and answer `tours/update` with `{ status: await checkForUpdate() }`. Answer it **before** the profile check, so any profile can update. Widen the handler's reply type to include `{ status: ExtensionUpdateStatus }` (import the type from `@/components/tours/web/extensionProtocol`, as `updateCheck.ts` does).
  - In the panel, after pressing: `'available'` → show "Updating..." (the extension reloads itself and the panel closes); `'none'` → show "Already up to date."; `'throttled'` or no reply → show "Try again in a few minutes." Keep this in local component state.
- Apply the same three buttons in `TourStepsPane.tsx` where it renders `STEPS_FAILURE_TEXT[reply.why]` (around line 154): it already has a Try again for `offline` that bumps `attempt`; "Sign in" should do the same bump (the steps call is already interactive).

To avoid writing the buttons twice, put them in one small component in `failureText.ts`'s folder, for example `sidepanel/FailureActions.tsx` (create; add it to your scope report), taking `why`, `onRetry` and nothing else.

**Verify**: `grep -n "Update now\|Sign in" extension/src/sidepanel/*.tsx | grep -v test` → at least one match for each phrase.

### Step 5: Reuse the tour loaded for View steps when Start is pressed

Create `extension/src/tourLoadCache.ts`: a tiny in-memory cache.

```ts
/** Keeps the last tour loads briefly, so View steps then Start fetches pictures once. */
export function createTourLoadCache(
  now: () => number,
  ttlMs = 120_000,
  max = 3
) {
  const kept = new Map<string, { at: number; value: unknown }>();
  return {
    get(setId: string): unknown {
      const hit = kept.get(setId);
      if (!hit) return undefined;
      if (now() - hit.at > ttlMs) {
        kept.delete(setId);
        return undefined;
      }
      return hit.value;
    },
    put(setId: string, value: unknown) {
      kept.delete(setId);
      kept.set(setId, { at: now(), value });
      while (kept.size > max) kept.delete(kept.keys().next().value as string);
    },
  };
}
```

In `serviceWorker.ts`:

- Create one instance: `const tourLoads = createTourLoadCache(() => Date.now());`
- In the `tours/steps` branch: on a successful load, `tourLoads.put(msg.setId, loaded.value)`. Before calling the server, if `tourLoads.get(msg.setId)` is defined, use it instead of calling.
- In `openPublished` (the Start path): if `tourLoads.get(setId)` is defined, use it as the loaded value and skip `callSpartBoard`; otherwise call as today and `put` the result.

It is memory only on purpose: the worker is stopped by Chrome when idle, which simply empties it. Do not write tours into `chrome.storage`.

**Verify**: `pnpm exec vitest related --run extension/src/tourLoadCache.ts` → passes (after you add its test).

### Step 6: Raise the extension version

Raise `"version"` in `extension/manifest.json` by one patch step.

**Verify**: `git diff origin/dev-paul -- extension/manifest.json | grep '^+.*"version"'` → one line.

## Test plan

- `extension/src/tourLoadCache.test.ts` (new): a put is returned by get; an entry older than the TTL is not; the fourth put evicts the oldest.
- `extension/src/tourList.test.ts`: `parseTourPanelMessage` accepts `{type:'tours/list',refresh:true,ask:true}`, treats a non-boolean `ask` as invalid or false (match how the file tests other bad fields), and accepts `{type:'tours/update'}`.
- `extension/src/sidepanel/ToursTab.test.tsx`, following its existing error-state tests: `signed-out` shows a "Sign in" button that calls `onRetry`; `wrong-profile` shows its text and no button; `needs-update` shows "Update now", and after the mocked `chrome.runtime.sendMessage` answers `{status:'none'}` the text "Already up to date." shows.
- `extension/src/sidepanel/TourStepsPane.test.tsx`: `signed-out` shows "Sign in".

**Verify**: `pnpm exec vitest related --run extension/src/tourList.ts extension/src/tourLoadCache.ts extension/src/sidepanel/ToursTab.tsx extension/src/sidepanel/TourStepsPane.tsx extension/src/spartboardApi.ts` → all pass.

## Done criteria

ALL must hold:

- [ ] The vitest command above exits 0.
- [ ] `pnpm -C extension run type-check` exits 0.
- [ ] `grep -n "tourList.refresh(true)" extension/src/serviceWorker.ts` returns no matches.
- [ ] `extension/manifest.json` version is higher than on `origin/dev-paul`.
- [ ] `git status --short` lists only in-scope files (plus `sidepanel/FailureActions.tsx` if you created it, this plan file and `plans/README.md`).

## STOP conditions

Stop and report back if:

- The excerpts in "Current state" don't match the live code.
- Adding `'wrong-profile'` to `ApiFailure` makes the compiler report a file outside the in-scope list (for example a Focus or Send file with its own `Record<ApiFailure, ...>`).
- `serviceWorker.ts` has no unit test harness for the panel handler and a step seems to need one. Do not invent one; cover the logic through the pure modules and report what was left untested.
- A step's verification fails twice after a reasonable fix attempt.

## Maintenance notes

- Bug fixes only: no feature flag. The extension still goes through Chrome Web Store review after the next `main` release, so installs get this days later.
- A human should check on a real Chrome profile: open the panel with an expired sign-in (no prompt should appear until Sign in is pressed), and press a tour row then Start with DevTools' network tab open on the service worker (one `webTourLoadV1` call, not two).
- The 2-minute cache means a tour republished in that window plays its previous version once. Acceptable; do not lengthen the TTL.
- Deferred: showing the server's own refusal `message`, and Start replacing a tab that is already on the start page (it navigates today; see `controller.ts` `startNow`).
