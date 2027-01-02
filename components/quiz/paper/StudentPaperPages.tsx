import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FileScan, RotateCw } from 'lucide-react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import {
  PAPER_PAGE_CALLABLE,
  type GetPaperPageCall,
  type GetPaperPageRequest,
  type GetPaperPageResponse,
} from '@/utils/paperWritten';
import { WidgetSkeleton } from '@/components/common/PageSkeleton';
import { storedImageSize } from '@/utils/imageSize';

const callStudentPaperPage: GetPaperPageCall = async (req) => {
  const call = httpsCallable<GetPaperPageRequest, GetPaperPageResponse>(
    functions,
    PAPER_PAGE_CALLABLE
  );
  return (await call(req)).data;
};

type PageState =
  | { kind: 'loading' }
  | { kind: 'ready'; url: string }
  | { kind: 'error'; permanent: boolean };

function isRefusal(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return code === 'functions/permission-denied' || code === 'permission-denied';
}

export interface StudentPaperPagesProps {
  sessionId: string;
  responseKey: string;
  pages: {
    page: number;
    artifactId: string;
    width?: number;
    height?: number;
  }[];
  loadPage?: GetPaperPageCall;
}

export const StudentPaperPages: React.FC<StudentPaperPagesProps> = ({
  sessionId,
  responseKey,
  pages,
  loadPage = callStudentPaperPage,
}) => {
  const { t } = useTranslation();
  const tp = (key: string, params?: Record<string, unknown>) =>
    t(`quizMediaResponse.paperReview.${key}`, params);
  const [reloadNonce, setReloadNonce] = useState(0);
  const pageKey = pages.map((p) => `${p.page}:${p.artifactId}`).join(',');
  const baseKey = [sessionId, responseKey, pageKey].join('|');
  const reqKey = `${baseKey}|${reloadNonce}`;
  const [result, setResult] = useState<{
    key: string;
    byPage: Record<number, PageState>;
  }>();
  const [shownFor, setShownFor] = useState<string>();
  const current = result?.key === reqKey ? result : undefined;

  useEffect(() => {
    let cancelled = false;
    const pageNumbers = pageKey
      ? pageKey.split(',').map((entry) => Number(entry.split(':')[0]))
      : [];
    const set = (page: number, next: PageState) => {
      if (cancelled) return;
      setShownFor(baseKey);
      setResult((prev) => ({
        key: reqKey,
        byPage: { ...(prev?.key === reqKey ? prev.byPage : {}), [page]: next },
      }));
    };
    const load = (page: number): Promise<boolean> =>
      loadPage({ sessionId, responseKey, page })
        .then((res) => {
          set(
            page,
            res.status === 'ready'
              ? {
                  kind: 'ready',
                  url: `data:${res.mimeType};base64,${res.data}`,
                }
              : {
                  kind: 'error',
                  permanent:
                    res.reason === 'deleted' || res.reason === 'no-page',
                }
          );
          return true;
        })
        .catch((err: unknown) => {
          if (isRefusal(err)) return false;
          set(page, { kind: 'error', permanent: false });
          return true;
        });
    const [first, ...rest] = pageNumbers;
    if (first !== undefined) {
      void load(first).then((ok) => {
        if (ok && !cancelled) for (const page of rest) void load(page);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [loadPage, reqKey, baseKey, pageKey, sessionId, responseKey]);

  if (pages.length === 0 || shownFor !== baseKey) return null;

  const frame = 'border-slate-200 bg-white';
  const muted = 'text-slate-500';
  const subtle = 'text-slate-500';
  const anyRetry = pages.some((p) => {
    const s = current?.byPage[p.page];
    return s?.kind === 'error' && !s.permanent;
  });

  return (
    <section aria-label={tp('sheetHeading')} className="mt-8">
      <h2
        className={`mb-3 text-xs font-bold uppercase tracking-[0.14em] ${subtle}`}
      >
        {tp('sheetHeading')}
      </h2>
      <div className="flex flex-col gap-3">
        {pages.map(({ page, width, height }) => {
          const size = storedImageSize({ width, height });
          const state: PageState = current?.byPage[page] ?? { kind: 'loading' };
          return (
            <div
              key={page}
              className={`mx-auto w-full max-w-xl overflow-hidden rounded-lg border ${frame}`}
            >
              {state.kind === 'loading' && (
                <div
                  className={size ? undefined : 'aspect-[8.5/11]'}
                  style={
                    size
                      ? { aspectRatio: `${size.width} / ${size.height}` }
                      : undefined
                  }
                >
                  <WidgetSkeleton label={tp('sheetLoading')} />
                </div>
              )}
              {state.kind === 'error' && (
                <div
                  className={`flex h-24 items-center justify-center gap-1 text-xs font-semibold ${muted}`}
                >
                  <FileScan aria-hidden className="h-4 w-4" />
                  {tp('sheetUnavailable', { number: page })}
                </div>
              )}
              {state.kind === 'ready' && (
                <img
                  src={state.url}
                  alt={tp('sheetAlt', { number: page })}
                  width={size?.width}
                  height={size?.height}
                  className="block h-auto w-full bg-white"
                />
              )}
            </div>
          );
        })}
        {anyRetry && (
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            className="inline-flex items-center gap-1 self-center rounded-lg border px-3 py-2 text-xs font-bold border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
          >
            <RotateCw aria-hidden className="h-3.5 w-3.5" />
            {tp('reload')}
          </button>
        )}
      </div>
    </section>
  );
};
