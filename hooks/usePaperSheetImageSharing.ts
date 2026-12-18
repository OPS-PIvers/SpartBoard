import { useCallback, useEffect, useMemo, useState } from 'react';
import type { PaperSheetStimulus } from '@/types';
import { useGoogleDrive } from './useGoogleDrive';
import {
  SHEET_IMAGE_FOLDERS,
  findUnsharedSheetImages,
  sheetImageFileIds,
  shareSheetImages,
} from '@/utils/paperSheetStimulusSharing';

export interface PaperSheetImageSharing {
  unshared: PaperSheetStimulus[];
  checking: boolean;
  share: () => Promise<PaperSheetStimulus[]>;
}

interface Checked {
  fileIds: string;
  unshared: PaperSheetStimulus[];
}

export function usePaperSheetImageSharing(
  stimuli: readonly PaperSheetStimulus[],
  inPlcGroup: boolean
): PaperSheetImageSharing {
  const { driveService } = useGoogleDrive();
  const [checked, setChecked] = useState<Checked | null>(null);
  const fileIds = sheetImageFileIds(stimuli).sort().join('|');
  const wanted = inPlcGroup && !!driveService && !!fileIds;

  useEffect(() => {
    if (!wanted || !driveService) return;
    let live = true;
    void findUnsharedSheetImages(
      stimuli,
      async (fileId) => {
        const permissions = await driveService.listFilePermissions(fileId);
        return permissions.some((p) => p.type === 'anyone');
      },
      (fileId) => driveService.isInAppFolder(fileId, SHEET_IMAGE_FOLDERS)
    ).then((unshared) => {
      if (live) setChecked({ fileIds, unshared });
    });
    return () => {
      live = false;
    };
    // `stimuli` is a new array on every keystroke; the Drive files are what
    // decide whether anything has to be looked up again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileIds, wanted, driveService]);

  const answered = checked?.fileIds === fileIds ? checked : null;
  const unshared = useMemo(
    () => (wanted && answered ? answered.unshared : []),
    [wanted, answered]
  );

  const share = useCallback(async (): Promise<PaperSheetStimulus[]> => {
    if (!driveService) return [...unshared];
    const failed = await shareSheetImages(unshared, (fileId) =>
      driveService.makePublic(fileId, undefined)
    );
    setChecked({ fileIds, unshared: failed });
    return failed;
  }, [driveService, unshared, fileIds]);

  return { unshared, checking: wanted && !answered, share };
}
