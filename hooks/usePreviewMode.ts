import { useLayoutEffect, useState } from 'react';
import { isPreviewMode } from '@/utils/previewMode';

export const usePreviewMode = (): boolean => {
  const [previewMode] = useState(() => isPreviewMode());

  useLayoutEffect(() => {
    if (!previewMode || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    params.delete('preview');
    const search = params.toString();
    const cleanedUrl =
      window.location.pathname +
      (search ? `?${search}` : '') +
      window.location.hash;
    window.history.replaceState(null, '', cleanedUrl);
    // `previewMode` is captured at mount and never changes; stripping
    // already-stripped URL is a no-op idempotent operation, so a
    // StrictMode re-fire is safe.
  }, [previewMode]);

  return previewMode;
};
