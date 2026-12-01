import type { RandomNameFormat } from '@/types';

export interface NameParts {
  first: string;
  last: string;
}

/** One student's name in the teacher's chosen Display name format. */
export const formatStudentName = (
  { first, last }: NameParts,
  format: RandomNameFormat
): string => {
  const f = first.trim();
  const l = last.trim();
  if (!l || !f) return `${f} ${l}`.trim();
  switch (format) {
    case 'last-first':
      return `${l}, ${f}`;
    case 'first-initial':
      return `${f} ${l.charAt(0)}.`;
    case 'last-initial':
      return `${l}, ${f.charAt(0)}.`;
    case 'first':
      return f;
    default:
      return `${f} ${l}`;
  }
};

/** Maps each "First Last" result name to its display form; unknown names pass through. */
export const buildNameFormatter = (
  people: readonly NameParts[],
  format: RandomNameFormat
): ((name: string) => string) => {
  if (format === 'first-last') return (name) => name;
  const byFullName = new Map<string, string>();
  for (const person of people) {
    const full = `${person.first.trim()} ${person.last.trim()}`.trim();
    if (full && !byFullName.has(full)) {
      byFullName.set(full, formatStudentName(person, format));
    }
  }
  return (name) => byFullName.get(name) ?? name;
};
