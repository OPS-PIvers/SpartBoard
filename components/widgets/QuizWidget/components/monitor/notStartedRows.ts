import type { StudentNameRow } from './StudentNamesList';
import { buildNotJoined, type NotJoinedStudent } from './rosterNotJoined';

type BuildParams = Omit<
  Parameters<typeof buildNotJoined>[0],
  'paperSeats' | 'lookupReady' | 'responseName'
>;

export function notStartedStudents(
  params: BuildParams & {
    lookup: { loading: boolean; error: unknown };
    inClass: (s: NotJoinedStudent) => boolean;
    nameFor: (studentUid: string) => string;
  }
): { rows: StudentNameRow[]; present: number } {
  const { lookup, inClass, nameFor, ...build } = params;
  const rows = buildNotJoined({
    ...build,
    lookupReady: !lookup.loading && !lookup.error,
    responseName: (r) => nameFor(r.studentUid),
  })
    .filter(inClass)
    .map((s) => ({
      key: s.key,
      name: s.name,
      bucket: 'notStarted' as const,
      absent: s.absent,
    }));
  return { rows, present: rows.filter((r) => !r.absent).length };
}
