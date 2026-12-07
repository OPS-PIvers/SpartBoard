import { describe, expect, it, vi } from 'vitest';

vi.mock('../districtStaff', () => ({
  isDistrictStaffToken: (
    _db: unknown,
    token: { email_verified?: boolean; studentRole?: unknown }
  ) => Promise.resolve(token.email_verified === true && !token.studentRole),
}));

import type { Firestore } from 'firebase-admin/firestore';
import { makeStubFirestore, type StubData } from '../testing/stubFirestore';
import {
  handleDeleteSupportNote,
  handleEditSupportNote,
  handleListSupportNotes,
  handleSaveSupportNote,
  handleSupportNotesLatest,
  handleSupportNotesUnread,
  type NotesAuth,
  type NotesDeps,
} from './notes';
import {
  SUPPORT_NOTE_POINTER_FIELDS,
  SUPPORT_STAFF_COLLECTIONS,
  schoolYearOf,
  supportStaffGrantId,
} from './shared.gen';

const NOW = Date.UTC(2026, 10, 30, 18);
const YEAR = schoolYearOf(NOW);
const FILE = 'drive-file-0001';
const NOTE_TEXT = 'Maya needs the passage read aloud before the quiz.';

const auth = (uid: string, email: string): NotesAuth => ({
  uid,
  token: { email, email_verified: true },
});
const PARA = auth('p1', 'para@x.org');
const PARA2 = auth('p2', 'el@x.org');
const TEACHER_A = auth('tA', 'a@x.org');
const TEACHER_B = auth('tB', 'b@x.org');
const STRANGER = auth('z9', 'stranger@x.org');

const grant = (
  staffEmail: string,
  teacherUid: string,
  sid: string,
  over: StubData = {}
): Record<string, StubData> => {
  const rosterId = `r-${teacherUid}`;
  return {
    [`support_staff_grants/${supportStaffGrantId(staffEmail, teacherUid, rosterId, sid)}`]:
      {
        staffEmail,
        teacherUid,
        rosterId,
        classlinkClassId: `c-${teacherUid}`,
        studentSourcedId: sid,
        route: 'teacher',
        approval: 'approved',
        caseloadId: null,
        addedByEmail: 'a@x.org',
        addedAt: NOW - 86_400_000,
        schoolYear: YEAR,
        ...over,
      },
    [`users/${teacherUid}/rosters/${rosterId}`]: { name: 'Class' },
  };
};

const FLAGS: Record<string, StubData> = {
  'global_permissions/support-staff': { enabled: true, accessLevel: 'public' },
  'global_permissions/support-notes': { enabled: true, accessLevel: 'public' },
};

// The para supports s1 in both teachers' Classes; a second staff member supports s1 with teacher B only.
const seed = (): Record<string, StubData> => ({
  ...FLAGS,
  ...grant('para@x.org', 'tA', 's1'),
  ...grant('para@x.org', 'tB', 's1'),
  ...grant('el@x.org', 'tB', 's1'),
  ...grant('para@x.org', 'tA', 's2'),
});

function setup(extra: Record<string, StubData> = {}) {
  const stub = makeStubFirestore({ ...seed(), ...extra });
  const files = new Map<string, string>([[`p1/${FILE}`, NOTE_TEXT]]);
  const deps: NotesDeps = {
    now: NOW,
    isLive: () => Promise.resolve(true),
    teacherName: (uid) => Promise.resolve(`Name ${uid}`),
    readNote: vi.fn((uid: string, id: string) =>
      Promise.resolve(files.get(`${uid}/${id}`) ?? null)
    ),
    checkOwnFile: (uid, id) =>
      Promise.resolve(files.has(`${uid}/${id}`) ? 'ok' : 'invalid'),
    driveConnected: () => Promise.resolve(true),
  };
  const db = stub.db as unknown as Firestore;
  const pointers = () =>
    [...stub.store].filter(([path]) => path.startsWith('support_notes/'));
  return { stub, db, deps, files, pointers };
}

const save = (
  s: ReturnType<typeof setup>,
  who: NotesAuth | null,
  over: Record<string, unknown> = {}
) =>
  handleSaveSupportNote(
    s.db,
    who,
    { studentSourcedId: 's1', driveFileId: FILE, ...over },
    s.deps
  );
const list = (s: ReturnType<typeof setup>, who: NotesAuth, sid = 's1') =>
  handleListSupportNotes(s.db, who, { studentSourcedId: sid }, s.deps);

