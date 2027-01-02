import type { StimulusUploader } from './attachImages';
import type { ExtractedImage } from './types';
import { verifiedRaster } from './rasterPicture';
import {
  driveViewUrl,
  uploadDriveAsset,
  type DriveAssetDrive,
} from '../driveAssetUpload';
import { blobImageSize } from '../imageSize';

export const STIMULUS_FOLDER = 'Assets/QuizStimuli';

export type StimulusDrive = DriveAssetDrive<{ id: string }>;

export function driveStimulusUploader(
  drive: StimulusDrive | null,
  compressImage: (file: File) => Promise<File> = (file) => Promise.resolve(file)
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
      const picture = await compressImage(file);
      const driveFile = await uploadDriveAsset(drive, {
        blob: picture,
        name: `stimulus-${Date.now()}-${picture.name}`,
        folder: STIMULUS_FOLDER,
        audience: 'anyone',
      });
      return {
        driveFileId: driveFile.id,
        url: driveViewUrl(driveFile.id),
        ...(await blobImageSize(picture)),
      };
    },
    remove: async (driveFileId: string) => {
      await drive?.deleteFile(driveFileId);
    },
  };
}
