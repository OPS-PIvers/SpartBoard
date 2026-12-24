import { useCallback, useContext } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import {
  compressImageForUpload,
  type ImageCompressionOptions,
} from '@/utils/imageCompression';

export type CompressImage = (
  file: File,
  options?: ImageCompressionOptions
) => Promise<File>;

export function useImageCompression(): CompressImage {
  const auth = useContext(AuthContext);
  const enabled = auth?.canAccessFeature?.('image-upload-compression') === true;
  return useCallback(
    (file, options) =>
      enabled ? compressImageForUpload(file, options) : Promise.resolve(file),
    [enabled]
  );
}
