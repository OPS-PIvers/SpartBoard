// Ties an anonymous PIN seat to the session's ClassLink rosters before it gets graded feedback.
import type { Firestore } from 'firebase-admin/firestore';
import {
  encodeResponseKeySegment,
  pinIndexKey,
  quizPinKeySegment,
} from './classlinkShared';

const isId = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= 128 &&
  !value.includes('/');

const asStringList = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((v): v is string => typeof v === 'string')
    : [];

/** The pin_index doc id a `pin-{period}-{pin}` seat names; the period comes from the doc id, which rules bind. */
export function seatPinIndexKey(
  responseId: string,
  response: Record<string, unknown>
): { period: string; key: string } | null {
  const m = /^pin-([a-z0-9_]+)-([a-z0-9_]+)$/.exec(responseId);
  if (!m) return null;
  const raw = typeof response.pin === 'string' ? response.pin : '';
  // The raw PIN keeps leading zeros the quiz key strips, as long as it is the one the key names.
  const pin =
    raw &&
    (encodeResponseKeySegment(raw) === m[2] || quizPinKeySegment(raw) === m[2])
      ? raw
      : m[2];
  return { period: m[1], key: pinIndexKey(m[1], pin) };
}

/** True for a PIN seat on a ClassLink-rostered session whose PIN none of its indexed ClassLink rosters holds. */
export async function isUnrosteredPinSeat(
  db: Firestore,
  session: Record<string, unknown>,
  responseId: string,
  callerUid: string,
  response: Record<string, unknown>
): Promise<boolean> {
  // A uid-keyed seat belongs to a signed-in or PIN-proven student.
  if (responseId === callerUid) return false;
  const rosterIds = asStringList(session.rosterIds).filter(isId);
  // Sessions without a ClassLink roster take any PIN, as the rules' pinOpen does.
  if (rosterIds.length === 0 || asStringList(session.classIds).length === 0)
    return false;
  const teacherUid = session.teacherUid;
  const seat = seatPinIndexKey(responseId, response);
  if (!isId(teacherUid) || !seat) return false;
  const rostersRef = db
    .collection('users')
    .doc(teacherUid)
    .collection('rosters');
  const rosterSnaps = await Promise.all(
    rosterIds.map((id) => rostersRef.doc(id).get())
  );
  const linked = new Map<string, string>();
  rosterSnaps.forEach((snap, i) => {
    const classId: unknown = snap.exists ? snap.get('classlinkClassId') : null;
    if (typeof classId === 'string' && classId)
      linked.set(rosterIds[i], classId);
  });
  const byClass = session.classPeriodByClassId;
  const periodOf = (classId: string): unknown =>
    typeof byClass === 'object' && byClass !== null
      ? (byClass as Record<string, unknown>)[classId]
      : undefined;
  // The seat's own ClassLink rosters, matched through the session's class periods.
  let candidates = [...linked].filter(([, classId]) => {
    const period = periodOf(classId);
    return (
      typeof period === 'string' &&
      encodeResponseKeySegment(period) === seat.period
    );
  });
  if (candidates.length === 0) {
    // A period that may belong to a local roster stays open; local rosters have no index.
    if (linked.size < rosterIds.length) return false;
    candidates = [...linked];
  }
  const indexed = await Promise.all(
    candidates.map(async ([id]) => {
      const index = rostersRef.doc(id).collection('pin_index');
      const [probe, hit] = await Promise.all([
        index.limit(1).get(),
        index.doc(seat.key).get(),
      ]);
      return { committed: !probe.empty, hit: hit.exists };
    })
  );
  // A roster whose index was never committed can't vouch either way.
  if (indexed.some((r) => !r.committed)) return false;
  return !indexed.some((r) => r.hit);
}
