import React, { useRef } from 'react';
import { ExternalLink, Upload } from 'lucide-react';
import { tourFieldAttr } from '@/config/tourAnchors';
import { Button } from '@/components/common/Button';
import { useAuth } from '@/context/useAuth';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import { driveViewUrl, type DriveAssetDrive } from '@/utils/driveAssetUpload';
import { viewAsBlocksWrite } from '@/utils/viewAsTab';
import type { PartUpload } from '@/config/professionalLearningDelivery';
import type { PartUploadState } from './usePartUploads';

interface Props {
  anchorKey: string;
  upload: PartUploadState | undefined;
  onPick: (drive: DriveAssetDrive<{ id: string }>, file: File) => void;
  onRetry: () => void;
}

export const UploadPart: React.FC<Props> = ({
  anchorKey,
  upload,
  onPick,
  onRetry,
}) => {
  const { connectGoogleDrive } = useAuth();
  const { driveService } = useGoogleDrive();
  const inputRef = useRef<HTMLInputElement>(null);
  const busy = upload?.busy ?? false;
  const unsaved = upload?.failed ? upload.file : null;
  const error = upload?.error;

  if (upload?.saved && upload.file) {
    return <UploadedFile file={upload.file} anchorKey={anchorKey} />;
  }

  return (
    <div className="flex flex-col items-center gap-3 py-12 text-center">
      {unsaved ? (
        <>
          <p className="max-w-full break-all text-sm font-semibold text-slate-700">
            {unsaved.name}
          </p>
          <Button
            textCase="sentence"
            isLoading={busy}
            disabled={busy}
            onClick={() => {
              if (!viewAsBlocksWrite()) onRetry();
            }}
            {...tourFieldAttr(
              'learning.part-upload-retry',
              'learning',
              anchorKey
            )}
          >
            Try again
          </Button>
        </>
      ) : driveService ? (
        <>
          <p className="text-sm text-slate-600">
            Files save to your Google Drive.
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
              if (file && !viewAsBlocksWrite()) onPick(driveService, file);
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
