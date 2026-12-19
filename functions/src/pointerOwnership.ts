export function isForeignPointer(
  pointer:
    | { sessionId?: unknown; teacherUid?: unknown; kind?: unknown }
    | null
    | undefined,
  expected: {
    sessionId?: string | null;
    teacherUid?: string | null;
    kind?: string | null;
  }
): boolean {
  if (!pointer) return false;
  const differs = (actual: unknown, want: string | null | undefined) =>
    !!want && typeof actual === 'string' && actual !== want;
  return (
    differs(pointer.sessionId, expected.sessionId) ||
    differs(pointer.teacherUid, expected.teacherUid) ||
    differs(pointer.kind, expected.kind)
  );
}
