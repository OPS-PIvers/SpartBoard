import { useSyncExternalStore } from 'react';
import { useAuth } from '@/context/useAuth';
import { useViewAsOutward } from '@/hooks/useViewAsOutward';
import { fetchWritingDraftHtml } from '@/hooks/useWritingResults';
import { GoogleDriveService } from '@/utils/googleDriveService';
import {
  exportWritingDocs,
  type WritingDocStudent,
} from '@/utils/writingDocExport';
import {
  readWritingDocExport,
  subscribeWritingDocExport,
  writeWritingDocExport,
  type WritingDocLink,
} from '@/utils/writingDocExportStore';
import { logError } from '@/utils/logError';

const ACCESS_ERROR =
  'Google Drive access is required to export. Please sign out and sign in again.';

export interface WritingDocExport {
  exporting: boolean;
  link: WritingDocLink | null;
  failed: WritingDocStudent[];
  error: string | null;
  locked: boolean;
  lockedTitle: string | undefined;
  available: boolean;
  run: (students: WritingDocStudent[]) => Promise<void>;
  retry: () => Promise<void>;
}

export function useWritingDocExport(
  sessionId: string,
  title: string,
  submitted: readonly WritingDocStudent[]
): WritingDocExport {
  const { ensureGoogleScope, refreshGoogleToken, isExternalUser } = useAuth();
  const outward = useViewAsOutward();
  const state = useSyncExternalStore(subscribeWritingDocExport, () =>
    readWritingDocExport(sessionId)
  );

  const exportDocs = async (students: WritingDocStudent[]): Promise<void> => {
    const busy = () => readWritingDocExport(sessionId).exporting;
    if (students.length === 0 || busy()) return;
    if (outward.active && !(await outward.confirm('Export to Docs'))) return;
    if (busy()) return;
    const previous = readWritingDocExport(sessionId);
    const asFolder = previous.asFolder || students.length > 1;
    const attempted = new Set(students.map((s) => s.studentUid));
    const untouched = previous.failed.filter(
      (f) => !attempted.has(f.studentUid)
    );
    writeWritingDocExport(sessionId, {
      ...previous,
      exporting: true,
      error: null,
    });
    try {
      const token = await ensureGoogleScope('drive.file', {
        interactive: true,
      });
      if (!token) {
        writeWritingDocExport(sessionId, { ...previous, error: ACCESS_ERROR });
        return;
      }
      const result = await exportWritingDocs({
        title,
        students,
        drive: new GoogleDriveService(token, refreshGoogleToken),
        loadHtml: (s) =>
          fetchWritingDraftHtml(sessionId, s.studentUid, s.draftId),
      });
      const url = asFolder ? result.folderUrl : result.docUrls[0];
      writeWritingDocExport(sessionId, {
        exporting: false,
        link: url ? { kind: asFolder ? 'folder' : 'doc', url } : previous.link,
        failed: [...untouched, ...result.failed],
        error: result.needsAccess ? ACCESS_ERROR : null,
        asFolder,
      });
    } catch (err) {
      logError('useWritingDocExport', err, { sessionId });
      writeWritingDocExport(sessionId, {
        ...previous,
        error: 'Export failed. Please try again.',
      });
    }
  };

  return {
    exporting: state.exporting,
    link: state.link,
    failed: state.failed,
    error: state.error,
    locked: outward.locked,
    lockedTitle: outward.lockedTitle,
    available: !isExternalUser,
    run: exportDocs,
    retry: () =>
      exportDocs(
        state.failed.map(
          (f) => submitted.find((s) => s.studentUid === f.studentUid) ?? f
        )
      ),
  };
}
