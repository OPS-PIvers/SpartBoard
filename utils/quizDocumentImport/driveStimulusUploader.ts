import type { StimulusUploader } from './attachImages';
import type { ExtractedImage } from './types';
import { verifiedRaster } from './rasterPicture';
import {
  driveViewUrl,
  uploadDriveAsset,
  type DriveAssetDrive,
} from '../driveAssetUpload';

export const STIMULUS_FOLDER = 'Assets/QuizStimuli';

export type StimulusDrive = DriveAssetDrive<{ id: string }>;

export function driveStimulusUploader(
  drive: StimulusDrive | null
): StimulusUploader {
  return {
    upload: async (image: ExtractedImage) => {
      if (!drive) throw new Error('Google Drive is not connected.');
      const verified = await verifiedRaster(image.blob);
      if (!verified)
        throw new Error(
          "A picture couldn't be saved. Remove it and save again."
        );
      const safeName = image.name.replace(/[^\w.-]+/g, '_');
      const file = new File([verified.blob], safeName, {
        type: verified.contentType,
      });
      const driveFile = await uploadDriveAsset(drive, {
        blob: file,
        name: `stimulus-${Date.now()}-${safeName}`,
        folder: STIMULUS_FOLDER,
        audience: 'anyone',
      });
      return {
        driveFileId: driveFile.id,
        url: driveViewUrl(driveFile.id),
      };
    },
    remove: async (driveFileId: string) => {
      await drive?.deleteFile(driveFileId);
    },
  };
}
