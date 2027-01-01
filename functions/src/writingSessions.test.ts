/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument -- in-memory store rows. */
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('./functionsInit', () => ({}));
vi.mock('./firebaseAdmin', () => ({ firestore: () => ({}) }));
vi.mock('firebase-admin/firestore', async () => {
  const fakes = await import('./writingTestFakes');
  return {
    FieldValue: {
      delete: () => fakes.DELETE,
      serverTimestamp: () => fakes.SERVER_TS,
    },
  };
});

import { fakeFirestore } from './writingTestFakes';
import {
  deleteWritingSessionData,
  handleAssignWriting,
  handleDeleteWritingSession,
  handleEndWritingSession,
  handleUpdateWritingSession,
  sessionSettings,
  snapshotLibraryItem,
} from './writingSessions';
import { uidForRef } from './studentTargetDirectory';

const store = new Map<string, any>();
const db = fakeFirestore(store);
const teacher = { uid: 't1', staff: true, email: 't@school.org' };
const ITEM = 'users/t1/writing_assignments/w1';
const rubric = { id: 'r1', title: 'R', criteria: [] };

beforeEach(() => {
  store.clear();
  store.set('feature_permissions/writing', {
    widgetType: 'writing',
    enabled: true,
    accessLevel: 'public',
  });
  store.set(ITEM, {
    id: 'w1',
    title: 'Narrative',
    prompt: '<p>Write.</p>',
    stimuli: [{ id: 's', kind: 'text' }],
    minWords: 100,
    maxWords: 500,
    enforceWordLimit: true,
    grading: { mode: 'rubric', rubricId: 'r1', rubricSnapshot: rubric },
    folderId: 'f1',
    order: 3,
  });
});

const assign = (data: object, caller: any = teacher) =>
  handleAssignWriting(db, caller, { itemId: 'w1', ...data }, 1_000, () => 'S1');

