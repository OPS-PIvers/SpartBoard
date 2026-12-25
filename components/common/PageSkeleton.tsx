import React from 'react';
import { pieceMarker } from '@/utils/pieceMarker';

export type PageSkeletonLayout = 'table' | 'list' | 'cards';

export interface PageSkeletonProps {
  layout?: PageSkeletonLayout;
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
  'rounded-md bg-slate-200 bg-fixed bg-size-[200vw_100%] bg-[linear-gradient(90deg,var(--color-slate-200)_40%,var(--color-slate-100)_50%,var(--color-slate-200)_60%)] animate-pl-sweep motion-reduce:animate-none';

const Bone: React.FC<{ className: string }> = ({ className }) => (
  <div className={`${BONE} ${className}`} />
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

const TableRows: React.FC = () => (
  <>
    <div className="hidden gap-6 border-b border-slate-200 pb-3 lg:grid lg:grid-cols-[1.1fr_1fr_1fr_1.7fr_0.6fr]">
      {['w-16', 'w-24', 'w-28', 'w-14', 'w-20'].map((w) => (
        <Bone key={w} className={`h-3 ${w}`} />
      ))}
    </div>
    {W1.map((w, i) => (
      <div
        key={w + i}
        className="flex flex-col gap-2 border-b border-slate-200 py-4 lg:grid lg:grid-cols-[1.1fr_1fr_1fr_1.7fr_0.6fr] lg:items-center lg:gap-6"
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

const ListRows: React.FC<{ plain: boolean; rows: number }> = ({
  plain,
  rows,
}) => (
  <>
    {W1.slice(0, rows).map((w, i) => (
      <div
        key={w + i}
        className={`flex items-center gap-3 border-b border-slate-200 py-3.5 ${plain ? 'px-3' : ''}`}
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

const Cards: React.FC = () => (
  <div className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-4">
    {W1.map((w, i) => (
      <div
        key={w + i}
        className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4"
      >
        <Bone className="h-24 w-full rounded-xl" />
        <Bone className={`h-4 ${w}`} />
        <Bone className={`h-3 ${W2[i]}`} />
      </div>
    ))}
  </div>
);

const Rail: React.FC = () => (
  <div className="hidden w-64 shrink-0 flex-col gap-3 border-r border-slate-200 bg-white p-3 md:flex">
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
  rail = false,
  toolbar = true,
  searchBar = false,
  padded = true,
  plain = false,
  rows = ROWS,
  label = 'Loading',
  className = '',
}) => (
  <div
    {...pieceMarker('PageSkeleton', { layout, rail, toolbar })}
    role="status"
    aria-label={label}
    className={`flex min-h-0 w-full flex-1 self-stretch overflow-hidden ${className}`}
  >
    {rail && <Rail />}
    <div
      className={`min-w-0 flex-1 ${padded ? 'px-4 py-5 sm:px-8' : ''}`}
      aria-hidden="true"
    >
      {toolbar && <Toolbar />}
      {searchBar && <Bone className="mb-4 h-[38px] w-full rounded-lg" />}
      {layout === 'table' && <TableRows />}
      {layout === 'list' && <ListRows plain={plain} rows={rows} />}
      {layout === 'cards' && <Cards />}
    </div>
  </div>
);
