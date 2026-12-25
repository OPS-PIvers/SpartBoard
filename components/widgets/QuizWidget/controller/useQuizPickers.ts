import { useCallback, useMemo, useRef } from 'react';
import { QuizData } from '@/types';
import { useGooglePicker } from '@/hooks/useGooglePicker';
import {
  attachDocumentImages as attachImagesToQuiz,
  driveStimulusUploader,
  type ExtractedImage,
} from '@/utils/quizDocumentImport';
import { useImageCompression } from '@/hooks/useImageCompression';
import { needsWordExport } from '@/utils/quizDocumentImport/limits';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';

import type { DashboardContextValue } from '@/context/DashboardContextValue';
import type { AuthContextType } from '@/context/AuthContextValue';

interface UseQuizPickersArgs {
  ensureGoogleScope: AuthContextType['ensureGoogleScope'];
  addToast: DashboardContextValue['addToast'];
}

export const useQuizPickers = ({
  ensureGoogleScope,
  addToast,
}: UseQuizPickersArgs) => {
  const { openPicker } = useGooglePicker();
  const pickSheet = useCallback(async (): Promise<{ url: string } | null> => {
    const token = await ensureGoogleScope('drive.file', { interactive: true });
    if (!token) {
      throw new Error('Google Drive access is required. Please sign in again.');
    }
    const picked = await openPicker({ mode: 'sheets', token });
    if (!picked) return null;
    return { url: `https://docs.google.com/spreadsheets/d/${picked.id}/edit` };
  }, [ensureGoogleScope, openPicker]);

  const { getDriveFileAsBlob, getDriveDocumentAsBlob, driveService } =
    useGoogleDrive();
  const compressImage = useImageCompression();
  const pickScanFromDrive = useCallback(async (): Promise<File | null> => {
    const token = await ensureGoogleScope('drive.file', { interactive: true });
    if (!token) {
      throw new Error('Google Drive access is required. Please sign in again.');
    }
    const picked = await openPicker({ mode: 'scans', token });
    if (!picked) return null;
    const downloaded = await getDriveFileAsBlob(picked.id);
    if (!downloaded)
      throw new Error('Could not download that file from Drive.');
    return new File([downloaded.blob], downloaded.name || picked.name, {
      type: downloaded.mimeType || picked.mimeType,
    });
  }, [ensureGoogleScope, openPicker, getDriveFileAsBlob]);

  const pickDocument = useCallback(async (): Promise<{
    file: Blob;
    fileName: string;
  } | null> => {
    const token = await ensureGoogleScope('drive.file', { interactive: true });
    if (!token) {
      throw new Error('Google Drive access is required. Please sign in again.');
    }
    const picked = await openPicker({ mode: 'documents', token });
    if (!picked) return null;
    let downloaded = await getDriveDocumentAsBlob(picked.id, 'pdf');
    if (
      downloaded?.mimeType === 'application/pdf' &&
      picked.mimeType !== 'application/pdf'
    ) {
      const { pdfPageCount } =
        await import('@/utils/quizDocumentImport/pdfBrowserDeps');
      const { blob } = downloaded;
      if (await needsWordExport(() => pdfPageCount(blob))) {
        downloaded =
          (await getDriveDocumentAsBlob(picked.id, 'docx').catch(() => null)) ??
          downloaded;
      }
    }
    if (!downloaded)
      throw new Error('Could not download that file from Drive.');
    return {
      file: downloaded.blob,
      fileName: downloaded.name || picked.name,
    };
  }, [ensureGoogleScope, openPicker, getDriveDocumentAsBlob]);

  const documentImagesRef = useRef<readonly ExtractedImage[]>([]);
  const rememberDocumentImages = useCallback(
    (images: readonly ExtractedImage[]) => {
      documentImagesRef.current = images;
    },
    []
  );
  const latestDocumentImages = useCallback(() => documentImagesRef.current, []);

  const stimulusUploader = useMemo(
    () => driveStimulusUploader(driveService, compressImage),
    [driveService, compressImage]
  );

  const attachDocumentImages = useCallback(
    async (
      quiz: QuizData,
      createdNoun: 'quiz' | 'question bank' = 'quiz'
    ): Promise<QuizData> => {
      const images = documentImagesRef.current;
      const uploader = stimulusUploader;

      const skip = () => attachImagesToQuiz(quiz, [], uploader);
      if (images.length === 0) return skip();

      if (!driveService) {
        addToast(
          `Connect Google Drive to bring in the pictures. The ${createdNoun} was created without them.`,
          'warning'
        );
        return skip();
      }

      return attachImagesToQuiz(quiz, images, uploader);
    },
    [driveService, stimulusUploader, addToast]
  );

  return {
    driveService,
    getDriveFileAsBlob,
    pickSheet,
    pickScanFromDrive,
    pickDocument,
    rememberDocumentImages,
    latestDocumentImages,
    stimulusUploader,
    attachDocumentImages,
  };
};
