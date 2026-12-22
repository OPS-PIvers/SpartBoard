const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const storedIds = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((id): id is string => typeof id === 'string')
    : [];

export const memberClassMap = (value: unknown): Record<string, string[]> => {
  const out: Record<string, string[]> = {};
  if (!isRecord(value)) return out;
  for (const [uid, ids] of Object.entries(value)) {
    const list = storedIds(ids);
    if (list.length > 0) out[uid] = list;
  }
  return out;
};

export const ownerClassIds = (entry: Record<string, unknown>): string[] => {
  const ids = storedIds(entry.classIds);
  return ids.length > 0
    ? ids
    : typeof entry.classId === 'string' && entry.classId
      ? [entry.classId]
      : [];
};

export const effectiveWallClassIds = (
  entry: Record<string, unknown>
): string[] => {
  const own = ownerClassIds(entry);
  if (own.length === 0) return [];
  return [
    ...new Set([
      ...own,
      ...Object.values(memberClassMap(entry.memberClassIds)).flat(),
    ]),
  ];
};

export const sessionClassTargets = (
  session: Record<string, unknown> | undefined
): string[] => [
  ...storedIds(session?.classIds),
  ...(typeof session?.classId === 'string' && session.classId
    ? [session.classId]
    : []),
];

export type RefuseAddedClassTargets = (
  next: readonly string[],
  previous: readonly string[]
) => Promise<string[]>;

export async function dropRefusedClassTargets(
  patch: Record<string, unknown>,
  stored: Record<string, unknown> | undefined,
  refuse: RefuseAddedClassTargets,
  vetted: readonly string[] = []
): Promise<string[]> {
  const merged = {
    classIds: 'classIds' in patch ? patch.classIds : stored?.classIds,
    classId: 'classId' in patch ? patch.classId : stored?.classId,
  };
  const refused = new Set(
    await refuse(sessionClassTargets(merged), [
      ...sessionClassTargets(stored),
      ...vetted,
    ])
  );
  if (refused.size === 0) return [];
  if ('classIds' in patch)
    patch.classIds = storedIds(patch.classIds).filter((id) => !refused.has(id));
  if (typeof patch.classId === 'string' && refused.has(patch.classId))
    delete patch.classId;
  return [...refused];
}
