import type { PaperSheetStimulus } from '@/types';
import { isDriveFileId } from './driveAppFolder';

export const SHEET_IMAGE_FOLDER = 'Assets/PaperSheetStimuli';

export const SHEET_IMAGE_FOLDERS = [SHEET_IMAGE_FOLDER, 'Assets/QuizStimuli'];

export function sheetImageFileIds(
  stimuli: readonly PaperSheetStimulus[]
): string[] {
  const ids = stimuli
    .filter((s) => s.source === 'image' && s.driveFileId)
    .map((s) => s.driveFileId as string)
    .filter(isDriveFileId);
  return [...new Set(ids)];
}

export async function findUnsharedSheetImages(
  stimuli: readonly PaperSheetStimulus[],
  isLinkShared: (fileId: string) => Promise<boolean>,
  isOwnSheetImage: (fileId: string) => Promise<boolean>
): Promise<PaperSheetStimulus[]> {
  const shared = new Map<string, boolean>();
  await Promise.all(
    sheetImageFileIds(stimuli).map(async (fileId) => {
      if (!(await isOwnSheetImage(fileId).catch(() => false))) return;
      shared.set(fileId, await isLinkShared(fileId).catch(() => true));
    })
  );
  return stimuli.filter(
    (s) => s.driveFileId && shared.get(s.driveFileId) === false
  );
}

export function shareSheetImagesPrompt(
  unshared: readonly PaperSheetStimulus[]
): string {
  const names = unshared.map((s) => `"${s.label}"`).join(', ');
  return unshared.length === 1
    ? `${names} is only visible to you, so it prints as an empty box for anyone else in this PLC.`
    : `${names} are only visible to you, so they print as empty boxes for anyone else in this PLC.`;
}

export async function shareSheetImages(
  unshared: readonly PaperSheetStimulus[],
  share: (fileId: string) => Promise<void>
): Promise<PaperSheetStimulus[]> {
  const failed: PaperSheetStimulus[] = [];
  for (const fileId of sheetImageFileIds(unshared)) {
    try {
      await share(fileId);
    } catch {
      failed.push(...unshared.filter((s) => s.driveFileId === fileId));
    }
  }
  return failed;
}
