import React from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import { SectionLabel } from '@/components/common/SectionLabel';
import { PAGE_HEIGHT_MM, PAGE_WIDTH_MM } from '@/utils/paperSheetLayout';
import type {
  PaperQuestionScan,
  ScanPage,
  ScanView,
} from './usePaperQuestionScan';

// Kept pages are 150 dpi (about 6 px per mm); a crop never grows past about twice that.
const MAX_PX_PER_MM = 10;

const pct = (part: number, whole: number) => `${(part / whole) * 100}%`;

const CroppedPage: React.FC<{ page: ScanPage; url: string; alt: string }> = ({
  page,
  url,
  alt,
}) => {
  const r = page.rectMm;
  return (
    <div
      className="relative w-full overflow-hidden rounded-sm bg-white ring-1 ring-slate-200"
      style={{ aspectRatio: `${r.w} / ${r.h}`, maxWidth: r.w * MAX_PX_PER_MM }}
    >
      <img
        src={url}
        alt={alt}
        draggable={false}
        className="absolute max-w-none select-none"
        style={{
          width: pct(PAGE_WIDTH_MM, r.w),
          left: `-${pct(r.x, r.w)}`,
          top: `-${pct(r.y, r.h)}`,
        }}
      />
    </div>
  );
};

const WholePage: React.FC<{ page: ScanPage; url: string; alt: string }> = ({
  page,
  url,
  alt,
}) => {
  const r = page.rectMm;
  return (
    <div className="relative w-full overflow-hidden rounded-sm border border-slate-200 bg-white">
      <img
        src={url}
        alt={alt}
        draggable={false}
        className="block w-full select-none"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute rounded-sm border-2 border-brand-blue-primary"
        style={{
          left: pct(r.x, PAGE_WIDTH_MM),
          top: pct(r.y, PAGE_HEIGHT_MM),
          width: pct(r.w, PAGE_WIDTH_MM),
          height: pct(r.h, PAGE_HEIGHT_MM),
        }}
      />
    </div>
  );
};

/** The student's scanned sheet in the grader: the question cut out when grading by question, the whole page with it outlined when grading by student. */
export const PaperScanPanel: React.FC<{
  scan: Extract<PaperQuestionScan, { status: 'ready' }>;
  view: ScanView;
  /** Answer verification: under the crop, or above the whole page. */
  children?: React.ReactNode;
}> = ({ scan, view, children }) => {
  const { t } = useTranslation();
  const ts = (key: string, params?: Record<string, unknown>) =>
    t(`quizMediaResponse.grading.scan.${key}`, params);
  const several = scan.pages.length > 1;
  return (
    <>
      {view === 'page' && children}
      <section aria-label={ts('heading')} className="flex flex-col gap-2">
        <SectionLabel as="h4" size="micro" tracking="wider" space="none">
          {ts('heading')}
        </SectionLabel>
        <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-3">
          {scan.pages.map((page) => {
            const alt = ts('alt', { number: page.page });
            return (
              <div key={page.page} className="flex flex-col gap-1">
                {several && (
                  <span className="text-xs font-semibold text-slate-500">
                    {ts('pageN', { number: page.page })}
                  </span>
                )}
                {page.url === undefined ? (
                  <p className="flex items-center gap-1.5 text-xs text-slate-500">
                    <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
                    {ts('loading')}
                  </p>
                ) : page.url === null ? (
                  <p className="text-xs text-slate-500">
                    {ts('unavailable', { number: page.page })}
                  </p>
                ) : view === 'page' ? (
                  <WholePage page={page} url={page.url} alt={alt} />
                ) : (
                  <CroppedPage page={page} url={page.url} alt={alt} />
                )}
              </div>
            );
          })}
        </div>
      </section>
      {view !== 'page' && children}
    </>
  );
};
