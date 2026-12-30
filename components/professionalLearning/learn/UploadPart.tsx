import React, { useRef, useState } from 'react';
import { ExternalLink, Upload } from 'lucide-react';
import { tourFieldAttr } from '@/config/tourAnchors';
import { Button } from '@/components/common/Button';
import { useAuth } from '@/context/useAuth';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import { driveViewUrl, uploadDriveAsset } from '@/utils/driveAssetUpload';
import { viewAsBlocksWrite } from '@/utils/viewAsTab';
import { logError } from '@/utils/logError';
import {
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_NAME,
  type PartUpload,
} from '@/config/professionalLearningDelivery';

const UPLOAD_FOLDER = 'Assets/ProfessionalLearning';

interface Props {
  anchorKey: string;
  saving: boolean;
  onUploaded: (file: PartUpload) => Promise<unknown>;
}

export const UploadPart: React.FC<Props> = ({
  anchorKey,
  saving,
  onUploaded,
}) => {
  const { connectGoogleDrive } = useAuth();
  const { driveService } = useGoogleDrive();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = uploading || saving;

  const upload = async (file: File) => {
    if (!driveService || viewAsBlocksWrite()) return;
    setError(null);
    if (file.size > MAX_UPLOAD_BYTES) {
      setError('That file is too large. The limit is 200 MB.');
      return;
    }
    setUploading(true);
    try {
      const name = file.name.trim().slice(0, MAX_UPLOAD_NAME) || 'Upload';
      const saved = await uploadDriveAsset(driveService, {
        blob: file,
        name,
        folder: UPLOAD_FOLDER,
        audience: 'private',
      });
      await onUploaded({ id: saved.id, name, size: file.size });
    } catch (err) {
      logError('ProfessionalLearning upload part', err);
      setError("That file couldn't be uploaded. Try again.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="flex flex-col items-center gap-3 py-12 text-center">
      {driveService ? (
        <>
          <p className="text-sm text-slate-600">
            Your file is saved in your Google Drive.
          </p>
          {/* no-tour-anchor: hidden file input opened by the Upload file button */}
          <input
            ref={inputRef}
            type="file"
            aria-label="Upload file"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void upload(file);
            }}
          />
          <Button
            textCase="sentence"
            icon={<Upload className="h-4 w-4" />}
            isLoading={busy}
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            {...tourFieldAttr('learning.part-upload', 'learning', anchorKey)}
          >
            Upload file
          </Button>
        </>
      ) : (
        <Button
          textCase="sentence"
          onClick={() => void connectGoogleDrive()}
          {...tourFieldAttr(
            'learning.part-connect-drive',
            'learning',
            anchorKey
          )}
        >
          Connect Google Drive
        </Button>
      )}
      {error && (
        <p role="alert" className="text-sm font-medium text-brand-red-primary">
          {error}
        </p>
      )}
    </div>
  );
};

export const UploadedFile: React.FC<{
  file: PartUpload;
  anchorKey: string;
}> = ({ file, anchorKey }) => (
  <div className="flex justify-center py-12">
    <a
      href={driveViewUrl(encodeURIComponent(file.id))}
      target="_blank"
      rel="noopener noreferrer"
      className="flex max-w-full items-center gap-2 text-sm font-semibold text-brand-blue-primary hover:underline"
      {...tourFieldAttr('learning.part-uploaded-file', 'learning', anchorKey)}
    >
      <ExternalLink className="h-4 w-4 shrink-0" aria-hidden />
      <span className="break-all">{file.name}</span>
    </a>
  </div>
);
