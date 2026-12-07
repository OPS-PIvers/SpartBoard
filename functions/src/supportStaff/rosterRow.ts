// The student's row in a teacher's class list, read from the teacher's Drive with their offline grant.
import axios from 'axios';
import type { Firestore } from 'firebase-admin/firestore';
import {
  DRIVE_FILE_SCOPE,
  refreshGoogleAccessTokenForUid,
} from '../googleOAuth';
import type { PaperCopySeat, RosterRowLookup } from './run';

type Doc = Record<string, unknown>;

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_TIMEOUT_MS = 20000;

const isDoc = (v: unknown): v is Doc =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Finds the row ClassLink linked to this student; pin and email never leave this file. */
export function rosterRowOf(
  rosterId: string,
  file: unknown,
  studentSourcedId: string
): PaperCopySeat | null {
  const list = Array.isArray(file)
    ? file
    : isDoc(file) && Array.isArray(file.students)
      ? file.students
      : [];
  const row = list.find(
    (s): s is Doc =>
      isDoc(s) &&
      typeof s.id === 'string' &&
      s.id.length > 0 &&
      s.classLinkSourcedId === studentSourcedId
  );
  if (!row) return null;
  return {
    rosterId,
    studentId: row.id as string,
    firstName: typeof row.firstName === 'string' ? row.firstName : '',
    lastName: typeof row.lastName === 'string' ? row.lastName : '',
  };
}

export function liveRosterRow(db: Firestore): RosterRowLookup {
  return async (teacherUid, rosterId, studentSourcedId) => {
    const roster = (
      await db.doc(`users/${teacherUid}/rosters/${rosterId}`).get()
    ).data();
    const fileId: unknown = roster?.driveFileId;
    if (typeof fileId !== 'string' || !fileId) return null;
    try {
      const { accessToken } = await refreshGoogleAccessTokenForUid(teacherUid, {
        scope: DRIVE_FILE_SCOPE,
      });
      const res = await axios.get<unknown>(
        `${DRIVE_API}/files/${encodeURIComponent(fileId)}`,
        {
          params: { alt: 'media' },
          headers: { Authorization: `Bearer ${accessToken}` },
          timeout: DRIVE_TIMEOUT_MS,
        }
      );
      return rosterRowOf(rosterId, res.data, studentSourcedId);
    } catch {
      return null;
    }
  };
}
