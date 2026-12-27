import {
  collection,
  getDocs,
  query,
  where,
  type Firestore,
} from 'firebase/firestore';

const IN_CHUNK = 30;

interface CourseLinkDoc {
  classlinkClassId?: string;
  teacherUid?: string;
}

export async function findLinkedClassroomCourseId(
  db: Firestore,
  classlinkClassIds: readonly string[],
  teacherUid: string
): Promise<string | null> {
  const ids = [...new Set(classlinkClassIds.filter((c) => !!c))];
  if (ids.length === 0 || !teacherUid) return null;

  const courseIds = new Set<string>();
  for (let i = 0; i < ids.length; i += IN_CHUNK) {
    const chunk = ids.slice(i, i + IN_CHUNK);
    const snap = await getDocs(
      query(
        collection(db, 'classroom_course_links'),
        where('teacherUid', '==', teacherUid),
        where('classlinkClassId', 'in', chunk)
      )
    );
    for (const d of snap.docs) {
      const data = d.data() as CourseLinkDoc;
      if (data.teacherUid === teacherUid) courseIds.add(d.id);
    }
  }

  return courseIds.size === 1 ? [...courseIds][0] : null;
}
