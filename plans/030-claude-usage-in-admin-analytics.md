# Plan 030: Admin Analytics shows who uses the Claude connector and what they make

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report; do not improvise. When done, update the status row for this plan
> in `plans/README.md`, unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**:
> `git diff --stat c3263d47..HEAD -- functions/src/adminAnalyticsCompute.ts functions/src/adminAnalyticsSnapshot.ts functions/src/mcp/activity.ts functions/src/mcp/grants.ts components/admin/Analytics/AnalyticsManager.tsx`
> If any of these changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: LOW (additive and admin-only; a failure drops one section, never the snapshot)
- **Depends on**: none. If plan 028 has landed, include its item type in the label map (Step 4).
- **Category**: direction
- **Planned at**: commit `c3263d47`, 2026-11-28

## Why this matters

Teachers use SpartBoard's Claude connector (a remote MCP server in `functions/src/mcp/`) to have Claude make quizzes, flashcards, boards and other library items. Every change Claude saves is logged per teacher, but the only screen that reads the log is each teacher's own "Connected apps" panel. An admin cannot see how many teachers are connected, who is making things, or which item types get used. The connector's own decision record promised this view ("CC-D15: Admin usage view comes after rollout; the activity log records everything from day one"). After this plan, Admin Settings > Analytics has a Claude tab with those numbers, refreshed on the same schedule as the rest of Analytics.

## Current state

**How Analytics works.** A scheduled function recomputes one snapshot per organization three times a day and the admin page reads the snapshot. Nothing is computed on page load.

- `functions/src/adminAnalyticsSnapshot.ts`: the scheduler (`schedule: '0 5,12,15 * * *'`, `timeZone: 'America/Chicago'`). For each active org it calls `computeAnalyticsForOrg(orgId, …)` and writes the result to `organizations/{orgId}/analytics/snapshot` as `payload`.
- `functions/src/adminAnalyticsCompute.ts` (1060 lines): `computeAnalyticsForOrg` (line 177) builds the payload. `AdminAnalyticsPayload` is declared at lines 46-88.
- `functions/src/adminAnalyticsEndpoint.ts`: returns the snapshot's payload to the page unchanged.
- `components/admin/Analytics/AnalyticsManager.tsx` (2078 lines): the page. `AnalyticsData` (line 98) is the client's copy of the payload type. Tabs are `type AnalyticsTab = 'overview' | 'widgets' | 'ai' | 'users' | 'links';` (line 157).
- `components/admin/Analytics/AiModelSpendPanel.tsx`: the exemplar panel (KPI cards plus a `recharts` bar chart). Match its look.

The payload already has optional sections that are simply left out when their read fails (`adminAnalyticsCompute.ts:59-64` and `:810-826`):

```ts
  widgets: {
    totalInstances: Record<string, number>;
    activeInstances: Record<string, number>;
    usersByType: Record<string, { count: number; emails: string[] }>;
    usage?: Record<string, WidgetUsage>;
  };
```

```ts
  // A bad stamp drops the widget usage table, never the whole snapshot.
  let usage: Record<string, WidgetUsage> | undefined;
  try {
    usage = widgetUsage.build({ ... });
  } catch (err) {
    console.error('[getAdminAnalytics] widget usage failed', {
      ...logContext,
      orgId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
```

and the return spreads it: `...(usage ? { usage } : {})`. **Follow this pattern exactly** for the new section: optional, wrapped in try/catch, no change to `SNAPSHOT_SCHEMA_VERSION`.

Inside `computeAnalyticsForOrg`, the org's members are already loaded: `memberUids` (a `Set<string>`, line 286) and `memberByUid` (used at line 815) map a uid to the member, whose `email` is known.

How the same file streams a whole collection group and keeps only this org's members (`adminAnalyticsCompute.ts:1041-1060`), the read pattern to copy:

```ts
    const stream = db
      .collectionGroup(name)
      .select('createdAt', 'updatedAt')
      .stream() as unknown as AsyncIterable<admin.firestore.QueryDocumentSnapshot>;
    for await (const doc of stream) {
      const owner = doc.ref.parent.parent;
      if (!owner || owner.parent.id !== 'users') continue;
      if (!memberUids.has(owner.id)) continue;
      ...
    }
```

**The data to read.** Both collections are written only by the server.

`users/{uid}/claude_activity/{id}`, one doc per change Claude saved (`functions/src/mcp/activity.ts:90-113`):

```ts
export interface ActivityEntry {
  action: 'create' | 'update' | 'restore';
  itemType: ItemType;
  itemId: string;
  title: string;
  revisionId?: string | null;
}
// stored with: grantId, at (epoch ms), expireAt (Firestore TTL, 30 days)
```

