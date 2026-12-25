import { useCallback, useEffect, useMemo } from 'react';
import { useAuth } from '@/context/useAuth';
import { GoogleDriveService } from '@/utils/googleDriveService';
import {
  driveImageUrl,
  driveViewUrl,
  uploadDriveAsset,
} from '@/utils/driveAssetUpload';
import { MAX_BACKGROUND_IMAGE_DIMENSION } from '@/utils/imageCompression';
import { useImageCompression } from './useImageCompression';
import { isDriveAuthError, onDriveTokenChange } from '@/utils/driveAuthErrors';
import { APP_NAME } from '@/config/constants';
import { DRIVE_APP_FOLDER, IS_DEV_PROJECT } from '@/config/devProject';
import { viewAsSuppressesBackgroundWrites } from '@/utils/viewAsTab';

const BACKGROUNDS_FOLDER = 'Backgrounds';
const DRAWINGS_FOLDER = 'Drawings';
const LEGACY_FOLDER_NAME = 'SPART Board';
const MIGRATION_COMPLETED_FLAG = 'true';
const migrationKey = (uid: string) => `spart_drive_folder_migrated_v2_${uid}`;

export { setDriveAuthErrorHandler } from '@/utils/driveAuthErrors';

export const useGoogleDrive = () => {
  const { googleAccessToken, refreshGoogleToken, user } = useAuth();
  const compressImage = useImageCompression();

  const driveService = useMemo(() => {
    if (!googleAccessToken) return null;
    return new GoogleDriveService(googleAccessToken, refreshGoogleToken);
  }, [googleAccessToken, refreshGoogleToken]);

  const userDomain = user?.email?.split('@')[1];
  const isConnected = !!googleAccessToken;

  useEffect(() => {
    onDriveTokenChange(googleAccessToken);
  }, [googleAccessToken]);

  useEffect(() => {
    if (
      IS_DEV_PROJECT ||
      !driveService ||
      !user?.uid ||
      viewAsSuppressesBackgroundWrites()
    )
      return;
    const key = migrationKey(user.uid);
    if (localStorage.getItem(key)) return;

    driveService
      .migrateAppFolderName(LEGACY_FOLDER_NAME, APP_NAME)
      .then(() => localStorage.setItem(key, MIGRATION_COMPLETED_FLAG))
      .catch((error) => {
        if (isDriveAuthError(error)) return;
        console.error('Failed to migrate Google Drive folder name:', error);
      });
  }, [driveService, user?.uid]);

  const uploadBackgroundToDrive = useCallback(
    async (file: File): Promise<string> => {
      if (!driveService) {
        throw new Error('Google Drive is not connected. Please sign in again.');
      }

      const image = await compressImage(file, {
        maxDimension: MAX_BACKGROUND_IMAGE_DIMENSION,
      });
      const driveFile = await uploadDriveAsset(driveService, {
        blob: image,
        name: image.name,
        folder: BACKGROUNDS_FOLDER,
        audience: 'anyone',
      });
      return driveImageUrl(driveFile.id);
    },
    [driveService, compressImage]
  );

  const getUserBackgroundsFromDrive = useCallback(async (): Promise<
    string[]
  > => {
    if (!driveService) return [];

    const appFolderId = await driveService.findFolder(DRIVE_APP_FOLDER);
    if (!appFolderId) return [];

    const bgFolderId = await driveService.findFolder(
      BACKGROUNDS_FOLDER,
      appFolderId
    );
    if (!bgFolderId) return [];

    const files = await driveService.listFiles(
      `mimeType contains 'image/' and '${bgFolderId}' in parents and trashed = false`,
      'createdTime desc'
    );

    return files.map((f) => `https://lh3.googleusercontent.com/d/${f.id}`);
  }, [driveService]);

  const saveDrawingToDrive = useCallback(
    async (blob: Blob, fileName: string): Promise<string> => {
      if (!driveService) {
        throw new Error('Google Drive is not connected. Please sign in again.');
      }

      const driveFile = await uploadDriveAsset(driveService, {
        blob,
        name: fileName,
        folder: DRAWINGS_FOLDER,
        audience: 'domain',
        domain: userDomain,
      });
      return driveViewUrl(driveFile.id);
    },
    [driveService, userDomain]
  );

  const getDriveFileTextContent = useCallback(
    async (fileId: string): Promise<string | null> => {
      if (!driveService) return null;
      try {
        const metadata = await driveService.getFileMetadata(fileId);
        const text = await driveService.exportFileText(
          fileId,
          metadata.mimeType
        );
        return text;
      } catch (error) {
        console.error('Failed to extract text from Drive file:', error);
        return null;
      }
    },
    [driveService]
  );

  const getDriveFileAsBlob = useCallback(
    async (
      fileId: string
    ): Promise<{ blob: Blob; mimeType: string; name: string } | null> => {
      if (!driveService) return null;
      try {
        return await driveService.downloadFileAsBlob(fileId);
      } catch (error) {
        console.error('Failed to download Drive file:', error);
        return null;
      }
    },
    [driveService]
  );

  const getDriveDocumentAsBlob = useCallback(
    async (
      fileId: string,
      googleDocAs: 'docx' | 'pdf' = 'docx'
    ): Promise<{ blob: Blob; mimeType: string; name: string } | null> => {
      if (!driveService) return null;
      try {
        return await driveService.downloadDocumentAsBlob(fileId, googleDocAs);
      } catch (error) {
        console.error('Failed to download Drive document:', error);
        return null;
      }
    },
    [driveService]
  );

  return {
    driveService,
    isConnected,
    isInitialized: isConnected,
    refreshGoogleToken,
    userDomain,
    uploadBackgroundToDrive,
    getUserBackgroundsFromDrive,
    getDriveFileTextContent,
    getDriveFileAsBlob,
    getDriveDocumentAsBlob,
    saveDrawingToDrive,
  };
};
