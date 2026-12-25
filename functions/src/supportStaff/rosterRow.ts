import axios from 'axios';
import type { Firestore } from 'firebase-admin/firestore';
import {
  DRIVE_FILE_SCOPE,
  refreshGoogleAccessTokenForUid,
} from '../googleOAuth';
import type { PaperCopySeat, RosterRowLookup } from './run';
import { isRecord } from '../utils/guards';

type Doc = Record<string, unknown>;

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_TIMEOUT_MS = 20000;

export function rosterRowOf(
  rosterId: string,
  file: unknown,
  studentSourcedId: string
): PaperCopySeat | null {
  const list = Array.isArray(file)
    ? file
    : isRecord(file) && Array.isArray(file.students)
      ? file.students
      : [];
  const row = list.find(
    (s): s is Doc =>
      isRecord(s) &&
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
