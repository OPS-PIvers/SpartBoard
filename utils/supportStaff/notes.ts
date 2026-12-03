// Client calls for Support notes (CASELOAD_REDESIGN.md C13 to C17). The text goes to the writer's Drive, never to Firestore.
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import type { GoogleDriveService } from '@/utils/googleDriveService';
import {
  SUPPORT_NOTES_DRIVE_FOLDER,
  SUPPORT_NOTE_MAX_TEXT,
  type SaveSupportNoteInput,
  type SupportNoteRow,
  type SupportNotesResult,
  type SupportNotesUnread,
} from './contract';

export interface NewSupportNote {
  studentSourcedId: string;
  text: string;
  /** Chosen teachers; absent means all of them. */
  teacherUids?: string[];
  replyTo?: string;
}

/** Where the Notes tab gets its data; the dev harness swaps in fixtures. */
export interface SupportNotesSource {
  load: (studentSourcedId: string) => Promise<SupportNotesResult>;
  /** Saves the text in the writer's Drive, then records where it is. */
  save: (note: NewSupportNote) => Promise<void>;
  /** Resolves false when the writer declines. */
  connectDrive: () => Promise<boolean>;
}

const call = <Req, Res>(name: string) =>
  httpsCallable<Req, Res>(functions, name, { timeout: 120_000 });

export const listSupportNotes = (studentSourcedId: string) =>
  call<{ studentSourcedId: string }, SupportNotesResult>('listSupportNotesV1')({
    studentSourcedId,
  }).then((r) => r.data);

export const getSupportNotesUnread = () =>
  call<Record<string, never>, SupportNotesUnread>('getSupportNotesUnreadV1')(
    {}
  ).then((r) => r.data);

/** The server refused the note because it can't read the writer's Drive. */
export const needsDrive = (err: unknown): boolean =>
  (err as { details?: { reason?: unknown } } | null)?.details?.reason ===
  'needs-drive';

const stamp = (ms: number) =>
  new Date(ms).toISOString().slice(0, 16).replace('T', ' ').replace(':', '.');

/** The file carries no student name, in its title or anywhere but the text the writer typed. */
export async function saveSupportNote(
  drive: GoogleDriveService,
  note: NewSupportNote,
  now: number = Date.now()
): Promise<void> {
  const text = note.text.trim().slice(0, SUPPORT_NOTE_MAX_TEXT);
  const file = await drive.uploadFile(
    new Blob([text], { type: 'text/plain' }),
    `Support note ${stamp(now)}.txt`,
    SUPPORT_NOTES_DRIVE_FOLDER
  );
  const input: SaveSupportNoteInput = {
    studentSourcedId: note.studentSourcedId,
    driveFileId: file.id,
    ...(note.teacherUids ? { teacherUids: note.teacherUids } : {}),
    ...(note.replyTo ? { replyTo: note.replyTo } : {}),
  };
  try {
    await call<SaveSupportNoteInput, { id: string }>('saveSupportNoteV1')(
      input
    );
  } catch (err) {
    // No pointer was recorded, so the file would be an orphan.
    await drive.trashFile(file.id).catch(() => undefined);
    throw err;
  }
}

export interface SupportNoteThread {
  note: SupportNoteRow;
  replies: SupportNoteRow[];
}

/** Notes newest first, each with its replies oldest first. */
export function threadSupportNotes(
  rows: readonly SupportNoteRow[]
): SupportNoteThread[] {
  const ids = new Set(rows.filter((r) => r.replyTo === null).map((r) => r.id));
  const threads = new Map<string, SupportNoteThread>();
  for (const r of rows)
    if (r.replyTo === null) threads.set(r.id, { note: r, replies: [] });
  for (const r of rows)
    if (r.replyTo !== null && ids.has(r.replyTo))
      threads.get(r.replyTo)?.replies.push(r);
  for (const t of threads.values()) t.replies.sort((a, b) => a.at - b.at);
  return [...threads.values()].sort((a, b) => b.note.at - a.note.at);
}

/** Unread notes across every student, for a sidebar count. */
export const unreadTotal = (byStudent: Record<string, number>): number =>
  Object.values(byStudent).reduce((sum, n) => sum + n, 0);
