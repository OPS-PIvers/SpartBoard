# Plan 004: Account deletion stops and can be retried when files weren't deleted

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving on. If
> anything in "STOP conditions" occurs, stop and report; do not improvise. When
> done, update this plan's row in `plans/README.md`, unless a reviewer told you
> they maintain it.
>
> **Drift check (run first)**: `git diff --stat 06edf1874..HEAD -- functions/src/organizationUserDelete.ts functions/src/organizationUserDelete.test.ts docs/adr/0032-code-decisions-functions-src.md`
> If a file changed, compare the excerpts below with the live code; on a
> mismatch in the function, treat it as a STOP condition.

## Status

- **Priority**: P2
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: bug
- **Planned at**: commit `06edf1874`, 2026-12-24
- **Suggested executor**: Sonnet at high

## Why this matters

When a super admin deletes a teacher's account and Cloud Storage has an error,
the function logs it and carries on. The admin is told all data was deleted, the
audit log records the files as deleted, and the member record is removed, so
Delete can't be run again. The teacher's files stay behind with no way to clear
them from the app.

## Current state

`functions/src/organizationUserDelete.ts`, `deleteOrganizationUser`. The order is:
Firestore data, Storage files, admin doc, Auth account, member doc, audit log.
Storage failures are swallowed (`:280-295`):

```ts
try {
  await admin
    .storage()
    .bucket()
    .deleteFiles({ prefix: `users/${uid}/` });
} catch (err) {
  console.error('[deleteOrganizationUser] Storage delete failed', safeErr(err));
}
```

The Auth step already does the right thing, and is the pattern to match (`:302-324`):

```ts
console.error('[deleteOrganizationUser] Auth delete failed', safeErr(err));
throw new HttpsError(
  'internal',
  `Removed ${email}'s data, but their sign-in account could not be deleted. They are still on the roster — run Delete again.`
);
```

The decision behind it, `docs/adr/0032-code-decisions-functions-src.md`
(`org-user-delete-retry`): "Every step above is idempotent, so the honest move is
to keep the member doc — it is the retry anchor — and fail loudly."

`components/admin/Organization/OrganizationPanel.tsx` already shows a thrown
message as "Delete failed: …" and leaves the dialog open.

Convention: **no comments in `.ts`** (`local/no-comments` fails lint).

## Commands you will need

Run from the repo root.

| Purpose                  | Command                                                                | Expected |
| ------------------------ | ---------------------------------------------------------------------- | -------- |
| Install (fresh checkout) | `pnpm run install:all`                                                 | exit 0   |
| Tests                    | `pnpm -C functions exec vitest run src/organizationUserDelete.test.ts` | all pass |
| All checks for the diff  | `pnpm check:changed`                                                   | exit 0   |

## Scope

**In scope**:

- `functions/src/organizationUserDelete.ts`
- `functions/src/organizationUserDelete.test.ts`
- `docs/adr/0032-code-decisions-functions-src.md` (one line)

**Out of scope**:

- The response shape, the admin panel and the dry run.
- `countStorageObjects`, which returns 0 when its scan fails.
- `quiz_sessions`: student work is deliberately kept.

## Git workflow

- Branch `claude/account-delete-storage-retry` from `origin/dev-paul`. PRs target `dev-paul`.
- Commit subject: a short plain sentence, e.g. "Stop account deletion when files can't be deleted".
- Do NOT push, open a PR or deploy unless the operator told you to.

## Steps

### Step 1: Add the failing test

After "keeps the member doc and throws when the Auth delete fails", add a test
with the same setup but `deleteFilesMock.mockRejectedValue(new Error('storage down'))`.
Include `'admins/teacher@orono.k12.mn.us': { roleId: 'building_admin' }` in the
docs. Assert that:

- the call rejects with `{ code: 'internal' }`
- `deleteUserMock` was not called
- `deleted` contains neither the member doc nor the admin doc
- `added` (the audit log) is empty

**Verify**: tests → only the new test fails.

### Step 2: Throw after logging

Inside the Storage `catch`, after the `console.error`, add:

```ts
throw new HttpsError(
  'internal',
  `Removed ${email}'s data, but their files could not be deleted. They are still on the roster — run Delete again.`
);
```

**Verify**: tests → all pass.

### Step 3: Prove a second run finishes

Add a test: `deleteFilesMock` rejects once, then resolves. Call the handler twice
with the same database. The first call rejects; the second returns
`deleted: true` and removes the member doc.

**Verify**: tests → all pass.

### Step 4: Record it

In `docs/adr/0032-code-decisions-functions-src.md`, under
`functions/src/organizationUserDelete.ts`, add: "**org-user-delete-storage**: A
failed Storage delete stops before the admin doc, Auth account and member doc go,
so Delete can be run again. Carrying on would report files as deleted while they
remain, with nothing left to retry from."

**Verify**: `pnpm check:changed` → exit 0.

## Done criteria

- [ ] Tests exit 0 with 2 new tests
- [ ] `pnpm check:changed` exits 0
- [ ] `git status` shows only in-scope files (and `plans/README.md`)

## STOP conditions

- A step before the Storage delete turns out not to be safe to repeat.
- An existing test expects deletion to succeed when Storage fails.
- The fix seems to need a change to the response shape or the admin panel.

## Maintenance notes

- New deletion steps belong before the member doc is removed, and must throw
  rather than log.
- Accounts deleted before this ships may have leftover files. Finding them needs a
  separate read of production Storage and logs with Paul's approval. It isn't part
  of this plan.
