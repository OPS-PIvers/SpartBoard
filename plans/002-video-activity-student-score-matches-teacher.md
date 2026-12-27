# Plan 002: Students see the same Video Activity percent as their teacher

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving on. If
> anything in "STOP conditions" occurs, stop and report; do not improvise. When
> done, update this plan's row in `plans/README.md`, unless a reviewer told you
> they maintain it.
>
> **Drift check (run first)**: `git diff --stat 06edf1874..HEAD -- components/videoActivity/VideoActivityStudentApp.tsx tests/components/videoActivity/VideoActivityStudentApp.scoreOnly.test.tsx tests/components/videoActivity/VideoActivityStudentApp.live.test.tsx`
> If a file changed, compare the excerpts below with the live code; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: LOW (display only)
- **Depends on**: none
- **Category**: bug
- **Planned at**: commit `06edf1874`, 2026-12-24
- **Suggested executor**: Sonnet at high

## Why this matters

Teachers can give video questions different points and partial credit. The score
they see and publish uses those points. The student's completion page ignores
them and shows the share of questions answered correctly. A student who misses
only the 4-point question in a 5-point activity sees 50% while the teacher sees
20%.

## Current state

`components/videoActivity/VideoActivityStudentApp.tsx` renders the completion
page. The published score is already loaded (`:822-836`):

```ts
const lastAnsweredAt = Math.max(
  0,
  ...(myResponse?.answers ?? []).map((a) => a.answeredAt ?? 0)
);
const scoreIsStale =
  showScore &&
  !isLive &&
  typeof published.publishedAt === 'number' &&
  lastAnsweredAt > published.publishedAt + 5000;
const withheldScore =
  !scoreIsStale && typeof myResponse?.score === 'number'
    ? myResponse.score
    : null;
```

It's shown only when right/wrong marks are withheld. Otherwise the page
recomputes without points (`:888-898`):

```tsx
{!verdictsWithheld && !scoreIsStale && showScore && correctTotal > 0 && (
  <div …>
    <p className="text-5xl font-black text-brand-blue-primary">
      {Math.round((correct / correctTotal) * 100)}%
    </p>
    <p className="text-slate-500 text-sm font-medium mt-1">
      {correct} of {correctTotal} correct
    </p>
```

Why use `myResponse.score` rather than recompute: publishing writes a
points-aware score with partial credit
(`gradeVideoActivityResponseForPublish` in `utils/studentResultsPublish.ts`),
while the student's public questions (`VideoActivityPublicQuestion`, `types.ts:5257`)
deliberately carry no points or answers. The score is `null` while a short answer
still needs marking.

`scoreIsStale` is always false for a teacher-paced (live) run, so a live run
needs its own check before trusting the published score.

Relevant decision, `docs/adr/0040-code-decisions-utils.md`: scoring "uses
points-aware totals so a 5-point MA question counts more than a 1-point MC", and
a separate student calculation "creates student/gradebook discrepancies".

Convention: **no comments in `.ts`/`.tsx`** (`local/no-comments` fails lint).

## Commands you will need

| Purpose                  | Command                                                                                                                                                               | Expected |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Install (fresh checkout) | `pnpm run install:all`                                                                                                                                                | exit 0   |
| Focused tests            | `pnpm exec vitest run tests/components/videoActivity/VideoActivityStudentApp.scoreOnly.test.tsx tests/components/videoActivity/VideoActivityStudentApp.live.test.tsx` | all pass |
| All checks for the diff  | `pnpm check:changed`                                                                                                                                                  | exit 0   |

## Scope

**In scope**:

- `components/videoActivity/VideoActivityStudentApp.tsx`
- `tests/components/videoActivity/VideoActivityStudentApp.scoreOnly.test.tsx`
- `tests/components/videoActivity/VideoActivityStudentApp.live.test.tsx`

**Out of scope**:

- `VideoActivityPublicQuestion`: don't add points or answers for students to see.
- `utils/videoActivityGrading.ts` and `utils/studentResultsPublish.ts`: correct already.
- Any on-screen wording. "1 of 2 correct" stays under the percent.

## Git workflow

- Branch `claude/va-student-score` from `origin/dev-paul`. PRs target `dev-paul`.
- Commit subject: a short plain sentence, e.g. "Video Activity students see the published score".
- Do NOT push or open a PR unless the operator told you to.

## Steps

### Step 1: Add the failing test

In the `scoreOnly` test file, use the existing `published()` helper. Give the
session two public questions (`q1`, `q2`), one answer right and one wrong, and
`score: 20`. Expect `20%` and `1 of 2 correct`, and expect no `50%`.

**Verify**: focused tests → only the new test fails, showing 50%.

### Step 2: Prefer the published score

After `withheldScore`, add:

```ts
const answeredSincePublish =
  typeof published.publishedAt === 'number' &&
  lastAnsweredAt > published.publishedAt + 5000;
const shownPercent =
  withheldScore !== null && !answeredSincePublish
    ? withheldScore
    : Math.round((correct / correctTotal) * 100);
```

Render `{shownPercent}%` in place of the inline calculation. It's only rendered
when `correctTotal > 0`, so the division is safe there. Change nothing else in
the block; the count stays as the fallback when no score was published.

**Verify**: focused tests → all pass, including the live "scores over asked
questions only" test, which has no published score and still shows 50%.

### Step 3: Finish the tests and run the checks

**Verify**: `pnpm check:changed` → exit 0.

## Test plan

1. Published `score: 20` with 1 of 2 correct shows 20% (Step 1).
2. `score: null` with one marked answer and one `SA` answer that has no
   `isCorrect` still shows the count-based percent and "Your teacher is still
   marking".
3. Live, in the `live` file: an ended run with a published `score: 20` shows 20%.
4. Live: an answer more than 5 seconds after `scorePublishedAt` falls back to the
   count.

## Done criteria

- [ ] Focused tests exit 0 with the 4 cases above
- [ ] `pnpm check:changed` exits 0
- [ ] `grep -c "shownPercent" components/videoActivity/VideoActivityStudentApp.tsx` prints 2
- [ ] `git status` shows only in-scope files (and `plans/README.md`)

## STOP conditions

- `myResponse.score` turns out to be something other than a 0-100 percent.
- An existing test expects a count-based percent alongside a different published score.
- The fix seems to need points or answer keys on the student's questions.

## Maintenance notes

- If students later get a question-by-question breakdown, its points must come
  from the published grade, not from a second calculation on this page.
- While a short answer waits for marking, the percent is still the count-based
  one. That's existing behaviour and deliberately unchanged.
