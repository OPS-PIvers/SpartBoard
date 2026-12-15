import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { tourAttr } from '@/config/tourAnchors';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import { useDriveReconnected } from '@/hooks/useDriveReconnected';
import { useDashboard } from '@/context/useDashboard';
import { useAuth } from '@/context/useAuth';
import { logError } from '@/utils/logError';
import { ImagePicker } from '@/components/common/imagePicker/ImagePicker';
import { BackgroundThumbnail } from './BackgroundThumbnail';
import type { BackgroundItem } from './backgroundsHelpers';
import { Spinner } from '@/components/common/Spinner';

const MAX_BYTES = 5 * 1024 * 1024;

interface BackgroundsUploadsPanelProps {
  activeBackground?: string;
}

export const BackgroundsUploadsPanel: React.FC<
  BackgroundsUploadsPanelProps
> = ({ activeBackground }) => {
  const { t } = useTranslation();
  const {
    uploadBackgroundToDrive,
    getUserBackgroundsFromDrive,
    isInitialized,
  } = useGoogleDrive();
  const { setBackground, addToast } = useDashboard();
  const {
    favoriteBackgrounds,
    toggleFavoriteBackground,
    recordRecentBackground,
  } = useAuth();

  /**
   * Apply an upload and record it as a recent. Fire-and-forget on the
   * record — a failed Firestore write should not block the visual change
   * the user already saw on screen.
   */
  const applyUpload = (url: string) => {
    setBackground(url);
    recordRecentBackground(url).catch((err) => {
      logError('BackgroundsUploadsPanel.applyUpload.recordRecent', err);
    });
  };

  const [userUploads, setUserUploads] = useState<string[]>([]);
  const [loadingUploads, setLoadingUploads] = useState(false);
  const [hasFetchedDrive, setHasFetchedDrive] = useState(false);

  useEffect(() => {
    if (!isInitialized || hasFetchedDrive) return;
    let cancelled = false;
    const fetch = async () => {
      setLoadingUploads(true);
      try {
        const urls = await getUserBackgroundsFromDrive();
        if (!cancelled) setUserUploads(urls);
      } catch (err) {
        logError('BackgroundsUploadsPanel.fetch', err);
        if (!cancelled)
          addToast('Failed to load past backgrounds from Drive', 'error');
      } finally {
        if (!cancelled) {
          setHasFetchedDrive(true);
          setLoadingUploads(false);
        }
      }
    };
    void fetch();
    return () => {
      cancelled = true;
    };
  }, [isInitialized, hasFetchedDrive, getUserBackgroundsFromDrive, addToast]);

  useDriveReconnected(() => setHasFetchedDrive(false));

  // The picker shows its own errors; a saved file also joins the uploads grid.
  const uploadToDrive = async (file: File): Promise<string> => {
    const url = await uploadBackgroundToDrive(file);
    setUserUploads((prev) => [url, ...prev]);
    addToast('Custom background saved to your Drive', 'success');
    return url;
  };

  const handleToggleFavorite = (id: string) => {
    toggleFavoriteBackground(id).catch((err) => {
      logError('BackgroundsUploadsPanel.toggleFavorite', err);
      addToast(
        t('backgrounds.favoriteSaveFailed', {
          defaultValue: 'Could not update favorites. Try again.',
        }),
        'error'
      );
    });
  };

  // Build BackgroundItem shapes from the raw URL list so the shared
  // BackgroundThumbnail component can render them with the favorite affordance.
  const uploadItems: BackgroundItem[] = userUploads.map((url) => ({
    id: url,
    label: t('backgrounds.uploadedImage', { defaultValue: 'Uploaded image' }),
    type: 'upload' as const,
    thumbnailUrl: url,
    tags: [],
  }));

  return (
    <div className="flex flex-col gap-4 p-4">
      <div>
        <ImagePicker
          upload={uploadToDrive}
          onChange={applyUpload}
          maxBytes={MAX_BYTES}
          disabled={!isInitialized}
          tourScope={{ type: 'backgrounds', field: 'upload' }}
          tourOverrides={{ upload: tourAttr('backgrounds.upload') }}
        />
        {!isInitialized && (
          <p className="text-xxs text-slate-400 mt-2 text-center">
            {t('backgrounds.driveNotConnected', {
              defaultValue: 'Google Drive must be connected to upload.',
            })}
          </p>
        )}
      </div>

      {loadingUploads ? (
        <div className="flex items-center justify-center py-8 text-slate-400 text-sm">
          <Spinner size="sm" className="mr-2" />
          {t('backgrounds.loadingUploads', {
            defaultValue: 'Loading your uploads…',
          })}
        </div>
      ) : uploadItems.length === 0 ? (
        <p className="text-center text-sm text-slate-400 py-8">
          {t('backgrounds.noUploadsYet', {
            defaultValue: 'You have not uploaded any backgrounds yet.',
          })}
        </p>
      ) : (
        <div className="grid grid-cols-4 gap-3">
          {uploadItems.map((item, index) => (
            <BackgroundThumbnail
              key={item.id}
              position={index + 1}
              item={item}
              isActive={item.id === activeBackground}
              isFavorite={favoriteBackgrounds.includes(item.id)}
              onSelect={applyUpload}
              onToggleFavorite={handleToggleFavorite}
            />
          ))}
        </div>
      )}
    </div>
  );
};