describe('saving a Support note', () => {
  it('stores a pointer with no text, title or name', async () => {
    const s = setup();
    await save(s, PARA);
    const [[, pointer]] = s.pointers();
    expect(Object.keys(pointer).sort()).toEqual(
      [...SUPPORT_NOTE_POINTER_FIELDS].sort()
    );
    expect(pointer).toMatchObject({
      driveFileId: FILE,
      writerUid: 'p1',
      studentSourcedId: 's1',
      classKeys: ['tA/c-tA', 'tB/c-tB'],
      readerUids: ['tA', 'tB'],
      replyTo: null,
      schoolYear: YEAR,
    });
    for (const key of ['text', 'title', 'name', 'studentName', 'body'])
      expect(pointer).not.toHaveProperty(key);
  });

  it('writes the note text to no document at all', async () => {
    const s = setup();
    await save(s, PARA);
    await list(s, TEACHER_A);
    expect(JSON.stringify([...s.stub.store])).not.toContain('read aloud');
  });

  it('logs that a note was written, without its text', async () => {
    const s = setup();
    const { id } = await save(s, PARA);
    const logs = [...s.stub.store]
      .filter(([path]) => path.startsWith('support_staff_log/'))
      .map(([, v]) => v);
    expect(logs).toHaveLength(2);
    expect(logs[0]).toMatchObject({
      action: 'note-written',
      actorEmail: 'para@x.org',
      studentSourcedId: 's1',
      detail: { noteId: id, reply: false },
    });
  });

  it('refuses a caller with no grant', async () => {
    const s = setup();
    s.files.set(`z9/${FILE}`, 'x');
    await expect(save(s, STRANGER)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(s.pointers()).toHaveLength(0);
  });

  it('refuses a caller whose grant is for a different student', async () => {
    const s = setup();
    s.files.set(`p2/${FILE}`, 'x');
    await expect(
      save(s, PARA2, { studentSourcedId: 's2' })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(s.pointers()).toHaveLength(0);
  });

  it('refuses when ClassLink no longer lists the Class', async () => {
    const s = setup();
    s.deps.isLive = () => Promise.resolve(false);
    await expect(save(s, PARA)).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });

  it.each([
    ['support-notes', { enabled: false }],
    ['support-staff', { enabled: false }],
  ])('refuses when %s is off', async (flag, doc) => {
    const s = setup({ [`global_permissions/${flag}`]: doc });
    await expect(save(s, PARA)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(list(s, PARA)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(
      handleSupportNotesUnread(s.db, PARA, s.deps)
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('keeps a preview flag with no saved doc to admins', async () => {
    const s = setup();
    s.stub.store.delete('global_permissions/support-notes');
    await expect(list(s, PARA)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    s.stub.store.set('admins/para@x.org', {});
    await expect(list(s, PARA)).resolves.toMatchObject({ notes: [] });
  });

  it('refuses a student token and a signed-out call', async () => {
    const s = setup();
    await expect(
      save(s, { uid: 'p1', token: { ...PARA.token, studentRole: true } })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(save(s, null)).rejects.toMatchObject({
      code: 'unauthenticated',
    });
  });

  it('refuses a teacher the writer has no grant with', async () => {
    const s = setup();
    await expect(
      save(s, PARA, { teacherUids: ['tA', 'someone-else'] })
    ).rejects.toMatchObject({ code: 'invalid-argument' });
  });

  it('asks for Drive when the writer has no stored access', async () => {
    const s = setup();
    s.deps.checkOwnFile = () => Promise.resolve('needs-drive');
    await expect(save(s, PARA)).rejects.toMatchObject({
      code: 'failed-precondition',
    });
    expect(s.pointers()).toHaveLength(0);
  });

  it('refuses a file that is not the writer’s own unshared note', async () => {
    const s = setup();
    await expect(
      save(s, PARA, { driveFileId: 'someone-elses-file' })
    ).rejects.toMatchObject({ code: 'invalid-argument' });
  });
});

describe('reading Support notes', () => {
  it('serves the text to a chosen teacher and to Support staff in the note’s Class', async () => {
    const s = setup();
    await save(s, PARA);
    for (const who of [TEACHER_A, TEACHER_B, PARA2, PARA]) {
      const res = await list(s, who);
      expect(res.notes.map((n) => n.text)).toEqual([NOTE_TEXT]);
    }
    expect((await list(s, PARA)).notes[0].mine).toBe(true);
    expect((await list(s, PARA)).teacherUids).toEqual(['tA', 'tB']);
  });

  it('hides a note from a teacher who is not on its reader list', async () => {
    const s = setup();
    await save(s, PARA, { teacherUids: ['tA'] });
    expect((await list(s, TEACHER_A)).notes).toHaveLength(1);
    expect((await list(s, TEACHER_B)).notes).toEqual([]);
    // Staff attached only through the unchosen teacher's Class don't see it either.
    expect((await list(s, PARA2)).notes).toEqual([]);
    expect(s.deps.readNote).toHaveBeenCalledTimes(1);
  });

  it('hides a note from a teacher whose uid was added to nothing but the Class', async () => {
    const s = setup();
    await save(s, PARA, { teacherUids: ['tA'] });
    const [[path, pointer]] = s.pointers();
    // Class key present, reader uid absent: still refused.
    s.stub.store.set(path, {
      ...pointer,
      classKeys: ['tA/c-tA', 'tB/c-tB'],
    });
    expect((await list(s, TEACHER_B)).notes).toEqual([]);
  });

  it('refuses a caller with no grant, and one attached to a different student', async () => {
    const s = setup();
    await save(s, PARA);
    await expect(list(s, STRANGER)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(list(s, PARA2, 's2')).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(list(s, TEACHER_B, 's2')).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });

  it('ends access when the grant is removed', async () => {
    const s = setup();
    await save(s, PARA);
    s.stub.store.delete(
      `support_staff_grants/${supportStaffGrantId('el@x.org', 'tB', 'r-tB', 's1')}`
    );
    await expect(list(s, PARA2)).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });

  it('ends access when the Class roster is deleted', async () => {
    const s = setup();
    await save(s, PARA);
    s.stub.store.delete('users/tB/rosters/r-tB');
    await expect(list(s, TEACHER_B)).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });

  it('keeps the pointer when the file is gone', async () => {
    const s = setup();
    await save(s, PARA);
    s.files.clear();
    const res = await list(s, TEACHER_A);
    expect(res.notes).toHaveLength(1);
    expect(res.notes[0].text).toBeNull();
    expect(s.pointers()).toHaveLength(1);
  });

  it('never returns the Drive file id', async () => {
    const s = setup();
    await save(s, PARA);
    expect(JSON.stringify(await list(s, TEACHER_A))).not.toContain(FILE);
  });

  it('reads no text in View as and leaves the marker alone', async () => {
    const s = setup();
    await save(s, PARA);
    s.deps.viewAs = true;
    const res = await list(s, TEACHER_A);
    expect(res.notes[0].text).toBeNull();
    expect(s.deps.readNote).not.toHaveBeenCalled();
    expect(s.stub.store.has('support_notes_seen/a@x.org')).toBe(false);
  });

  it('ignores last year’s notes', async () => {
    const s = setup();
    await save(s, PARA);
    const [[path, pointer]] = s.pointers();
    s.stub.store.set(path, { ...pointer, schoolYear: '2025-26' });
    expect((await list(s, TEACHER_A)).notes).toEqual([]);
  });
});

describe('replies', () => {
  it('go to the same readers as the note', async () => {
    const s = setup();
    const { id } = await save(s, PARA, { teacherUids: ['tA'] });
    s.files.set('tA/reply-file-0001', 'Thanks, I will.');
    await save(s, TEACHER_A, {
      driveFileId: 'reply-file-0001',
      replyTo: id,
      teacherUids: ['tB'],
    });
    const reply = s.pointers().find(([, p]) => p.replyTo === id)?.[1];
    expect(reply).toMatchObject({
      writerUid: 'tA',
      classKeys: ['tA/c-tA'],
      readerUids: ['tA'],
    });
    expect((await list(s, PARA)).notes.map((n) => n.text)).toEqual([
      NOTE_TEXT,
      'Thanks, I will.',
    ]);
    expect((await list(s, TEACHER_B)).notes).toEqual([]);
  });

  it('are refused from someone who can’t read the note', async () => {
    const s = setup();
    const { id } = await save(s, PARA, { teacherUids: ['tA'] });
    s.files.set(`tB/${FILE}`, 'x');
    await expect(save(s, TEACHER_B, { replyTo: id })).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });
});

describe('a teacher’s own note', () => {
  it('goes to the Support staff in that teacher’s Class only', async () => {
    const s = setup();
    s.files.set(`tB/${FILE}`, 'From the teacher.');
    await save(s, TEACHER_B);
    expect(s.pointers()[0][1]).toMatchObject({
      classKeys: ['tB/c-tB'],
      readerUids: ['tB'],
    });
    expect((await list(s, PARA2)).notes).toHaveLength(1);
    expect((await list(s, PARA)).notes).toHaveLength(1);
    expect((await list(s, TEACHER_A)).notes).toEqual([]);
  });
});

describe('unread markers', () => {
  it('count a note for its readers until they open it', async () => {
    const s = setup();
    await save(s, PARA);
    const unread = (who: NotesAuth) =>
      handleSupportNotesUnread(s.db, who, s.deps);
    expect(await unread(PARA)).toEqual({ caseload: {}, supports: {} });
    expect(await unread(TEACHER_A)).toEqual({
      caseload: {},
      supports: { s1: 1 },
    });
    expect(await unread(PARA2)).toEqual({ caseload: { s1: 1 }, supports: {} });
    await list(s, TEACHER_A);
    expect(await unread(TEACHER_A)).toEqual({ caseload: {}, supports: {} });
    expect(s.stub.store.get('support_notes_seen/a@x.org')).toEqual({
      readerEmail: 'a@x.org',
      schoolYear: YEAR,
      seen: { s1: NOW },
    });
  });

  it('skip a teacher who is not a reader and a Class that is no longer live', async () => {
    const s = setup();
    await save(s, PARA, { teacherUids: ['tA'] });
    expect(await handleSupportNotesUnread(s.db, TEACHER_B, s.deps)).toEqual({
      caseload: {},
      supports: {},
    });
    s.deps.isLive = () => Promise.resolve(false);
    expect(await handleSupportNotesUnread(s.db, TEACHER_A, s.deps)).toEqual({
      caseload: {},
      supports: {},
    });
  });
});

const FILE2 = 'drive-file-0002';
const REPLY_FILE = 'drive-file-0003';
const logs = (s: ReturnType<typeof setup>) =>
  [...s.stub.store]
    .filter(([path]) => path.startsWith('support_staff_log/'))
    .map(([, d]) => d);

describe('editing a note', () => {
  it('lets the writer swap in a new file, marks it edited and logs it without text', async () => {
    const s = setup();
    const { id } = await save(s, PARA);
    s.files.set(`p1/${FILE2}`, 'Updated text');
    s.deps.now = NOW + 1000;
    expect(
      await handleEditSupportNote(
        s.db,
        PARA,
        { id, driveFileId: FILE2 },
        s.deps
      )
    ).toEqual({ oldFileId: FILE });
    const row = (await list(s, TEACHER_A)).notes[0];
    expect(row).toMatchObject({ text: 'Updated text', editedAt: NOW + 1000 });
    const edited = logs(s).filter((l) => l.action === 'note-edited');
    expect(edited).toHaveLength(2);
    expect(JSON.stringify(edited)).not.toContain('Updated text');
  });

  it('refuses anyone but the writer, including a reader and a teacher', async () => {
    const s = setup();
    const { id } = await save(s, PARA);
    s.files.set(`tA/${FILE2}`, 'Hijack');
    for (const who of [TEACHER_A, PARA2, STRANGER])
      await expect(
        handleEditSupportNote(s.db, who, { id, driveFileId: FILE2 }, s.deps)
      ).rejects.toMatchObject({ code: 'permission-denied' });
    expect((await list(s, PARA)).notes[0].text).toBe(NOTE_TEXT);
  });

  it('refuses a file that is not the writer’s own and a writer who lost the student', async () => {
    const s = setup();
    const { id } = await save(s, PARA);
    await expect(
      handleEditSupportNote(s.db, PARA, { id, driveFileId: FILE2 }, s.deps)
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    s.files.set(`p1/${FILE2}`, 'x');
    for (const g of ['tA', 'tB'])
      s.stub.store.delete(
        `support_staff_grants/${supportStaffGrantId('para@x.org', g, `r-${g}`, 's1')}`
      );
    await expect(
      handleEditSupportNote(s.db, PARA, { id, driveFileId: FILE2 }, s.deps)
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('counts an edit as unread for the readers', async () => {
    const s = setup();
    const { id } = await save(s, PARA);
    await list(s, TEACHER_A);
    s.files.set(`p1/${FILE2}`, 'Changed');
    s.deps.now = NOW + 5000;
    await handleEditSupportNote(s.db, PARA, { id, driveFileId: FILE2 }, s.deps);
    expect(await handleSupportNotesUnread(s.db, TEACHER_A, s.deps)).toEqual({
      caseload: {},
      supports: { s1: 1 },
    });
  });
});

describe('deleting', () => {
  it('removes a note and every reply under it, and logs it', async () => {
    const s = setup();
    const { id } = await save(s, PARA);
    s.files.set(`tA/${REPLY_FILE}`, 'Reply');
    await save(s, TEACHER_A, { driveFileId: REPLY_FILE, replyTo: id });
    expect(s.pointers()).toHaveLength(2);
    expect(await handleDeleteSupportNote(s.db, PARA, { id }, s.deps)).toEqual({
      oldFileId: FILE,
    });
    expect(s.pointers()).toHaveLength(0);
    expect(logs(s).filter((l) => l.action === 'note-deleted')).toHaveLength(2);
  });

  it('lets a replier delete only their own reply', async () => {
    const s = setup();
    const { id } = await save(s, PARA);
    s.files.set(`tA/${REPLY_FILE}`, 'Reply');
    const reply = await save(s, TEACHER_A, {
      driveFileId: REPLY_FILE,
      replyTo: id,
    });
    await expect(
      handleDeleteSupportNote(s.db, TEACHER_A, { id }, s.deps)
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      handleDeleteSupportNote(s.db, PARA, { id: reply.id }, s.deps)
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await handleDeleteSupportNote(s.db, TEACHER_A, { id: reply.id }, s.deps);
    expect(s.pointers()).toHaveLength(1);
  });

  it('refuses a signed-out call and a stranger', async () => {
    const s = setup();
    const { id } = await save(s, PARA);
    await expect(
      handleDeleteSupportNote(s.db, null, { id }, s.deps)
    ).rejects.toMatchObject({ code: 'unauthenticated' });
    await expect(
      handleDeleteSupportNote(s.db, STRANGER, { id }, s.deps)
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(s.pointers()).toHaveLength(1);
  });
});

describe('names and unread rows', () => {
  it('labels each row by its writer as Last, First and flags unread rows', async () => {
    const s = setup();
    s.deps.teacherName = (uid) =>
      Promise.resolve(uid === 'p1' ? 'Casey Manager' : '');
    await save(s, PARA);
    const [row] = (await list(s, TEACHER_A)).notes;
    expect(row).toMatchObject({ writerName: 'Manager, Casey', unread: true });
    expect((await list(s, TEACHER_A)).notes[0].unread).toBe(false);
    expect((await list(s, PARA)).notes[0].unread).toBe(false);
  });
});

describe('latest note per student', () => {
  it('returns the newest readable message with counts and opens nothing', async () => {
    const s = setup();
    const { id } = await save(s, PARA);
    s.files.set(`tA/${REPLY_FILE}`, 'Reply');
    s.deps.now = NOW + 10;
    await save(s, TEACHER_A, { driveFileId: REPLY_FILE, replyTo: id });
    const res = await handleSupportNotesLatest(
      s.db,
      TEACHER_B,
      { studentSourcedIds: ['s1', 's2'] },
      s.deps
    );
    expect(Object.keys(res.students)).toEqual(['s1']);
    expect(res.students.s1).toMatchObject({
      threads: 1,
      unread: 2,
      latest: { text: 'Reply' },
    });
    expect(s.stub.store.has('support_notes_seen/b@x.org')).toBe(false);
  });

  it('leaves out notes the caller can’t read', async () => {
    const s = setup();
    await save(s, PARA, { teacherUids: ['tA'] });
    for (const who of [TEACHER_B, STRANGER])
      expect(
        await handleSupportNotesLatest(
          s.db,
          who,
          { studentSourcedIds: ['s1'] },
          s.deps
        )
      ).toEqual({ students: {} });
    await expect(
      handleSupportNotesLatest(
        s.db,
        TEACHER_B,
        { studentSourcedIds: 'x' },
        s.deps
      )
    ).rejects.toMatchObject({ code: 'invalid-argument' });
  });
});

describe('year rollover', () => {
  it('lists note pointers and markers among the collections the purge deletes', () => {
    // purgeOldSupportStaffDocs walks this list and deletes every doc from an earlier school year.
    expect(SUPPORT_STAFF_COLLECTIONS).toContain('support_notes');
    expect(SUPPORT_STAFF_COLLECTIONS).toContain('support_notes_seen');
  });

  it('stamps the school year the purge reads on both kinds of doc', async () => {
    const s = setup();
    await save(s, PARA);
    await list(s, TEACHER_A);
    expect(s.pointers()[0][1].schoolYear).toBe(YEAR);
    expect(s.stub.store.get('support_notes_seen/a@x.org')?.schoolYear).toBe(
      YEAR
    );
  });
});
