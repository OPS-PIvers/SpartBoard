import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PAGE_HEIGHT_MM, PAGE_WIDTH_MM } from '@/utils/paperSheetLayout';
import type { PaperPreviewPage } from '@/utils/paperSheetPrint';
import { blobUrlsOf, inlineBlobUrls } from '@/utils/paperPreviewInline';

const PX_PER_MM = 96 / 25.4;
const PAGE_W_PX = PAGE_WIDTH_MM * PX_PER_MM;
const PAGE_H_PX = PAGE_HEIGHT_MM * PX_PER_MM;
export type PaperPreviewZoom = 'page' | 'width' | 1 | 1.5 | 2;
const GAP_PX = 16;
function useBoxSize(): [
  React.RefObject<HTMLDivElement | null>,
  { width: number; height: number },
] {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize((prev) =>
        prev.width === width && prev.height === height
          ? prev
          : { width, height }
      );
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, size];
}

const toDataUrl = async (url: string): Promise<string> => {
  const blob = await (await fetch(url)).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsDataURL(blob);
  });
};

function useInlinedPages(
  pages: readonly PaperPreviewPage[] | null
): PaperPreviewPage[] | null {
  const [inlined, setInlined] = useState<ReadonlyMap<string, string>>(
    () => new Map()
  );
  const wantedKey = [
    ...new Set((pages ?? []).flatMap((p) => blobUrlsOf(p.doc))),
  ].join(' ');
  const missingKey = wantedKey
    .split(' ')
    .filter((u) => u && !inlined.has(u))
    .join(' ');
  useEffect(() => {
    const wanted = new Set(wantedKey.split(' ').filter(Boolean));
    const urls = missingKey.split(' ').filter(Boolean);
    let live = true;
    if (urls.length === 0) return;
    void Promise.all(urls.map((u) => toDataUrl(u).catch(() => null))).then(
      (data) => {
        if (!live) return;
        setInlined((prev) => {
          const next = new Map([...prev].filter(([u]) => wanted.has(u)));
          urls.forEach((u, i) => {
            const d = data[i];
            if (d !== null && wanted.has(u)) next.set(u, d);
          });
          return next;
        });
      }
    );
    return () => {
      live = false;
    };
  }, [wantedKey, missingKey]);
  return useMemo(
    () =>
      pages
        ? pages.map((p) => ({ ...p, doc: inlineBlobUrls(p.doc, inlined) }))
        : null,
    [pages, inlined]
  );
}

export interface PaperPrintPreviewProps {
  pages: readonly PaperPreviewPage[] | null;
  loading?: boolean;
  emptyText: string;
  zoom?: PaperPreviewZoom;
  className?: string;
}

export const PaperPrintPreview: React.FC<PaperPrintPreviewProps> = ({
  pages,
  loading = false,
  emptyText,
  zoom = 'width',
  className = '',
}) => {
  const [boxRef, box] = useBoxSize();
  const [last, setLast] = useState(pages);
  if (pages && pages !== last) setLast(pages);
  const held = pages ?? (loading ? last : null);
  const shown = useInlinedPages(held);
  const widthScale = (box.width - 2 * GAP_PX) / PAGE_W_PX;
  const scale =
    box.width <= 0 || box.height <= 0
      ? 0
      : zoom === 'page'
        ? Math.min(widthScale, (box.height - 2 * GAP_PX) / PAGE_H_PX)
        : zoom === 'width'
          ? widthScale
          : zoom;
  const wide = scale > widthScale;

  return (
    <div
      ref={boxRef}
      className={`min-h-0 ${wide ? 'overflow-auto' : 'overflow-y-auto'} pb-4 ${className}`}
    >
      {shown?.length && scale > 0 ? (
        <>
          {loading && !pages ? (
            <p
              role="status"
              className="sticky top-0 z-10 mx-auto w-fit rounded-full bg-white/90 px-3 py-1 text-xs text-slate-600 shadow-sm"
            >
              Loading the pages.
            </p>
          ) : null}
          <ol
            aria-label="Printed pages"
            className={`space-y-4 pt-4 ${wide ? 'w-max px-4' : ''}`}
          >
            {shown.map((page, i) => {
              const w = page.landscape ? PAGE_H_PX : PAGE_W_PX;
              const h = page.landscape ? PAGE_W_PX : PAGE_H_PX;
              const s =
                page.landscape && typeof zoom === 'string'
                  ? (scale * PAGE_W_PX) / PAGE_H_PX
                  : scale;
              return (
                <li
                  key={i}
                  className="relative mx-auto overflow-hidden bg-white shadow-sm ring-1 ring-slate-200"
                  style={{ width: w * s, height: h * s }}
                >
                  <iframe
                    title={`Page ${i + 1}`}
                    srcDoc={page.doc}
                    sandbox=""
                    tabIndex={page.kind === 'test' ? 0 : -1}
                    className="absolute left-0 top-0 origin-top-left border-0"
                    style={{
                      width: w,
                      height: h,
                      transform: `scale(${s})`,
                    }}
                  />
                </li>
              );
            })}
          </ol>
        </>
      ) : (
        <p className="p-4 text-sm text-slate-500">{emptyText}</p>
      )}
    </div>
  );
};
