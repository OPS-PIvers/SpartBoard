import React, { createContext, useContext } from 'react';
import { pieceMarker } from '@/utils/pieceMarker';

export type PageSkeletonLayout = 'table' | 'list' | 'cards' | 'dialog';
export type PageSkeletonTone = 'light' | 'dark';

export interface PageSkeletonProps {
  layout?: PageSkeletonLayout;
  tone?: PageSkeletonTone;
  rail?: boolean;
  toolbar?: boolean;
  searchBar?: boolean;
  padded?: boolean;
  plain?: boolean;
  rows?: number;
  label?: string;
  className?: string;
}

const BONE =
  'rounded-md bg-fixed bg-size-[200vw_100%] animate-pl-sweep motion-reduce:animate-none';

const BONE_TONE: Record<PageSkeletonTone, string> = {
  light:
    'bg-slate-200 bg-[linear-gradient(90deg,var(--color-slate-200)_40%,var(--color-slate-100)_50%,var(--color-slate-200)_60%)]',
  dark: 'bg-slate-700 bg-[linear-gradient(90deg,var(--color-slate-700)_40%,var(--color-slate-600)_50%,var(--color-slate-700)_60%)]',
};

const LINE_TONE: Record<PageSkeletonTone, string> = {
  light: 'border-slate-200',
  dark: 'border-slate-700',
};

const ToneContext = createContext<PageSkeletonTone>('light');

const Bone: React.FC<{ className: string; style?: React.CSSProperties }> = ({
  className,
  style,
}) => (
  <div
    className={`${BONE} ${BONE_TONE[useContext(ToneContext)]} ${className}`}
    style={style}
  />
);

const W1 = ['w-40', 'w-32', 'w-44', 'w-36', 'w-28', 'w-40', 'w-32', 'w-36'];
const W2 = ['w-24', 'w-28', 'w-20', 'w-24', 'w-32', 'w-20', 'w-28', 'w-24'];
const ROWS = W1.length;

const Toolbar: React.FC = () => (
  <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
    <Bone className="h-7 w-40" />
    <div className="flex gap-3">
      <Bone className="hidden h-10 w-56 rounded-xl sm:block" />
      <Bone className="h-10 w-40 rounded-xl" />
    </div>
  </div>
);

const TableRows: React.FC<{ line: string }> = ({ line }) => (
  <>
    <div
      className={`hidden gap-6 border-b ${line} pb-3 lg:grid lg:grid-cols-[1.1fr_1fr_1fr_1.7fr_0.6fr]`}
    >
      {['w-16', 'w-24', 'w-28', 'w-14', 'w-20'].map((w) => (
        <Bone key={w} className={`h-3 ${w}`} />
      ))}
    </div>
    {W1.map((w, i) => (
      <div
        key={w + i}
        className={`flex flex-col gap-2 border-b ${line} py-4 lg:grid lg:grid-cols-[1.1fr_1fr_1fr_1.7fr_0.6fr] lg:items-center lg:gap-6`}
      >
        <div className="flex flex-col gap-2">
          <Bone className={`h-4 ${w}`} />
          <Bone className={`h-3 ${W2[i]}`} />
        </div>
        <Bone className={`h-4 ${W2[(i + 3) % ROWS]}`} />
        <Bone className="hidden h-5 w-32 rounded-full lg:block" />
        <Bone
          className={`hidden h-4 lg:block ${i % 3 === 0 ? 'w-full' : 'w-24'}`}
        />
        <Bone className="hidden h-4 w-16 lg:block" />
      </div>
    ))}
  </>
);

const ListRows: React.FC<{ plain: boolean; rows: number; line: string }> = ({
  plain,
  rows,
  line,
}) => (
  <>
    {W1.slice(0, rows).map((w, i) => (
      <div
        key={w + i}
        className={`flex items-center gap-3 border-b ${line} py-3.5 ${plain ? 'px-3' : ''}`}
      >
        {!plain && <Bone className="size-9 shrink-0 rounded-lg" />}
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <Bone className={`h-4 ${w}`} />
          <Bone className={`h-3 ${W2[i]}`} />
        </div>
        <Bone
          className={plain ? 'size-5' : 'hidden h-8 w-20 rounded-lg sm:block'}
        />
      </div>
    ))}
  </>
);

const Cards: React.FC<{ dark: boolean }> = ({ dark }) => (
  <div className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-4">
    {W1.map((w, i) => (
      <div
        key={w + i}
        className={`flex flex-col gap-3 rounded-2xl border p-4 ${dark ? 'border-slate-700 bg-slate-800' : 'border-slate-200 bg-white'}`}
      >
        <Bone className="h-24 w-full rounded-xl" />
        <Bone className={`h-4 ${w}`} />
        <Bone className={`h-3 ${W2[i]}`} />
      </div>
    ))}
  </div>
);

