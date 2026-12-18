import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  where,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { VideoActivityResponse, VideoActivitySession } from '@/types';
import { responseInClass } from '@/utils/assignedStatus';
import { staysOpenAtClose } from '@/utils/staysOpenAtClose';
import { completionPatch } from '@/utils/videoActivityState';

const SESSIONS = 'video_activity_sessions';
const RESPONSES = 'responses';

type Gate = (s: VideoActivitySession | undefined) => boolean;

const isBlank = (r: VideoActivityResponse): boolean =>
  !Array.isArray(r.answers) || r.answers.length === 0;

export async function finalizeClassVideoResponses(
  sessionId: string,
  classKey: string,
  closedAt: number,
  now: number = Date.now()
): Promise<void> {
  const gate: Gate = (s) => {
    const row = s?.periodAccess?.[classKey];
    return row?.state === 'closed' && row.closedAt === closedAt;
  };
  const sessionRef = doc(db, SESSIONS, sessionId);
  const sessionSnap = await getDoc(sessionRef);
  if (!sessionSnap.exists()) return;
  const session = sessionSnap.data() as VideoActivitySession;
  if (!gate(session)) return;
  const label = session.periodAccess?.[classKey]?.label ?? '';

  const open = await getDocs(
    query(collection(sessionRef, RESPONSES), where('completedAt', '==', null))
  );
  const picked = open.docs.filter((d) => {
    const r = d.data() as VideoActivityResponse;
    return (
      responseInClass(r, classKey, label) &&
      !staysOpenAtClose(session, r, now, { blank: isBlank(r) })
    );
  });

  const results = await Promise.allSettled(
    picked.map((d) =>
      runTransaction(db, async (tx) => {
        const parent = await tx.get(sessionRef);
        if (!gate(parent.data() as VideoActivitySession | undefined)) return;
        const fresh = await tx.get(d.ref);
        if (!fresh.exists()) return;
        const r = fresh.data() as VideoActivityResponse;
        if (r.unlocked === true) return;
        const patch = completionPatch(r, now, {
          increment: (n: number) => (r.completedAttempts ?? 0) + n,
        });
        if (patch) tx.update(d.ref, patch);
      })
    )
  );
  const failed = results.find(
    (r): r is PromiseRejectedResult => r.status === 'rejected'
  );
  if (failed) throw failed.reason;
}

export async function finalizeRunVideoResponses(
  sessionId: string,
  teacherUid: string,
  closedAt: number,
  now: number = Date.now()
): Promise<void> {
  const sessionRef = doc(db, SESSIONS, sessionId);
  const assignmentRef = doc(
    db,
    'users',
    teacherUid,
    'video_activity_assignments',
    sessionId
  );
  const marked = (a: { closedAt?: number | null } | undefined) =>
    a?.closedAt === closedAt;
  if (!marked((await getDoc(assignmentRef)).data())) return;
  const sessionSnap = await getDoc(sessionRef);
  if (!sessionSnap.exists()) return;
  const session = sessionSnap.data() as VideoActivitySession;
  const open = await getDocs(
    query(collection(sessionRef, RESPONSES), where('completedAt', '==', null))
  );
  const picked = open.docs.filter((d) => {
    const r = d.data() as VideoActivityResponse;
    return !staysOpenAtClose(session, r, now, { blank: isBlank(r) });
  });
  const results = await Promise.allSettled(
    picked.map((d) =>
      runTransaction(db, async (tx) => {
        const a = await tx.get(assignmentRef);
        if (!marked(a.data())) return;
        const fresh = await tx.get(d.ref);
        if (!fresh.exists()) return;
        const r = fresh.data() as VideoActivityResponse;
        if (r.unlocked === true) return;
        const patch = completionPatch(r, now, {
          increment: (n: number) => (r.completedAttempts ?? 0) + n,
        });
        if (patch) tx.update(d.ref, patch);
      })
    )
  );
  const failed = results.find(
    (r): r is PromiseRejectedResult => r.status === 'rejected'
  );
  if (failed) throw failed.reason;
}
