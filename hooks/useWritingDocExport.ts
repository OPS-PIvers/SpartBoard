import { useState } from 'react';
import { useAuth } from '@/context/useAuth';
import { useViewAsOutward } from '@/hooks/useViewAsOutward';
import { fetchWritingDraftHtml } from '@/hooks/useWritingResults';
import { GoogleDriveService } from '@/utils/googleDriveService';
import {
  exportWritingDocs,
  type WritingDocStudent,
} from '@/utils/writingDocExport';
import { logError } from '@/utils/logError';

const ACCESS_ERROR =
  'Google Drive access is required to export. Please sign out and sign in again.';

export interface WritingDocLink {
  kind: 'doc' | 'folder';
  url: string;
}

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

interface Outcome {
  sessionId: string;
  link: WritingDocLink | null;
  failed: WritingDocStudent[];
  error: string | null;
  asFolder: boolean;
}

const EMPTY: Outcome = {
  sessionId: '',
  link: null,
  failed: [],
  error: null,
  asFolder: false,
};

export function useWritingDocExport(
  sessionId: string,
  title: string,
  submitted: readonly WritingDocStudent[]
): WritingDocExport {
  const { ensureGoogleScope, refreshGoogleToken, isExternalUser } = useAuth();
  const outward = useViewAsOutward();
  const [exporting, setExporting] = useState(false);
  const [saved, setOutcome] = useState<Outcome>(EMPTY);
  const outcome =
    saved.sessionId === sessionId ? saved : { ...EMPTY, sessionId };

  const exportDocs = async (students: WritingDocStudent[]): Promise<void> => {
    const previous = outcome;
    if (students.length === 0 || exporting) return;
    if (outward.active && !(await outward.confirm('Export to Docs'))) return;
    const asFolder = previous.asFolder || students.length > 1;
    const attempted = new Set(students.map((s) => s.studentUid));
    const untouched = previous.failed.filter(
      (f) => !attempted.has(f.studentUid)
    );
    setExporting(true);
    setOutcome({ ...previous, error: null });
    try {
      const token = await ensureGoogleScope('drive.file', {
        interactive: true,
      });
      if (!token) {
        setOutcome({ ...previous, error: ACCESS_ERROR });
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
      setOutcome({
        sessionId,
        link: url ? { kind: asFolder ? 'folder' : 'doc', url } : previous.link,
        failed: [...untouched, ...result.failed],
        error: result.needsAccess ? ACCESS_ERROR : null,
        asFolder,
      });
    } catch (err) {
      logError('useWritingDocExport', err, { sessionId });
      setOutcome({ ...previous, error: 'Export failed. Please try again.' });
    } finally {
      setExporting(false);
    }
  };

  return {
    exporting,
    link: outcome.link,
    failed: outcome.failed,
    error: outcome.error,
    locked: outward.locked,
    lockedTitle: outward.lockedTitle,
    available: !isExternalUser,
    run: exportDocs,
    retry: () =>
      exportDocs(
        outcome.failed.map(
          (f) => submitted.find((s) => s.studentUid === f.studentUid) ?? f
        )
      ),
  };
}