const DialogFields: React.FC<{ rows: number }> = ({ rows }) => (
  <div className="flex flex-col gap-5">
    {W1.slice(0, rows).map((w, i) => (
      <div key={w + i} className="flex flex-col gap-2">
        <Bone className={`h-3 ${W2[i]}`} />
        <Bone className="h-10 w-full rounded-lg" />
      </div>
    ))}
  </div>
);

const Rail: React.FC<{ dark: boolean }> = ({ dark }) => (
  <div
    className={`hidden w-64 shrink-0 flex-col gap-3 border-r p-3 md:flex ${dark ? 'border-slate-700 bg-slate-900' : 'border-slate-200 bg-white'}`}
  >
    <Bone className="h-9 w-full rounded-lg" />
    {['w-36', 'w-32', 'w-40'].map((w) => (
      <div key={w} className="flex items-center gap-3 px-2 py-1.5">
        <Bone className="size-4 shrink-0" />
        <Bone className={`h-4 ${w}`} />
      </div>
    ))}
  </div>
);

export const PageSkeletonRail: React.FC = () => (
  <div
    aria-hidden="true"
    className="flex shrink-0 gap-3 overflow-hidden border-b border-slate-200 bg-white px-4 py-4 md:w-64 md:flex-col md:border-b-0 md:border-r md:px-5 md:pb-6"
  >
    {['w-36', 'w-32', 'w-40'].map((w) => (
      <div key={w} className="flex shrink-0 items-center gap-3 md:py-1.5">
        <Bone className="size-4 shrink-0" />
        <Bone className={`h-[19.5px] ${w}`} />
      </div>
    ))}
  </div>
);

export const PageSkeleton: React.FC<PageSkeletonProps> = ({
  layout = 'table',
  tone = 'light',
  rail = false,
  toolbar = layout !== 'dialog',
  searchBar = false,
  padded = layout !== 'dialog',
  plain = false,
  rows = layout === 'dialog' ? 4 : ROWS,
  label = 'Loading',
  className = '',
}) => (
  <ToneContext.Provider value={tone}>
    <div
      {...pieceMarker('PageSkeleton', { layout, tone, rail, toolbar })}
      role="status"
      aria-label={label}
      className={`flex min-h-0 w-full flex-1 self-stretch overflow-hidden ${className}`}
    >
      {rail && <Rail dark={tone === 'dark'} />}
      <div
        className={`min-w-0 flex-1 ${padded ? 'px-4 py-5 sm:px-8' : ''}`}
        aria-hidden="true"
      >
        {toolbar && <Toolbar />}
        {searchBar && <Bone className="mb-4 h-[38px] w-full rounded-lg" />}
        {layout === 'table' && <TableRows line={LINE_TONE[tone]} />}
        {layout === 'list' && (
          <ListRows plain={plain} rows={rows} line={LINE_TONE[tone]} />
        )}
        {layout === 'cards' && <Cards dark={tone === 'dark'} />}
        {layout === 'dialog' && <DialogFields rows={rows} />}
      </div>
    </div>
  </ToneContext.Provider>
);

export interface WidgetSkeletonProps {
  tone?: PageSkeletonTone;
  label?: string;
  text?: string;
}

export const WidgetSkeleton: React.FC<WidgetSkeletonProps> = ({
  tone = 'light',
  text,
  label = text ?? 'Loading',
}) => (
  <ToneContext.Provider value={tone}>
    <div
      {...pieceMarker('WidgetSkeleton', { tone, text })}
      role="status"
      aria-label={label}
      className="flex h-full w-full flex-col overflow-hidden"
      style={{ containerType: 'size' }}
    >
      {text && (
        <p
          className="shrink-0 text-center font-medium text-slate-500"
          style={{
            paddingTop: 'min(12px, 3cqmin)',
            fontSize: 'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {text}
        </p>
      )}
      <div
        aria-hidden="true"
        className="flex min-h-0 w-full flex-1 flex-col justify-center"
        style={{ gap: 'min(16px, 4cqmin)', padding: 'min(24px, 6cqmin)' }}
      >
        {['60%', '100%', '100%', '80%'].map((width, i) => (
          <Bone
            key={width + i}
            className="shrink-0"
            style={{ width, height: 'min(40px, 11cqmin)' }}
          />
        ))}
      </div>
    </div>
  </ToneContext.Provider>
);
