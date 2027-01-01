import {
  hasModifiedVersion,
  type LevelledQuestion,
  type ModificationLevel,
} from './quizModificationLevels';

export const QUIZ_MODIFIED_COLLECTION = 'modified';
export const MODIFICATION_LEVELS: readonly ModificationLevel[] = [1, 2];
export const modifiedLevelDocId = (level: ModificationLevel): string =>
  `level${level}`;

const LEVEL_FIELDS = {
  1: [
    'modifiedText',
    'modifiedStimulusIds',
    'modifiedPromptAudio',
    'modifiedRubricSnapshot',
  ],
  2: ['modifiedLevel2'],
} as const;

const ALL_FIELDS: readonly string[] = [...LEVEL_FIELDS[1], ...LEVEL_FIELDS[2]];

export type ServedLevelledQuestion = LevelledQuestion & { id: string };

export interface ModifiedLevelDoc {
  questions: ({ id: string } & Record<string, unknown>)[];
}

export type ModifiedLevelDocs = Partial<
  Record<ModificationLevel, ModifiedLevelDoc | null>
>;

export function modifiedLevelDoc(
  questions: readonly ServedLevelledQuestion[],
  level: ModificationLevel
): ModifiedLevelDoc {
  return {
    questions: questions.flatMap((q) => {
      const parts = LEVEL_FIELDS[level].flatMap((field) =>
        q[field] === undefined ? [] : [[field, q[field]] as const]
      );
      return parts.length > 0
        ? [{ id: q.id, ...Object.fromEntries(parts) }]
        : [];
    }),
  };
}

export const servesModifiedVersion = (
  questions: readonly ServedLevelledQuestion[]
): boolean => questions.some((q) => hasModifiedVersion(q));

export function withoutModifiedParts<Q extends ServedLevelledQuestion>(
  questions: readonly Q[]
): Q[] {
  return questions.map((q) =>
    ALL_FIELDS.some((field) => field in q)
      ? (Object.fromEntries(
          Object.entries(q).filter(([field]) => !ALL_FIELDS.includes(field))
        ) as Q)
      : q
  );
}

export function withModifiedParts<Q extends ServedLevelledQuestion>(
  questions: Q[],
  docs: ModifiedLevelDocs
): Q[] {
  const partsById = new Map<string, Record<string, unknown>>();
  for (const level of MODIFICATION_LEVELS) {
    const entries: unknown = docs[level]?.questions;
    if (!Array.isArray(entries)) continue;
    for (const entry of entries as ModifiedLevelDoc['questions']) {
      const parts = partsById.get(entry.id) ?? {};
      for (const field of LEVEL_FIELDS[level])
        if (entry[field] !== undefined) parts[field] = entry[field];
      partsById.set(entry.id, parts);
    }
  }
  if (partsById.size === 0) return questions;
  return questions.map((q) => {
    const parts = partsById.get(q.id);
    return parts && !hasModifiedVersion(q) ? { ...q, ...parts } : q;
  });
}
