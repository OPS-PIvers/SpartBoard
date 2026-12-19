import { describe, expect, it } from 'vitest';
import { flashcardsLiveData } from './playgroundFlashcardsLiveData';
import { ALL_STUDENTS } from './playgroundClassMocks';
import { userPath } from './widgetGrader/fixtures/types';

describe('flashcardsLiveData', () => {
  const data = flashcardsLiveData();
  const docs = data.firestoreDocs;
  const sessions = Object.keys(docs).filter((p) =>
    /^flashcard_sessions\/[^/]+$/.test(p)
  );

  it('has a live Check, a live study set and an ended Check', () => {
    const kinds = sessions.map(
      (p) => `${String(docs[p].kind)}:${String(docs[p].status)}`
    );
    expect(kinds.sort()).toEqual(
      ['check:active', 'check:ended', 'study:active'].sort()
    );
  });

  it('gives every session a teacher record, a library set and named students', () => {
    const known = new Set(ALL_STUDENTS.map((s) => s.uid));
    const rosterClasses = new Set(data.rosters.map((r) => r.classlinkClassId));
    for (const path of sessions) {
      const id = path.split('/')[1];
      const session = docs[path];
      expect(docs[userPath(`flashcard_assignments/${id}`)]).toBeDefined();
      expect(
        docs[userPath(`flashcard_sets/${String(session.setId)}`)]
      ).toBeDefined();
      for (const classId of session.classIds as string[])
        expect(rosterClasses.has(classId)).toBe(true);
      const progress = Object.keys(docs).filter((p) =>
        p.startsWith(`${path}/progress/`)
      );
      expect(progress.length).toBeGreaterThan(10);
      for (const p of progress)
        expect(known.has(p.split('/').pop() ?? '')).toBe(true);
    }
  });
});
