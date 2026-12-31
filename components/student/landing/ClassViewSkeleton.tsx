import React from 'react';
import { SkeletonBone } from '@/components/common/PageSkeleton';
import {
  DEFAULT_AGENDA_ASPECT,
  previewBoxMaxWidth,
  previewFrameStyle,
} from '@/utils/course/agendaFrame';

const TITLE_WIDTHS = ['w-40', 'w-32', 'w-44', 'w-36', 'w-28', 'w-40'];

export const ClassViewSkeleton: React.FC<{ rows: number }> = ({ rows }) => (
  <div role="status" aria-label="Loading" className="flex flex-col gap-4">
    <div aria-hidden="true">
      <div
        className="overflow-hidden rounded-2xl border border-slate-200 bg-white [container-type:inline-size]"
        style={{ maxWidth: previewBoxMaxWidth(DEFAULT_AGENDA_ASPECT) }}
      >
        <div style={previewFrameStyle(DEFAULT_AGENDA_ASPECT)} className="p-3">
          <SkeletonBone className="h-full w-full rounded-xl" />
        </div>
      </div>
      <div className="mt-1.5 flex h-8 items-center">
        <SkeletonBone className="h-4 w-56" />
      </div>
    </div>
    <div aria-hidden="true" className="hidden min-[896px]:block">
      <SkeletonBone className="h-[52px] w-full rounded-lg" />
    </div>
    <div
      aria-hidden="true"
      className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white px-3"
    >
      {TITLE_WIDTHS.slice(0, Math.max(1, rows)).map((width, i) => (
        <div key={width + i} className="flex items-center gap-3 px-1 py-3">
          <SkeletonBone className="size-9 shrink-0 rounded-lg" />
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex h-5 items-center">
              <SkeletonBone className={`h-3.5 ${width}`} />
            </div>
            <div className="mt-0.5 flex h-4 items-center">
              <SkeletonBone className="h-3 w-48 max-w-full" />
            </div>
            <div className="mt-0.5 flex h-4 items-center sm:hidden">
              <SkeletonBone className="h-3 w-24" />
            </div>
          </div>
        </div>
      ))}
    </div>
  </div>
);
