import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  type WriteBatch,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { QuizSession } from '@/types';

export const QUIZ_JOIN_CODES_COLLECTION = 'quiz_join_codes';
const POINTERS_SUBCOLLECTION = 'sessions';
const QUIZ_SESSIONS_COLLECTION = 'quiz_sessions';

const MAX_POINTERS_PER_CODE = 25;

export interface QuizSessionMatch {
  id: string;
  data: QuizSession;
}

export function joinCodeOwnerRef(code: string) {
  return doc(db, QUIZ_JOIN_CODES_COLLECTION, code);
}

export async function readJoinCodeOwner(
  normCode: string
): Promise<string | null> {
  if (!normCode) return null;
  const snap = await getDoc(joinCodeOwnerRef(normCode));
  const owner: unknown = snap.exists() ? snap.data().teacherUid : null;
  return typeof owner === 'string' && owner ? owner : null;
}

export function addJoinCodeOwnerToBatch(
  batch: WriteBatch,
  code: string,
  teacherUid: string,
  createdAt: number
): void {
  if (!code) return;
  batch.set(joinCodeOwnerRef(code), { teacherUid, createdAt });
}

export function joinCodePointerRef(code: string, sessionId: string) {
  return doc(
    db,
    QUIZ_JOIN_CODES_COLLECTION,
    code,
    POINTERS_SUBCOLLECTION,
    sessionId
  );
}

export function joinCodePointerData(
  sessionId: string,
  teacherUid: string,
  createdAt: number
) {
  return { sessionId, teacherUid, createdAt };
}

export function addJoinCodePointerToBatch(
  batch: WriteBatch,
  code: string,
  sessionId: string,
  teacherUid: string,
  createdAt: number
): void {
  if (!code) return;
  batch.set(
    joinCodePointerRef(code, sessionId),
    joinCodePointerData(sessionId, teacherUid, createdAt)
  );
}

export function deleteJoinCodePointerFromBatch(
  batch: WriteBatch,
  code: string,
  sessionId: string
): void {
  if (!code) return;
  batch.delete(joinCodePointerRef(code, sessionId));
}

export async function lookupSessionIdsByCode(
  normCode: string
): Promise<string[]> {
  if (!normCode) return [];
  const snap = await getDocs(
    query(
      collection(
        db,
        QUIZ_JOIN_CODES_COLLECTION,
        normCode,
        POINTERS_SUBCOLLECTION
      ),
      orderBy('createdAt', 'desc'),
      limit(MAX_POINTERS_PER_CODE)
    )
  );
  return snap.docs.map((d) => d.id);
}

async function sessionsByPointer(
  normCode: string
): Promise<QuizSessionMatch[]> {
  const ids = await lookupSessionIdsByCode(normCode);
  if (ids.length === 0) return [];
  const snaps = await Promise.all(
    ids.map((id) => getDoc(doc(db, QUIZ_SESSIONS_COLLECTION, id)))
  );
  return snaps
    .filter((s) => s.exists())
    .map((s) => ({ id: s.id, data: s.data() as QuizSession }));
}

export async function findQuizSessionsByCode(
  normCode: string,
  teacherUid?: string
): Promise<QuizSessionMatch[]> {
  if (!normCode) return [];
  const [owner, matches] = await Promise.all([
    readJoinCodeOwner(normCode),
    sessionsByPointer(normCode),
  ]);
  if (owner && teacherUid && teacherUid !== owner) return [];
  const ownerUid = owner ?? teacherUid;
  if (ownerUid) return matches.filter((m) => m.data.teacherUid === ownerUid);
  const teachers = new Set(matches.map((m) => m.data.teacherUid));
  return teachers.size > 1 ? [] : matches;
}
