import { useCallback, useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { MiniAppItem } from '@/types';
import { logError } from '@/utils/logError';

type Fetched =
  | {
      key: string;
      html: string;
      htmlFile?: MiniAppItem['htmlFile'];
      fields: Pick<
        MiniAppItem,
        'collectsResults' | 'manifest' | 'submitCheck'
      > | null;
    }
  | { key: string; failed: true };

export interface ActiveAppHtml {
  app: MiniAppItem | null;
  loading: boolean;
  error: boolean;
  deleted: boolean;
  unavailable: boolean;
  retry: () => void;
}

export function useActiveAppHtml(
  activeApp: MiniAppItem | null,
  uid: string | undefined
): ActiveAppHtml {
  const id = activeApp?.id;
  const slim = !!activeApp && !!id && !activeApp.html && !activeApp.htmlFile;
  const key = slim && uid ? `${uid}/${id}` : null;
  const [fetched, setFetched] = useState<Fetched | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!key || !uid || !id) return;
    let live = true;
    getDoc(doc(db, 'users', uid, 'miniapps', id)).then(
      (snap) => {
        const data = snap.exists() ? (snap.data() as Partial<MiniAppItem>) : {};
        if (live)
          setFetched({
            key,
            html: data.html ?? '',
            ...(data.htmlFile ? { htmlFile: data.htmlFile } : {}),
            fields: !snap.exists()
              ? null
              : {
                  ...(data.collectsResults !== undefined
                    ? { collectsResults: data.collectsResults }
                    : {}),
                  ...(data.manifest ? { manifest: data.manifest } : {}),
                  ...(data.submitCheck
                    ? { submitCheck: data.submitCheck }
                    : {}),
                },
          });
      },
      (err) => {
        logError('useActiveAppHtml', err);
        if (live) setFetched({ key, failed: true });
      }
    );
    return () => {
      live = false;
    };
  }, [key, uid, id, attempt]);

  const retry = useCallback(() => {
    setFetched(null);
    setAttempt((n) => n + 1);
  }, []);

  const base = { retry, deleted: false, unavailable: false };
  if (!key || !activeApp)
    return { ...base, app: activeApp, loading: false, error: false };
  if (fetched?.key !== key)
    return { ...base, app: activeApp, loading: true, error: false };
  if ('failed' in fetched)
    return { ...base, app: activeApp, loading: false, error: true };
  const { html, htmlFile, fields } = fetched;
  const {
    collectsResults: _results,
    manifest: _manifest,
    submitCheck: _check,
    ...rest
  } = activeApp;
  const kept = fields ? rest : activeApp;
  const isOwn = activeApp.libraryOwnerUid === uid;
  return {
    ...base,
    deleted: !fields && isOwn,
    unavailable: !fields && !isOwn,
    app: {
      ...kept,
      html,
      ...(htmlFile ? { htmlFile } : {}),
      ...(fields ?? {}),
    },
    loading: false,
    error: false,
  };
}
