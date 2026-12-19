import { describe, expect, it } from 'vitest';
import { liveDataFor } from './playgroundLiveData';
import { ALL_STUDENTS } from './playgroundClassMocks';

describe('Playground Writing sample data', () => {
  const data = liveDataFor('writing');
  if (!data) throw new Error('no Writing data');
  const docs = data.firestoreDocs;
  const paths = Object.keys(docs);

  it('gives every assigned run a session, and every piece a known student and its drafts', () => {
    const records = paths.filter((p) =>
      /\/writing_assignment_records\/[^/]+$/.test(p)
    );
    expect(records.length).toBe(3);
    const uids = new Set(ALL_STUDENTS.map((s) => s.uid));
    for (const path of records) {
      const id = path.split('/').pop();
      const session = docs[`writing_assignment_sessions/${id}`];
      expect(session).toBeDefined();
      const pieces = paths.filter((p) =>
        new RegExp(`^writing_assignment_sessions/${id}/responses/[^/]+$`).test(
          p
        )
      );
      expect(pieces.length).toBeGreaterThan(5);
      for (const p of pieces) {
        const piece = docs[p];
        expect(uids.has(String(piece.studentUid))).toBe(true);
        expect(
          (session.classIds as string[]).includes(String(piece.classId))
        ).toBe(true);
        for (let d = 1; d <= Number(piece.draftCount); d += 1)
          expect(docs[`${p}/drafts/${d}`]).toBeDefined();
      }
    }
  });

  it('carries a Writing record, peer notes and the admin-visible previews its buttons need', () => {
    expect(paths.some((p) => /\/log\/\d+$/.test(p))).toBe(true);
    expect(paths.some((p) => /\/peer\/[^/]+$/.test(p))).toBe(true);
    expect(data.features).toEqual(
      expect.arrayContaining(['quiz-live-view', 'writing-peer-review'])
    );
    expect(data.Wrapper).toBeDefined();
  });
});
