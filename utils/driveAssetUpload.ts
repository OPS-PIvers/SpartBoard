import type { DriveFile, GoogleDriveService } from './googleDriveService';

export const DRIVE_UPLOAD_FOLDERS = [
  'Assets/Backgrounds',
  'Assets/DisplayImages',
  'Assets/HotspotImages',
  'Assets/MiniApps',
  'Assets/PDFs',
  'Assets/PaperSheetStimuli',
  'Assets/ProfessionalLearning',
  'Assets/QuizAudio',
  'Assets/QuizStimuli',
  'Assets/QuizSupports',
  'Assets/Screenshots',
  'Assets/Stickers',
  'Assets/StudentPhotos',
  'Backgrounds',
  'Drawings',
];

export type DriveAssetAudience =
  | { audience: 'anyone' }
  | { audience: 'domain'; domain: string | undefined }
  | { audience: 'private' };

export interface DriveAssetDrive<F extends { id: string } = DriveFile> {
  uploadFile: (
    file: Blob,
    fileName: string,
    folderPath?: string,
    appProperties?: Record<string, string>,
    options?: { fixedTime?: string }
  ) => Promise<F>;
  makePublic: (fileId: string, domain?: string) => Promise<void>;
  deleteFile: (fileId: string) => Promise<void>;
}

export type UploadDriveAssetOptions = {
  blob: Blob;
  name: string;
  folder: string;
  appProperties?: Record<string, string>;
  fixedTime?: string;
} & DriveAssetAudience;

export type CopyDriveAssetOptions = {
  fileId: string;
  name: string;
  folder: string;
} & DriveAssetAudience;

export const driveImageUrl = (id: string): string =>
  `https://lh3.googleusercontent.com/d/${id}`;

export const driveViewUrl = (id: string): string =>
  `https://drive.google.com/file/d/${id}/view`;

export const drivePreviewUrl = (id: string): string =>
  `https://drive.google.com/file/d/${id}/preview`;

async function shareOrRemove(
  drive: DriveAssetDrive<{ id: string }>,
  fileId: string,
  audience: DriveAssetAudience
): Promise<void> {
  if (audience.audience === 'private') return;
  try {
    await drive.makePublic(
      fileId,
      audience.audience === 'domain' ? audience.domain : undefined
    );
  } catch (error) {
    await drive.deleteFile(fileId).catch(() => undefined);
    throw error;
  }
}

export async function uploadDriveAsset<F extends { id: string } = DriveFile>(
  drive: DriveAssetDrive<F>,
  opts: UploadDriveAssetOptions
): Promise<F> {
  const file = opts.fixedTime
    ? await drive.uploadFile(
        opts.blob,
        opts.name,
        opts.folder,
        opts.appProperties,
        {
          fixedTime: opts.fixedTime,
        }
      )
    : opts.appProperties
      ? await drive.uploadFile(
          opts.blob,
          opts.name,
          opts.folder,
          opts.appProperties
        )
      : await drive.uploadFile(opts.blob, opts.name, opts.folder);
  await shareOrRemove(drive, file.id, opts);
  return file;
}

export async function copyDriveAsset(
  drive: DriveAssetDrive & Pick<GoogleDriveService, 'copyFile'>,
  opts: CopyDriveAssetOptions
): Promise<DriveFile> {
  const copy = await drive.copyFile(opts.fileId, opts.name, opts.folder);
  await shareOrRemove(drive, copy.id, opts);
  return copy;
}
