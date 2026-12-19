// Generated from utils/studentName.ts by tests/serverMirrorParity.test.ts; rerun it with UPDATE_STUDENT_NAME_COPY=1.
export interface PersonName {
  firstName?: string | null;
  lastName?: string | null;
  givenName?: string | null;
  familyName?: string | null;
}

export const UNNAMED_STUDENT = 'Unnamed student';

function nameParts(name: PersonName | null | undefined): {
  first: string;
  last: string;
} {
  if (!name) return { first: '', last: '' };
  const classLink = name.givenName != null || name.familyName != null;
  return {
    first: (classLink ? name.givenName : name.firstName)?.trim() ?? '',
    last: (classLink ? name.familyName : name.lastName)?.trim() ?? '',
  };
}

export function lastFirst(name: PersonName | null | undefined): string {
  const { first, last } = nameParts(name);
  return last && first ? `${last}, ${first}` : last || first;
}

export function lastFirstOrUnnamed(
  name: PersonName | null | undefined
): string {
  return lastFirst(name) || UNNAMED_STUDENT;
}

const nameCollator = new Intl.Collator(undefined, {
  sensitivity: 'base',
  numeric: true,
});

export function compareNameText(a: string, b: string): number {
  return nameCollator.compare(a, b);
}

export function compareLastFirst(
  a: PersonName | null | undefined,
  b: PersonName | null | undefined
): number {
  const x = nameParts(a);
  const y = nameParts(b);
  const xEmpty = !x.first && !x.last;
  const yEmpty = !y.first && !y.last;
  if (xEmpty !== yEmpty) return xEmpty ? 1 : -1;
  return (
    nameCollator.compare(x.last || x.first, y.last || y.first) ||
    nameCollator.compare(x.first, y.first)
  );
}
