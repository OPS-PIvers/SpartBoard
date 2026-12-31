import type { Firestore } from 'firebase-admin/firestore';
import {
  encodeResponseKeySegment,
  pinIndexKey,
  quizPinKeySegment,
} from './classlinkShared';
import { qualifyClassId } from './shared/districtClassId';
import { stringsIn } from './utils/guards';

const isId = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= 128 &&
  !value.includes('/');

export function seatPinIndexKey(
  responseId: string,
  response: Record<string, unknown>
): { period: string; key: string } | null {
  const m = /^pin-([a-z0-9_]+)-([a-z0-9_]+)$/.exec(responseId);
  if (!m) return null;
  const raw = typeof response.pin === 'string' ? response.pin : '';
  const pin =
    raw &&
    (encodeResponseKeySegment(raw) === m[2] || quizPinKeySegment(raw) === m[2])
      ? raw
      : m[2];
  return { period: m[1], key: pinIndexKey(m[1], pin) };
}

export async function isUnrosteredPinSeat(
  db: Firestore,
  session: Record<string, unknown>,
  responseId: string,
  callerUid: string,
  response: Record<string, unknown>
): Promise<boolean> {
  if (responseId === callerUid) return false;
  const rosterIds = stringsIn(session.rosterIds).filter(isId);
  if (rosterIds.length === 0 || stringsIn(session.classIds).length === 0)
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
  const orgId = typeof session.orgId === 'string' ? session.orgId : null;
  const periodOf = (classId: string): unknown => {
    if (typeof byClass !== 'object' || byClass === null) return undefined;
    const periods = byClass as Record<string, unknown>;
    return periods[classId] ?? periods[qualifyClassId(orgId, classId)];
  };
  let candidates = [...linked].filter(([, classId]) => {
    const period = periodOf(classId);
    return (
      typeof period === 'string' &&
      encodeResponseKeySegment(period) === seat.period
    );
  });
  if (candidates.length === 0) {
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
  if (indexed.some((r) => !r.committed)) return false;
  return !indexed.some((r) => r.hit);
}