`ItemType` (`activity.ts:8-19`) is `'flashcard_set' | 'folder' | 'quiz' | 'question_bank' | 'video_activity' | 'rubric' | 'activity_wall' | 'mini_app' | 'guided_learning' | 'meeting_notes' | 'board'`.

`users/{uid}/mcp_grants/{gid}`, one doc per Claude connection (`functions/src/mcp/grants.ts:21-34`):

```ts
export interface GrantDoc {
  clientName: string;
  email: string;
  orgId: string | null;
  createdAt: number;
  lastRefreshedAt: number;
  refreshHash: string; // secret material: never read or copy this
  prevRefreshHash: string | null; // secret material: never read or copy this
  rotatedAt: number;
  refreshExpiresAt: number;
  revokedAt: number | null;
  managedIssuer?: string;
}
```

Two facts that shape the design:

- The log holds **changes only** (create, update, restore). Reading and listing are not logged. The panel must say so.
- Log entries expire after 30 days (`LOG_TTL_MS`), so the section covers the last 30 days and no more.

The tab bar in `AnalyticsManager.tsx` is built from a `tabs` array (lines 1820-1837):

```ts
    { id: 'ai', label: 'AI Usage', icon: <WandSparkles className="w-4 h-4" /> },
    { id: 'users', label: 'Users', icon: <School className="w-4 h-4" /> },
    { id: 'links', label: 'Links', icon: <Link2 className="w-4 h-4" /> },
```

and panels render by tab (lines 2050-2054):

```tsx
{
  selectedTab === 'ai' && (
    <div role="tabpanel" id="panel-ai" aria-labelledby="tab-ai">
      <AiPanel data={data} />
    </div>
  );
}
```

Conventions that apply:

- **Comments**: one short line at most. (The analytics files have older long comment blocks; do not add new ones.)
- **On-screen text**: run the `ui-copy` skill before writing any string and use the words in `.claude/rules/ui-copy.md`.
- **Tour anchors**: every new control needs one (`components/CLAUDE.md`). The tab buttons already share the per-field anchor `admin.analytics.tab`; confirm the new tab picks it up from the tab bar's map. This plan adds no other control (no search box, no sort buttons), so it needs no new anchor.
- **Bottom padding**: scroll panels and full pages keep bottom padding; the Analytics page already has `pb-12` on its wrapper.
- **No `useEffect` for derived values**; compute during render or with `useMemo`.
- **Secrets**: select only the grant fields named in Step 1. Never read, log or store `refreshHash` or `prevRefreshHash`.
- **Student data**: none is involved. Do not add item titles to the payload; teachers' item titles can name students.

## Commands you will need

| Purpose                  | Command                                                                                                                                   | Expected on success |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Install                  | `pnpm run install:all`                                                                                                                    | exit 0              |
| Functions tests          | `pnpm -C functions exec vitest run src/adminAnalyticsClaude.test.ts src/adminAnalyticsCompute.test.ts src/adminAnalyticsEndpoint.test.ts` | all pass            |
| Client tests             | `pnpm exec vitest related --run components/admin/Analytics/ClaudeUsagePanel.tsx components/admin/Analytics/AnalyticsManager.tsx`          | all pass            |
| Types (once, at the end) | `pnpm run type-check && pnpm -C functions run type-check`                                                                                 | exit 0              |

Never run `pnpm run validate`, full `pnpm run lint` or full `pnpm run test`. The pre-commit hook lints and formats staged files.

## Scope

**In scope**:

- `functions/src/adminAnalyticsClaude.ts` (create)
- `functions/src/adminAnalyticsClaude.test.ts` (create)
- `functions/src/adminAnalyticsCompute.ts` (payload type, one call, one spread)
- `components/admin/Analytics/ClaudeUsagePanel.tsx` (create)
- `components/admin/Analytics/ClaudeUsagePanel.test.tsx` (create)
- `components/admin/Analytics/AnalyticsManager.tsx` (type, tab, panel)
- generated tour-anchor files, only if a test tells you to regenerate them (see Step 5)
- `plans/README.md` (status row)

**Out of scope** (do NOT touch):

- `functions/src/mcp/**`. This plan reads what the connector already writes. It does not add logging of reads, errors or refusals.
- `functions/src/adminAnalyticsSnapshot.ts` (the schedule stays as it is) and `SNAPSHOT_SCHEMA_VERSION`.
- `firestore.rules` and `firestore.indexes.json`. The reads use the Admin SDK and an unfiltered collection-group stream, which needs no index.
- A history longer than 30 days.
- `changelog.d/`: an admin-only screen gets no teacher release note.

## Git workflow

- Branch from `origin/dev-paul`; the PR targets `dev-paul`, never `main`.
- Commit style from `git log`: `feat(admin): Claude connector usage in Analytics`.
- Do NOT push or open a PR unless the operator instructed it. No flag is needed: this is an admin-only tool, which the repo's flag rule exempts. Say so in the PR description.

