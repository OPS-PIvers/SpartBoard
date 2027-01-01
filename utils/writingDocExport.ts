import { sanitizeQuizResponse } from '@/utils/security';
import { isDriveAuthError } from '@/utils/driveAuthErrors';
import { isGradable, type WritingResultRow } from '@/utils/writingGrading';
import { logError } from '@/utils/logError';

export interface WritingDocStudent {
  studentUid: string;
  name: string;
  draftId: string;
}

export interface WritingDocDrive {
  createGoogleDocFromHtml: (
    name: string,
    html: string,
    folderPath: string
  ) => Promise<{ id: string; webViewLink: string }>;
  getFolderPath: (path: string) => Promise<string>;
}

export interface WritingDocRun {
  docUrls: string[];
  folderUrl: string | null;
  failed: WritingDocStudent[];
  needsAccess: boolean;
}

export const writingDocStudents = (
  rows: readonly WritingResultRow[]
): WritingDocStudent[] =>
  rows.filter(isGradable).map((r) => ({
    studentUid: r.studentUid,
    name: r.name,
    draftId: r.response?.latestDraftId ?? '',
  }));

export const writingDocFolder = (title: string): string =>
  `Writing/${title.replace(/[/\\]+/g, '-').trim() || 'Writing'}`;

export const writingDocHtml = (html: string): string =>
  `<html><head><meta charset="utf-8"></head><body>${sanitizeQuizResponse(html)}</body></html>`;

export async function exportWritingDocs({
  title,
  students,
  drive,
  loadHtml,
}: {
  title: string;
  students: readonly WritingDocStudent[];
  drive: WritingDocDrive;
  loadHtml: (student: WritingDocStudent) => Promise<string>;
}): Promise<WritingDocRun> {
  const folder = writingDocFolder(title);
  const run: WritingDocRun = {
    docUrls: [],
    folderUrl: null,
    failed: [],
    needsAccess: false,
  };
  for (const [i, student] of students.entries()) {
    try {
      const file = await drive.createGoogleDocFromHtml(
        `${title} - ${student.name}`,
        writingDocHtml(await loadHtml(student)),
        folder
      );
      run.docUrls.push(file.webViewLink);
    } catch (err) {
      logError('exportWritingDocs', err);
      if (isDriveAuthError(err)) {
        run.needsAccess = true;
        run.failed.push(...students.slice(i));
        break;
      }
      run.failed.push(student);
    }
  }
  if (run.docUrls.length > 0) {
    try {
      run.folderUrl = `https://drive.google.com/drive/folders/${await drive.getFolderPath(folder)}`;
    } catch (err) {
      logError('exportWritingDocs.folder', err);
    }
  }
  return run;
}
