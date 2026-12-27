export const emailList = (raw: unknown): string[] => {
  if (!Array.isArray(raw)) return [];
  return [
    ...new Set(
      raw
        .filter((e): e is string => typeof e === 'string')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
    ),
  ];
};

export const excludedEmails = (d: unknown): string[] => {
  const raw =
    d && typeof d === 'object'
      ? (d as { excludedUsers?: unknown }).excludedUsers
      : undefined;
  return emailList(raw);
};

export const isExcludedFrom = (
  d: unknown,
  email: string | null | undefined
): boolean => {
  const lower = (email ?? '').trim().toLowerCase();
  return !!lower && excludedEmails(d).includes(lower);
};
