import React from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { SectionLabel } from '@/components/common/SectionLabel';
import { tourTypeAttr } from '@/config/tourAnchors';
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

/** The student's scanned sheet in the grader: the open question cut from the page, or the whole page with it outlined. */
export const PaperScanPanel: React.FC<{
  scan: Extract<PaperQuestionScan, { status: 'ready' }>;
  view: ScanView;
  onViewChange: (view: ScanView) => void;
}> = ({ scan, view, onViewChange }) => {
  const { t } = useTranslation();
  const ts = (key: string, params?: Record<string, unknown>) =>
    t(`quizMediaResponse.grading.scan.${key}`, params);
  const several = scan.pages.length > 1;
  return (
    <section
      aria-label={ts('heading')}
      className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <SectionLabel as="h4" size="micro" tracking="wider" space="none">
          {ts('heading')}
        </SectionLabel>
        <SegmentedControl
          className="ml-auto"
          size="xxs"
          role="radiogroup"
          ariaLabel={ts('viewLabel')}
          anchor={tourTypeAttr('quiz-grading.scan-view', 'quiz')}
          value={view}
          onChange={onViewChange}
          options={[
            { value: 'question', label: ts('question') },
            { value: 'page', label: ts('page') },
          ]}
        />
      </div>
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
    </section>
  );
};
