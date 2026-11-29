type Zone = 'hot' | 'bento' | 'home';

/** Sets or clears one student's zone, moving a shared legacy name key onto same-name students' own ids. */
export function applyAssignment<T extends Zone>(
  current: Record<string, Zone | null | undefined>,
  roster: { id: string; name: string }[],
  studentId: string,
  type: T | null
): Record<string, Zone | null | undefined> {
  const next = { ...current };
  const legacyName = roster.find((s) => s.id === studentId)?.name;
  if (legacyName && legacyName in next) {
    const legacyZone = next[legacyName];
    delete next[legacyName];
    for (const s of roster) {
      if (s.id !== studentId && s.name === legacyName && !(s.id in next)) {
        next[s.id] = legacyZone;
      }
    }
  }
  if (type === null) delete next[studentId];
  else next[studentId] = type;
  return next;
}
