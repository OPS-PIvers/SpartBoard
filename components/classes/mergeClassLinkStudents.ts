import { Student, ClassLinkStudent } from '@/types';

export interface MergeClassLinkResult {
  students: Student[];
  addedCount: number;
  matchedCount: number;
  alreadySourcedCount: number;
  removedCount: number;
  removalSkipped: boolean;
}

const MASS_REMOVAL_THRESHOLD = 0.5;

const normalizeNameKey = (first: string, last: string): string =>
  `${first.trim()}|${last.trim()}`.toLowerCase();

export function mergeClassLinkStudents(
  existing: Student[],
  classLinkStudents: ClassLinkStudent[],
  { removeDeparted = false }: { removeDeparted?: boolean } = {}
): MergeClassLinkResult {
  const result: Student[] = existing.map((s) => ({ ...s }));

  const bySourcedId = new Map<string, number>();
  result.forEach((s, i) => {
    if (s.classLinkSourcedId) bySourcedId.set(s.classLinkSourcedId, i);
  });

  const upstreamIds = new Set(classLinkStudents.map((s) => s.sourcedId));
  const byName = new Map<string, number[]>();
  result.forEach((s, i) => {
    if (s.classLinkSourcedId && upstreamIds.has(s.classLinkSourcedId)) return;
    const key = normalizeNameKey(s.firstName, s.lastName);
    const queue = byName.get(key);
    if (queue) queue.push(i);
    else byName.set(key, [i]);
  });

  const consumed = new Set<number>();

  let addedCount = 0;
  let matchedCount = 0;
  let alreadySourcedCount = 0;

  for (const cls of classLinkStudents) {
    const sourcedIndex = bySourcedId.get(cls.sourcedId);
    if (sourcedIndex !== undefined && !consumed.has(sourcedIndex)) {
      consumed.add(sourcedIndex);
      matchedCount += 1;
      alreadySourcedCount += 1;
      if (cls.email && !result[sourcedIndex].email) {
        result[sourcedIndex] = { ...result[sourcedIndex], email: cls.email };
      }
      continue;
    }

    const key = normalizeNameKey(cls.givenName, cls.familyName);
    const queue = byName.get(key);
    let nameMatchIndex: number | undefined;
    if (queue) {
      while (queue.length > 0) {
        const candidate = queue.shift();
        if (candidate !== undefined && !consumed.has(candidate)) {
          nameMatchIndex = candidate;
          break;
        }
      }
    }
    if (nameMatchIndex !== undefined) {
      consumed.add(nameMatchIndex);
      matchedCount += 1;
      result[nameMatchIndex] = {
        ...result[nameMatchIndex],
        classLinkSourcedId: cls.sourcedId,
        ...(cls.email && !result[nameMatchIndex].email
          ? { email: cls.email }
          : {}),
      };
      continue;
    }

    result.push({
      id: crypto.randomUUID(),
      firstName: cls.givenName,
      lastName: cls.familyName,
      pin: '',
      classLinkSourcedId: cls.sourcedId,
      ...(cls.email ? { email: cls.email } : {}),
    });
    addedCount += 1;
  }

  const linkedCount = existing.filter((s) => s.classLinkSourcedId).length;
  const departing = removeDeparted
    ? result.filter(
        (s) => s.classLinkSourcedId && !upstreamIds.has(s.classLinkSourcedId)
      )
    : [];
  const removalSkipped =
    departing.length > 0 &&
    (classLinkStudents.length === 0 ||
      departing.length / linkedCount > MASS_REMOVAL_THRESHOLD);
  const departingIds = new Set(
    removalSkipped ? [] : departing.map((s) => s.id)
  );

  return {
    students: result.filter((s) => !departingIds.has(s.id)),
    addedCount,
    matchedCount,
    alreadySourcedCount,
    removedCount: departingIds.size,
    removalSkipped,
  };
}
