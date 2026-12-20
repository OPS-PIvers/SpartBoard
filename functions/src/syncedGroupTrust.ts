export function syncedGroupHasParticipant(
  group: Record<string, unknown> | undefined,
  uid: unknown
): boolean {
  if (!group || typeof uid !== 'string' || uid === '') return false;
  const participants = group.participants;
  return (
    typeof participants === 'object' &&
    participants !== null &&
    Object.prototype.hasOwnProperty.call(participants, uid)
  );
}