## Steps

### Step 1: The summary module

Create `functions/src/adminAnalyticsClaude.ts` with a pure function and a reader.

Types:

```ts
export interface ClaudeUsage {
  windowDays: 30;
  connected: number; // members with a live connection used in the window
  makers: number; // members with at least one change in the window
  changes: number;
  byItemType: Record<string, number>;
  byAction: { create: number; update: number; restore: number };
  days: { date: string; changes: number; users: number }[]; // 30 entries, oldest first
  users: {
    email: string;
    changes: number;
    creates: number;
    lastAt: number;
    connected: boolean;
  }[];
}
```

`summarizeClaudeUsage(input: { now: number; activity: { uid: string; action: string; itemType: string; at: number }[]; grants: { uid: string; createdAt: number; lastRefreshedAt: number; revokedAt: number | null }[]; emailByUid: Map<string, string> }): ClaudeUsage`

Rules:

- The window is `now - 30 days` to `now`. Ignore activity rows outside it or with a non-numeric `at`.
- A member is **connected** when they have at least one grant with `revokedAt == null` and `max(createdAt, lastRefreshedAt)` inside the window.
- `days` has exactly 30 entries, one per calendar day in `America/Chicago`, oldest first, including days with zero. Build the day key with `new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(ms)` (it prints `YYYY-MM-DD`). `users` on a day is the number of distinct members with a change that day.
- Unknown `action` values count toward `changes` but not `byAction`.
- `users` lists every member who is connected or has a change, sorted by `changes` descending then email; cap at 500 rows. Skip a uid with no email in `emailByUid`.

`readClaudeUsage(db, memberUids: Set<string>, emailByUid: Map<string, string>, now: number): Promise<ClaudeUsage>`: stream `db.collectionGroup('claude_activity').select('action', 'itemType', 'at')` and `db.collectionGroup('mcp_grants').select('createdAt', 'lastRefreshedAt', 'revokedAt')`, keeping only docs whose path is `users/{uid}/…` with `uid` in `memberUids` (the owner check from the excerpt above), then call `summarizeClaudeUsage`.

**Verify**: Step 2's tests.

### Step 2: Tests for the summary

Create `functions/src/adminAnalyticsClaude.test.ts` (see "Test plan").

**Verify**: `pnpm -C functions exec vitest run src/adminAnalyticsClaude.test.ts` → all pass.

### Step 3: Add the section to the payload

In `functions/src/adminAnalyticsCompute.ts`:

1. Add `claude?: ClaudeUsage;` to `AdminAnalyticsPayload` (import the type), with a one-line comment that it is omitted when its read fails.
2. In `computeAnalyticsForOrg`, just before the final `return {` (line 839), add a block that copies the widget-usage pattern: `let claude: ClaudeUsage | undefined; try { claude = await readClaudeUsage(db, memberUids, emailByUid, now); } catch (err) { console.error('[getAdminAnalytics] claude usage failed', { ...logContext, orgId, error: … }); }`. Build `emailByUid` from the members already loaded in this function (find where `memberByUid` is built and derive from it; do not re-read members).
3. Spread it into the returned object: `...(claude ? { claude } : {})`.

**Verify**: `pnpm -C functions exec vitest run src/adminAnalyticsCompute.test.ts src/adminAnalyticsEndpoint.test.ts && pnpm -C functions run type-check` → all pass, exit 0.

### Step 4: The panel

Create `components/admin/Analytics/ClaudeUsagePanel.tsx`, a presentational component taking `{ usage: ClaudeUsage | undefined }` (declare the client-side type next to `AnalyticsData`, matching Step 1 field for field).

- When `usage` is undefined: one calm slate box saying Claude usage will show after the next scheduled refresh (style it like the "Analytics not ready yet" box in `AnalyticsManager.tsx`).
- Otherwise:
  - three KPI cards: **Connected** (`connected`), **Made or changed something** (`makers`), **Changes saved** (`changes`), with a shared subtitle "Last 30 days".
  - a bar chart of `days` (changes per day), built like the chart in `AiModelSpendPanel.tsx` with the same colors and tooltip style.
  - "What Claude made": `byItemType` as a sorted list with counts. Map each type to a readable label in one small record in this file (`flashcard_set` → "Flashcard sets", `quiz` → "Quizzes", `question_bank` → "Question banks", `video_activity` → "Video activities", `rubric` → "Rubrics", `activity_wall` → "Activity Walls", `mini_app` → "Mini-apps", `guided_learning` → "Guided Learning", `meeting_notes` → "Meeting notes", `board` → "Boards", `folder` → "Folders"; if `writing_assignment` exists in `ItemType` in `functions/src/mcp/activity.ts`, add "Writing assignments"). An unknown type shows its raw id.
  - a table of `users`: email, changes, new items (`creates`), last change (a date), and "Connected" or "Not connected". No sort buttons and no search box.
  - one line under the heading that the counts are what Claude saved, and that reading or asking questions isn't counted.

