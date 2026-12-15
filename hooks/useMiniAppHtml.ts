import { useCallback, useEffect, useState } from 'react';
import {
  isDriveHtml,
  loadMiniAppHtml,
  type MiniAppHtmlSource,
} from '@/utils/miniAppHtmlFile';

export type MiniAppHtmlState =
  | { status: 'ready'; html: string }
  | { status: 'loading' }
  | { status: 'error'; retry: () => void };

type Loaded = { id: string; html: string } | { id: string; failed: true };

/** A Mini App's HTML: inline right away, or downloaded from Drive (and saved on this device) for big apps. */
export function useMiniAppHtml(
  src: MiniAppHtmlSource | null | undefined
): MiniAppHtmlState {
  const fileId =
    src && isDriveHtml(src) ? (src.htmlFile?.driveFileId ?? null) : null;
  const bytes = src?.htmlFile?.bytes ?? 0;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!fileId) return;
    let live = true;
    loadMiniAppHtml({ driveFileId: fileId, bytes }).then(
      (html) => live && setLoaded({ id: fileId, html }),
      () => live && setLoaded({ id: fileId, failed: true })
    );
    return () => {
      live = false;
    };
  }, [fileId, bytes, attempt]);

  const retry = useCallback(() => {
    setLoaded(null);
    setAttempt((n) => n + 1);
  }, []);

  if (!fileId) return { status: 'ready', html: src?.html ?? '' };
  if (!loaded || loaded.id !== fileId) return { status: 'loading' };
  if ('failed' in loaded) return { status: 'error', retry };
  return { status: 'ready', html: loaded.html };
}