describe('assignWritingV1', () => {
  it('snapshots the item and the settings onto the session and the record', async () => {
    await expect(
      assign({
        classIds: ['c1', 'c2'],
        periodNames: ['P1'],
        rosterIds: ['r1'],
        dueAt: 9_000,
        dueAtByClassId: { c2: 9_500, bad: 'x' },
        timeLimitMinutes: 40,
      })
    ).resolves.toEqual({ sessionId: 'S1' });
    const session = store.get('writing_assignment_sessions/S1');
    expect(session).toMatchObject({
      id: 'S1',
      teacherUid: 't1',
      itemId: 'w1',
      title: 'Narrative',
      prompt: '<p>Write.</p>',
      minWords: 100,
      maxWords: 500,
      enforceWordLimit: true,
      grading: { mode: 'rubric', rubricId: 'r1', rubricSnapshot: rubric },
      allowPaste: false,
      recordingNotice: true,
      studentCanViewRecord: false,
      spellCheck: true,
      timeLimitMinutes: 40,
      tabWarningsEnabled: true,
      classIds: ['c1', 'c2'],
      classId: 'c1',
      status: 'active',
      dueAt: 9_000,
      dueAtByClassId: { c2: 9_500 },
      workKind: 'work',
    });
    expect(session.folderId).toBeUndefined();
    expect(store.get('users/t1/writing_assignment_records/S1')).toMatchObject({
      sessionId: 'S1',
      title: 'Narrative',
      timeLimitMinutes: 40,
      classIds: ['c1', 'c2'],
    });
  });

  it("stamps a district outside Orono on the session and leaves Orono's unstamped", async () => {
    await assign({ classIds: ['c1'] });
    expect(store.get('writing_assignment_sessions/S1')).not.toHaveProperty(
      'orgId'
    );
    for (const path of [...store.keys()])
      if (path.endsWith('/S1')) store.delete(path);
    await assign({ classIds: ['c1'] }, { ...teacher, orgId: 'lakeview' });
    expect(store.get('writing_assignment_sessions/S1')).toMatchObject({
      orgId: 'lakeview',
    });
  });

  const targets = {
    classIds: ['c1', 'schoology:9'],
    dueAtByClassId: { c1: 9_500 },
    periodAccess: { c1: { state: 'open' } },
  };

  it('writes Orono class ids as they came', async () => {
    await assign(targets);
    const session = store.get('writing_assignment_sessions/S1');
    expect(session).toMatchObject({
      classIds: ['c1', 'schoology:9'],
      classId: 'c1',
      dueAtByClassId: { c1: 9_500 },
    });
    expect(Object.keys(session.periodAccess)).toEqual(['c1']);
  });

  it('qualifies class ids and class keys outside Orono, new or edited', async () => {
    await assign(targets, { ...teacher, orgId: 'lakev' });
    const session = store.get('writing_assignment_sessions/S1');
    expect(session).toMatchObject({
      classIds: ['lakev:c1', 'schoology:9'],
      classId: 'lakev:c1',
      dueAtByClassId: { 'lakev:c1': 9_500 },
    });
    expect(Object.keys(session.periodAccess)).toEqual(['lakev:c1']);
    await handleUpdateWritingSession(
      db,
      teacher,
      { sessionId: 'S1', window: { dueAtByClassId: { c1: 9_900 } } },
      2_000
    );
    expect(store.get('writing_assignment_sessions/S1').dueAtByClassId).toEqual({
      'lakev:c1': 9_900,
    });
  });

  it('refuses a class id when the district is unknown and writes nothing', async () => {
    const caller = { ...teacher, orgUnknown: true };
    await expect(assign(targets, caller)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(store.has('writing_assignment_sessions/S1')).toBe(false);
    await assign({ classIds: ['schoology:9'] }, caller);
    expect(store.has('writing_assignment_sessions/S1')).toBe(true);
  });

  it('keeps scoring-guide example responses off the student-readable session and on the teacher record', async () => {
    const guide = {
      id: 'r2',
      title: 'Guide',
      criteria: [
        {
          id: 'thesis',
          name: 'Thesis',
          description: 'Defensible claim',
          levels: [{ id: 'l0', label: 'Not earned', points: 0 }],
          guide: { examples: ['  SECRET model answer  ', ''] },
        },
        { id: 'plain', name: 'Plain', levels: [] },
      ],
    };
    store.set(ITEM, {
      ...store.get(ITEM),
      grading: { mode: 'rubric', rubricId: 'r2', rubricSnapshot: guide },
    });
    await assign({ classIds: ['c1'] });
    const session = store.get('writing_assignment_sessions/S1');
    expect(JSON.stringify(session)).not.toContain('SECRET');
    expect(session.grading.rubricSnapshot.criteria[0]).toEqual({
      ...guide.criteria[0],
      guide: {},
    });
    expect(session.grading.rubricSnapshot.criteria[1]).toEqual(
      guide.criteria[1]
    );
    expect(
      store.get('users/t1/writing_assignment_records/S1').rubricExamples
    ).toEqual({ thesis: ['SECRET model answer'] });
  });

  it('writes no rubricExamples when the rubric has none', async () => {
    await assign({});
    expect(
      store.get('users/t1/writing_assignment_records/S1')
    ).not.toHaveProperty('rubricExamples');
  });

  it('refuses a non-teacher and a missing item', async () => {
    await expect(assign({}, { uid: 's', staff: false })).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(assign({ itemId: 'nope' })).rejects.toMatchObject({
      code: 'not-found',
    });
    await expect(assign({}, null)).rejects.toMatchObject({
      code: 'unauthenticated',
    });
  });

  it('refuses a teacher the Writing widget is not granted to, as the client gate does', async () => {
    store.set('feature_permissions/writing', {
      enabled: true,
      accessLevel: 'beta',
      betaUsers: ['other@school.org'],
    });
    await expect(assign({})).rejects.toMatchObject({
      code: 'permission-denied',
    });
    store.delete('feature_permissions/writing');
    await expect(assign({})).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(store.has('writing_assignment_sessions/S1')).toBe(false);
    store.set('admins/t@school.org', {});
    await expect(assign({})).resolves.toEqual({ sessionId: 'S1' });
  });

  it('refuses everyone, admins too, while the widget is disabled', async () => {
    store.set('admins/t@school.org', {});
    store.set('feature_permissions/writing', {
      enabled: false,
      accessLevel: 'public',
    });
    await expect(assign({})).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });

  it('refuses a class missing from the teacher verified list and writes nothing', async () => {
    store.set('verified_classes/t1', { ids: ['c1'], classlinkAt: 1 });
    await expect(assign({ classIds: ['c1', 'c2'] })).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(store.has('writing_assignment_sessions/S1')).toBe(false);
    await expect(assign({ classIds: ['c1'] })).resolves.toEqual({
      sessionId: 'S1',
    });
  });

  it('allows one unlisted LMS class in first place before enforce, as the rule does', async () => {
    store.set('verified_classes/t1', { ids: ['c1'], classlinkAt: 1 });
    await expect(
      assign({ classIds: ['c1', 'schoology:5'] })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(assign({ classIds: ['schoology:5', 'c1'] })).resolves.toEqual({
      sessionId: 'S1',
    });
  });
});

describe('sessionSettings', () => {
  it('defaults: paste off, notice on, record hidden, spell check on, no limit', () => {
    expect(sessionSettings({})).toEqual({
      allowPaste: false,
      recordingNotice: true,
      studentCanViewRecord: false,
      spellCheck: true,
      tabWarningsEnabled: true,
    });
  });
  it('keeps read aloud only when the teacher turned it on', () => {
    expect(sessionSettings({ readAloudAll: true }).readAloudAll).toBe(true);
    expect(sessionSettings({ readAloudAll: 'yes' })).not.toHaveProperty(
      'readAloudAll'
    );
  });
  it('clamps the time limit and the away limit', () => {
    expect(
      sessionSettings({
        timeLimitMinutes: 10_000,
        tabAwayLimitSeconds: 1,
        focusLevel: 'lock',
        blockPrint: true,
      })
    ).toMatchObject({
      timeLimitMinutes: 600,
      tabAwayLimitSeconds: 5,
      focusLevel: 'lock',
      blockPrint: true,
    });
  });
});

describe('snapshotLibraryItem', () => {
  it('falls back to ungraded on a malformed grading', () => {
    expect(
      snapshotLibraryItem({ grading: { mode: 'points' } }).grading
    ).toEqual({ mode: 'ungraded' });
    expect(
      snapshotLibraryItem({
        grading: { mode: 'rubric', rubricId: 'r', rubricSnapshot: null },
      }).grading
    ).toEqual({ mode: 'ungraded' });
  });

  it('strips malformed example lists too', () => {
    const snap = snapshotLibraryItem({
      grading: {
        mode: 'rubric',
        rubricId: 'r',
        rubricSnapshot: {
          criteria: [{ id: 'a', guide: { examples: 'SECRET' } }, null],
        },
      },
    });
    expect(JSON.stringify(snap)).not.toContain('SECRET');
    expect(snap.grading).toEqual({
      mode: 'rubric',
      rubricId: 'r',
      rubricSnapshot: { criteria: [{ id: 'a', guide: {} }] },
    });
  });
});

describe('delete and cleanup', () => {
  beforeEach(async () => {
    await assign({ classIds: ['c1'] });
    const r = 'writing_assignment_sessions/S1/responses/u1';
    store.set(r, { status: 'draft' });
    store.set(`${r}/log/0`, { log: 'x', closed: true });
    store.set(`${r}/drafts/1`, { html: 'x' });
  });

  it('only the owner deletes; the session and record go', async () => {
    await expect(
      handleDeleteWritingSession(
        db,
        { uid: 't2', staff: true },
        { sessionId: 'S1' }
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      handleDeleteWritingSession(db, teacher, { sessionId: 'S1' })
    ).resolves.toEqual({ deleted: true });
    expect(store.has('writing_assignment_sessions/S1')).toBe(false);
    expect(store.has('users/t1/writing_assignment_records/S1')).toBe(false);
  });

  it('only the owner ends; the session and record move to ended once', async () => {
    await expect(
      handleEndWritingSession(
        db,
        { uid: 't2', staff: true },
        { sessionId: 'S1' },
        5
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      handleEndWritingSession(db, teacher, { sessionId: 'S1' }, 5)
    ).resolves.toEqual({ ended: true });
    expect(store.get('writing_assignment_sessions/S1')).toMatchObject({
      status: 'ended',
      endedAt: 5,
    });
    expect(store.get('users/t1/writing_assignment_records/S1')).toMatchObject({
      status: 'ended',
      endedAt: 5,
      title: 'Narrative',
    });
    await expect(
      handleEndWritingSession(db, teacher, { sessionId: 'S1' }, 6)
    ).resolves.toEqual({ ended: false });
  });

  it('the trigger removes responses, frozen copies and log chunks (D21)', async () => {
    await deleteWritingSessionData(db, 'S1');
    expect([...store.keys()].filter((k) => k.includes('/responses/'))).toEqual(
      []
    );
  });
});

describe('Manual assign and updateWritingSessionV1', () => {
  const SESSION = 'writing_assignment_sessions/S1';
  const RECORD = 'users/t1/writing_assignment_records/S1';
  const gate = {
    c1: {
      state: 'paused',
      openAt: null,
      closeAt: 9_000,
      bellPeriodId: null,
      verified: true,
      label: 'P1',
      rosterId: 'r1',
    },
  };
  const update = (data: object, caller: any = teacher) =>
    handleUpdateWritingSession(db, caller, { sessionId: 'S1', ...data }, 7);

  beforeEach(async () => {
    await assign({
      classIds: ['c1'],
      accessMode: 'assessment',
      periodAccess: { ...gate, 'bad/key': gate.c1, c2: { state: 'nope' } },
      dueLocks: true,
      dueAt: 9_000,
    });
  });

  it('stores the paused class gate on the session and the record', () => {
    for (const path of [SESSION, RECORD])
      expect(store.get(path)).toMatchObject({
        accessMode: 'assessment',
        periodAccess: gate,
        dueLocks: true,
      });
    expect(Object.keys(store.get(SESSION).periodAccess)).toEqual(['c1']);
  });

  it('starts and pauses a class on both docs, ignoring unknown classes and fields', async () => {
    await expect(
      update({
        periodAccess: {
          c1: { state: 'open', openAt: null, closeAt: 8_000, label: 'hacked' },
          c9: { state: 'open' },
        },
      })
    ).resolves.toEqual({ updated: true, assignedTab: true });
    for (const path of [SESSION, RECORD]) {
      expect(store.get(path).periodAccess.c1).toMatchObject({
        state: 'open',
        closeAt: 8_000,
        label: 'P1',
      });
      expect(store.get(path).periodAccess.c9).toBeUndefined();
    }
  });

  it('closes and reopens a class with its closedAt mark on both docs', async () => {
    await update({
      periodAccess: {
        c1: { state: 'closed', closedAt: 5_000, pausedAt: 5_000 },
      },
    });
    for (const path of [SESSION, RECORD])
      expect(store.get(path).periodAccess.c1).toMatchObject({
        state: 'closed',
        closedAt: 5_000,
      });
    await update({ periodAccess: { c1: { state: 'open', closedAt: null } } });
    for (const path of [SESSION, RECORD])
      expect(store.get(path).periodAccess.c1).toMatchObject({
        state: 'open',
        closedAt: null,
      });
  });

  it('moves the class dues that shared the old due time', async () => {
    store.delete(SESSION);
    store.delete(RECORD);
    await assign({
      classIds: ['c1', 'c2', 'c3'],
      dueAt: 9_000_000,
      dueAtByClassId: { c1: 9_000_000, c2: 9_000_000, c3: 5_000_000 },
    });
    await update({ window: { dueAt: 12_000_000 } });
    for (const path of [SESSION, RECORD])
      expect(store.get(path)).toMatchObject({
        dueAt: 12_000_000,
        dueAtByClassId: { c1: 12_000_000, c2: 12_000_000, c3: 5_000_000 },
      });
    await update({ window: { dueAt: null } });
    expect(store.get(SESSION).dueAtByClassId).toEqual({ c3: 5_000_000 });
  });

  it('moves every class due when each class had its own', async () => {
    store.delete(SESSION);
    store.delete(RECORD);
    await assign({
      classIds: ['c1', 'c2', 'c3'],
      dueAt: 9_000_000,
      dueAtByClassId: { c1: 5_000_000, c2: 7_000_000, c3: 9_000_000 },
    });
    await update({ window: { dueAt: 12_000_000 } });
    expect(store.get(SESSION).dueAtByClassId).toEqual({
      c1: 12_000_000,
      c2: 12_000_000,
      c3: 12_000_000,
    });
  });

  it('takes the class dues it is sent over moving them itself', async () => {
    store.delete(SESSION);
    store.delete(RECORD);
    await assign({
      classIds: ['c1', 'c2'],
      dueAt: 9_000_000,
      dueAtByClassId: { c1: 9_000_000, c2: 9_000_000 },
    });
    await update({
      window: {
        dueAt: 12_000_000,
        dueAtByClassId: { c1: 9_000_000, c2: 12_000_000 },
      },
    });
    for (const path of [SESSION, RECORD])
      expect(store.get(path).dueAtByClassId).toEqual({
        c1: 9_000_000,
        c2: 12_000_000,
      });
  });

  it('drops a class due for a class the assignment does not have', async () => {
    store.delete(SESSION);
    store.delete(RECORD);
    await assign({
      classIds: ['c1', 'c2'],
      dueAt: 9_000_000,
      dueAtByClassId: { c1: 9_000_000, other: 1_000_000 },
    });
    expect(store.get(SESSION).dueAtByClassId).toEqual({ c1: 9_000_000 });
    await update({
      window: { dueAtByClassId: { c2: 12_000_000, other: 1_000_000 } },
    });
    for (const path of [SESSION, RECORD])
      expect(store.get(path).dueAtByClassId).toEqual({ c2: 12_000_000 });
  });

  it('deletes the class dues when sent none', async () => {
    store.delete(SESSION);
    store.delete(RECORD);
    await assign({
      classIds: ['c1'],
      dueAt: 9_000_000,
      dueAtByClassId: { c1: 9_000_000 },
    });
    await update({ window: { dueAtByClassId: null } });
    for (const path of [SESSION, RECORD])
      expect(store.get(path).dueAtByClassId).toBeUndefined();
  });

  it("keeps the session open for a student's later close", async () => {
    store.set(RECORD, {
      ...store.get(RECORD),
      overridesByStudentUid: { stu1: { closeAt: 90_000 }, stu2: {} },
    });
    await update({ window: { closeAt: 50_000 } });
    expect(store.get(SESSION)).toMatchObject({
      closeAt: 90_000,
      studentWindows: { classCloseAt: 50_000, closeAt: 90_000 },
    });
    expect(store.get(RECORD).closeAt).toBe(50_000);
    await update({ window: { closeAt: 95_000 } });
    expect(store.get(SESSION)).toMatchObject({
      closeAt: 95_000,
      studentWindows: { classCloseAt: 95_000, closeAt: 95_000 },
    });
  });

  it('ignores the later close of a removed or excluded student', async () => {
    const gone = { kind: 'classlink' as const, sourcedId: 'gone' };
    const skipped = { kind: 'classlink' as const, sourcedId: 'skipped' };
    store.set(RECORD, {
      ...store.get(RECORD),
      excludedTargets: [skipped],
      overridesByStudentUid: {
        [uidForRef(gone, 'secret')]: { closeAt: 90_000 },
        [uidForRef(skipped, 'secret')]: { closeAt: 80_000 },
      },
    });
    await handleUpdateWritingSession(
      db,
      teacher,
      {
        sessionId: 'S1',
        window: { closeAt: 50_000 },
        record: { removedStudentRefs: [gone] },
      },
      7,
      'secret'
    );
    expect(store.get(SESSION).closeAt).toBe(50_000);
  });

  it('lets a student in on the session only', async () => {
    await update({ studentAccess: { stu1: 50_000, 'a/b': 1 } });
    expect(store.get(SESSION).studentAccess).toEqual({ stu1: 50_000 });
    expect(store.get(RECORD).studentAccess).toBeUndefined();
  });

  it('pauses and resumes one student on the session only', async () => {
    await update({ pausedStudents: { stu1: 6_000, stu2: 6_500, 'a/b': 1 } });
    expect(store.get(SESSION).pausedStudents).toEqual({
      stu1: 6_000,
      stu2: 6_500,
    });
    expect(store.get(RECORD).pausedStudents).toBeUndefined();
    await update({ pausedStudents: { stu1: null } });
    expect(store.get(SESSION).pausedStudents).toEqual({ stu2: 6_500 });
  });

  it('applies the hub edit: window on both, targeting siblings on the record', async () => {
    store.set(RECORD, {
      ...store.get(RECORD),
      overridesBySourcedId: { 'classlink:a': { extraTimeMultiplier: 1.5 } },
      removedStudentRefs: [{ kind: 'classlink', sourcedId: 'x' }],
    });
    await update({
      window: { closeAt: 6_000, dueAt: null },
      record: {
        targetGroupIds: ['g1'],
        overrides: {
          'classlink:a': null,
          'classlink:b': { timeMultiplier: 2 },
          bogus: {},
        },
        excludedTargets: [
          { kind: 'classlink', sourcedId: 'z' },
          { kind: 'nope' },
        ],
        targetSkippedCount: 2,
        removedStudentRefs: [
          { kind: 'classlink', sourcedId: 'x' },
          { kind: 'classlink', sourcedId: 'y' },
        ],
      },
    });
    expect(store.get(SESSION)).toMatchObject({ closeAt: 6_000, dueAt: null });
    expect(store.get(SESSION).targetGroupIds).toBeUndefined();
    const record = store.get(RECORD);
    expect(record).toMatchObject({
      closeAt: 6_000,
      dueAt: null,
      targetGroupIds: ['g1'],
      excludedTargets: [{ kind: 'classlink', sourcedId: 'z' }],
      targetSkippedCount: 2,
    });
    expect(Object.keys(record.overridesBySourcedId)).toEqual(['classlink:b']);
    expect(record.removedStudentRefs).toHaveLength(2);
  });

  it('ends the session when the last class closes, and only then', async () => {
    store.set(SESSION, {
      ...store.get(SESSION),
      periodAccess: { ...store.get(SESSION).periodAccess, c2: gate.c1 },
    });
    const closed = { state: 'closed', closedAt: 5, pausedAt: 5 };
    await update({ periodAccess: { c1: closed }, endIfAllClosed: true });
    expect(store.get(SESSION).status).toBe('active');
    await update({ periodAccess: { c2: closed }, endIfAllClosed: true });
    for (const path of [SESSION, RECORD])
      expect(store.get(path)).toMatchObject({ status: 'ended', endedAt: 7 });
  });

  it('a Ready class (closed with no mark) keeps the session open', async () => {
    store.set(SESSION, {
      ...store.get(SESSION),
      periodAccess: {
        c1: { ...gate.c1, state: 'closed' },
        c2: { ...gate.c1, state: 'closed', closedAt: 4 },
      },
    });
    await update({ endIfAllClosed: true });
    expect(store.get(SESSION).status).toBe('active');
  });

  it('reopens an ended session and clears the record marks', async () => {
    await update({ end: true, marks: { closedAt: 5, doneAt: 6 } });
    expect(store.get(RECORD)).toMatchObject({
      status: 'ended',
      closedAt: 5,
      doneAt: 6,
    });
    await update({
      reopen: true,
      periodAccess: { c1: { state: 'open', closedAt: null } },
    });
    for (const path of [SESSION, RECORD]) {
      expect(store.get(path).status).toBe('active');
      expect(store.get(path).endedAt).toBeUndefined();
      expect(store.get(path).periodAccess.c1.state).toBe('open');
    }
    expect(store.get(RECORD)).toMatchObject({ closedAt: null, doneAt: null });
    expect(store.get(SESSION).closedAt).toBeUndefined();
  });

  it('a reopen of a live session and an end of an ended one change nothing', async () => {
    await expect(update({ reopen: true })).resolves.toEqual({
      updated: false,
      assignedTab: true,
    });
    await update({ end: true });
    store.set(SESSION, { ...store.get(SESSION), endedAt: 1 });
    await update({ end: true, marks: { doneAt: 9 } });
    expect(store.get(SESSION).endedAt).toBe(1);
    expect(store.get(RECORD).doneAt).toBe(9);
  });

  it('ignores marks that are not an object', async () => {
    await expect(update({ marks: 'x' })).resolves.toMatchObject({
      updated: false,
    });
  });

  describe('make-up passes', () => {
    const closed = { state: 'closed', closedAt: 5, pausedAt: 5 };
    const passOf = (path: string) => ({
      access: store.get(path).studentAccess,
      from: store.get(path).studentAccessFrom,
    });

    it('schedules a student for later and a Let in clears that start', async () => {
      await update({
        studentAccess: { s1: 900, s2: 50 },
        studentAccessFrom: { s1: 100, 'a.b': 1 },
      });
      expect(passOf(SESSION)).toEqual({
        access: { s1: 900, s2: 50 },
        from: { s1: 100 },
      });
      expect(store.get(RECORD).studentAccessFrom).toBeUndefined();
      await update({ studentAccess: { s1: 800 } });
      expect(passOf(SESSION)).toEqual({
        access: { s1: 800, s2: 50 },
        from: {},
      });
    });

    it('refuses a scheduled start at or after its end', async () => {
      await expect(
        update({ studentAccess: { s1: 50 }, studentAccessFrom: { s1: 60 } })
      ).rejects.toMatchObject({ code: 'invalid-argument' });
      expect(store.get(SESSION).studentAccess).toBeUndefined();
    });

    it('the End callable drops a hold', async () => {
      store.set(SESSION, { ...store.get(SESSION), passHold: { until: 9 } });
      await handleEndWritingSession(db, teacher, { sessionId: 'S1' }, 8);
      for (const path of [SESSION, RECORD])
        expect(store.get(path).passHold).toBeUndefined();
    });

    it('removes a pass and its start', async () => {
      await update({
        studentAccess: { s1: 900 },
        studentAccessFrom: { s1: 100 },
      });
      await update({ studentAccess: { s1: null } });
      expect(passOf(SESSION)).toEqual({ access: {}, from: {} });
    });

    it('closing the last class with passes left holds the run instead of ending it', async () => {
      await update({
        studentAccess: { s1: 900, s2: 3 },
        studentAccessFrom: { s1: 100 },
      });
      const res = await update({
        periodAccess: { c1: closed },
        endIfAllClosed: true,
        holdForPasses: true,
      });
      const hold = { until: 900, students: { s1: { from: 100, until: 900 } } };
      expect(res).toEqual({ updated: true, assignedTab: true, held: hold });
      for (const path of [SESSION, RECORD]) {
        expect(store.get(path).status).toBe('active');
        expect(store.get(path).passHold).toEqual(hold);
      }
    });

    it('ends as before without holdForPasses or with no pass left', async () => {
      await update({ studentAccess: { s1: 3 } });
      await update({
        periodAccess: { c1: closed },
        endIfAllClosed: true,
        holdForPasses: true,
      });
      expect(store.get(SESSION).status).toBe('ended');
      expect(store.get(SESSION).passHold).toBeUndefined();
    });

    it('a changed pass moves the hold, and removing the last one ends the run', async () => {
      await update({ studentAccess: { s1: 900 } });
      await update({
        periodAccess: { c1: closed },
        endIfAllClosed: true,
        holdForPasses: true,
      });
      await update({
        studentAccess: { s1: 1_200 },
        studentAccessFrom: { s1: 300 },
      });
      expect(store.get(RECORD).passHold).toEqual({
        until: 1_200,
        students: { s1: { from: 300, until: 1_200 } },
      });
      await update({ studentAccess: { s1: null } });
      for (const path of [SESSION, RECORD]) {
        expect(store.get(path).status).toBe('ended');
        expect(store.get(path).passHold).toBeUndefined();
      }
    });

    it('opening a class again or ending drops the hold', async () => {
      await update({ studentAccess: { s1: 900 } });
      await update({
        periodAccess: { c1: closed },
        endIfAllClosed: true,
        holdForPasses: true,
      });
      await update({ periodAccess: { c1: { state: 'open', closedAt: null } } });
      for (const path of [SESSION, RECORD])
        expect(store.get(path).passHold).toBeUndefined();
      await update({
        periodAccess: { c1: closed },
        endIfAllClosed: true,
        holdForPasses: true,
      });
      expect(store.get(SESSION).passHold).toBeDefined();
      await update({ end: true });
      for (const path of [SESSION, RECORD]) {
        expect(store.get(path).status).toBe('ended');
        expect(store.get(path).passHold).toBeUndefined();
      }
    });
  });

  it('refuses anyone but the session teacher', async () => {
    await expect(update({}, { uid: 't2', staff: true })).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(update({}, { uid: 't1', staff: false })).rejects.toMatchObject(
      {
        code: 'permission-denied',
      }
    );
  });
});