Run the `ui-copy` skill on every string above; the labels here are drafts.

**Verify**: Step 6's component test.

### Step 5: The tab

In `components/admin/Analytics/AnalyticsManager.tsx`:

1. Add `claude?: ClaudeUsage;` to `AnalyticsData`.
2. Add `'claude'` to `AnalyticsTab`.
3. Add `{ id: 'claude', label: 'Claude', icon: <Bot className="w-4 h-4" /> }` to `tabs`, after `'ai'` (import `Bot` from `lucide-react`).
4. Render `<ClaudeUsagePanel usage={data.claude} />` inside a `role="tabpanel"` div with `id="panel-claude"` and `aria-labelledby="tab-claude"`, after the `'ai'` panel.

Then run the client tests. If a tour-anchor test fails because the per-field anchor `admin.analytics.tab` gained a value, follow the regenerate command that test's failure message names, and commit the regenerated files. If no test fails, change nothing.

**Verify**: `pnpm exec vitest related --run components/admin/Analytics/AnalyticsManager.tsx` → all pass.

### Step 6: Component test and types

Create `components/admin/Analytics/ClaudeUsagePanel.test.tsx` (see "Test plan"), then run the type checks once.

**Verify**: `pnpm run type-check && pnpm -C functions run type-check` → exit 0.

## Test plan

- `functions/src/adminAnalyticsClaude.test.ts` (new; pure-function tests in the style of `functions/src/adminAnalyticsCompute.test.ts`, with a fixed `NOW`):
  - counts changes, makers and `byAction` inside the window and ignores a row 31 days old.
  - `days` has 30 entries with zeros, oldest first, and a change at 11:30 PM Central lands on that Central day, not the next UTC day.
  - `users` on a day counts distinct members.
  - connected: a live grant refreshed 2 days ago counts; a revoked grant does not; a grant last refreshed 40 days ago does not; two live grants for one member count once.
  - a member who is connected with no changes appears in `users` with `changes: 0`.
  - a uid missing from `emailByUid` is skipped; an unknown `itemType` is counted under its raw id.
- `components/admin/Analytics/ClaudeUsagePanel.test.tsx` (new; model on another small component test in `components/admin/`, for example `components/admin/BetaUsersPanel.test.tsx`):
  - undefined usage shows the "after the next scheduled refresh" message.
  - with data: the three KPI values, a readable item-type label, a raw id for an unknown type, and a user row with "Connected".

## Done criteria

- [ ] `pnpm -C functions exec vitest run src/adminAnalyticsClaude.test.ts src/adminAnalyticsCompute.test.ts src/adminAnalyticsEndpoint.test.ts` exits 0
- [ ] `pnpm exec vitest related --run components/admin/Analytics/ClaudeUsagePanel.tsx components/admin/Analytics/AnalyticsManager.tsx` exits 0
- [ ] `pnpm run type-check && pnpm -C functions run type-check` exit 0
- [ ] `grep -n "refreshHash" functions/src/adminAnalyticsClaude.ts` returns nothing
- [ ] `grep -n "title" functions/src/adminAnalyticsClaude.ts` returns nothing (no item titles in the payload)
- [ ] `git diff --name-only` lists only in-scope files
- [ ] `plans/README.md` status row updated

## STOP conditions

Stop and report back (do not improvise) if:

- The excerpts in "Current state" do not match the code.
- `memberByUid` (or an equivalent uid-to-member map with emails) is not available where Step 3 needs it and getting one would mean re-reading members or restructuring `computeAnalyticsForOrg`.
- The unfiltered collection-group stream is rejected by the emulator or a test with an index error. Do not add an index or a rules change; report it.
- A verification fails twice after a reasonable fix.

## Maintenance notes

- The section appears on the page only after the next scheduled recompute writes a snapshot that includes it; until then the tab shows the "next scheduled refresh" message. On dev, the scheduler can be run by hand from the Cloud console; do not add a manual refresh button (the file's header explains why the old one was removed).
- Each org's recompute streams both collection groups in full and filters by member. With one district that is cheap. If many organizations are added, read the two groups once per run and share them across orgs.
- Deferred, each needing its own decision: logging reads, refusals and errors (today only saved changes are logged, so "tried and failed" is invisible); a trend longer than 30 days (store a small daily count the way widget days are stored by `writeWidgetDay`); per-building breakdowns.
- A reviewer should confirm no secret grant fields and no item titles reach the snapshot, and that a compute failure in this section leaves the rest of Analytics intact.
