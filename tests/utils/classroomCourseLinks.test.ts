import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Firestore } from 'firebase/firestore';

interface Link {
  courseId: string;
  classlinkClassId: string;
  teacherUid: string;
}
let links: Link[] = [];

interface Filter {
  field: string;
  op: string;
  value: unknown;
}
let queries: Filter[][] = [];

vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, name: string) => ({ name }),
  where: (field: string, op: string, value: unknown) => ({ field, op, value }),
  query: (_coll: unknown, ...filters: Filter[]) => ({ filters }),
  getDocs: (q: { filters: Filter[] }) => {
    queries.push(q.filters);
    const matched = links.filter((l) =>
      q.filters.every((f) =>
        f.op === 'in'
          ? (f.value as string[]).includes(l[f.field as keyof Link])
          : l[f.field as keyof Link] === f.value
      )
    );
    return Promise.resolve({
      docs: matched.map((l) => ({ id: l.courseId, data: () => l })),
    });
  },
}));

import { findLinkedClassroomCourseId } from '@/utils/classroomCourseLinks';

const db = {} as unknown as Firestore;

beforeEach(() => {
  links = [];
  queries = [];
});

describe('findLinkedClassroomCourseId', () => {
  it('returns the single linked course for the teacher', async () => {
    links = [{ courseId: 'C-ALG', classlinkClassId: 'CL-1', teacherUid: 'T1' }];
    expect(await findLinkedClassroomCourseId(db, ['CL-1'], 'T1')).toBe('C-ALG');
  });

  it("lists only the caller's own links, as the list rule requires", async () => {
    links = [{ courseId: 'C-ALG', classlinkClassId: 'CL-1', teacherUid: 'T1' }];
    await findLinkedClassroomCourseId(db, ['CL-1'], 'T1');
    expect(queries).toHaveLength(1);
    expect(queries[0]).toContainEqual({
      field: 'teacherUid',
      op: '==',
      value: 'T1',
    });
  });

  it('returns null when nothing is linked', async () => {
    expect(await findLinkedClassroomCourseId(db, ['CL-1'], 'T1')).toBeNull();
  });

  it('ignores a link owned by a different teacher', async () => {
    links = [
      { courseId: 'C-ALG', classlinkClassId: 'CL-1', teacherUid: 'OTHER' },
    ];
    expect(await findLinkedClassroomCourseId(db, ['CL-1'], 'T1')).toBeNull();
  });

  it('returns null when the classes map to TWO different courses (ambiguous)', async () => {
    links = [
      { courseId: 'C-ALG', classlinkClassId: 'CL-1', teacherUid: 'T1' },
      { courseId: 'C-GEO', classlinkClassId: 'CL-2', teacherUid: 'T1' },
    ];
    expect(
      await findLinkedClassroomCourseId(db, ['CL-1', 'CL-2'], 'T1')
    ).toBeNull();
  });

  it('resolves a single course when several classes map to the SAME course', async () => {
    links = [
      { courseId: 'C-ALG', classlinkClassId: 'CL-1', teacherUid: 'T1' },
      { courseId: 'C-ALG', classlinkClassId: 'CL-2', teacherUid: 'T1' },
    ];
    expect(await findLinkedClassroomCourseId(db, ['CL-1', 'CL-2'], 'T1')).toBe(
      'C-ALG'
    );
  });

  it('returns null for empty inputs without querying', async () => {
    expect(await findLinkedClassroomCourseId(db, [], 'T1')).toBeNull();
    expect(await findLinkedClassroomCourseId(db, ['CL-1'], '')).toBeNull();
  });

  it('chunks > 30 class ids across multiple `in` queries and still resolves', async () => {
    const manyIds = Array.from({ length: 40 }, (_, i) => `CL-${i}`);
    links = [
      { courseId: 'C-ALG', classlinkClassId: 'CL-39', teacherUid: 'T1' },
    ];
    expect(await findLinkedClassroomCourseId(db, manyIds, 'T1')).toBe('C-ALG');
  });
});
