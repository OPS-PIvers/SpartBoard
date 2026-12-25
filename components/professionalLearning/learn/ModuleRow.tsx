import React from 'react';
import { Route } from 'lucide-react';
import { tourFieldAttr } from '@/config/tourAnchors';
import { PageList } from '@/components/common/PageFrame';
import { usePageFrame } from '@/hooks/usePageFrame';
import {
  LEARNER_STATE_LABELS,
  hoursText,
  type LearnerState,
} from '@/config/professionalLearningDelivery';

const STATE_TONE: Record<LearnerState, string> = {
  'not-started': 'bg-slate-100 text-slate-700',
  'in-progress': 'bg-blue-50 text-brand-blue-primary',
  completed: 'bg-emerald-50 text-emerald-700',
  overdue: 'bg-red-50 text-brand-red-primary',
};

export const StateBadge: React.FC<{ state: LearnerState }> = ({ state }) => (
  <span
    className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATE_TONE[state]}`}
  >
    {LEARNER_STATE_LABELS[state]}
  </span>
);

interface Props {
  module: { id: string; title: string; hours: number };
  path?: boolean;
  state: LearnerState;
  meta?: string[];
  onOpen: () => void;
}

export const ModuleRow: React.FC<Props> = ({
  module,
  path = false,
  state,
  meta,
  onOpen,
}) => {
  const framed = usePageFrame();
  const facts = path
    ? ['Path', ...(module.hours > 0 ? [hoursText(module.hours)] : [])]
    : [hoursText(module.hours)];
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className={`flex w-full items-center gap-3 py-3 text-left [-webkit-tap-highlight-color:transparent] ${framed ? 'px-3 hover:bg-slate-100' : 'px-4 hover:bg-slate-50'}`}
        {...(path
          ? tourFieldAttr('learning.path-open', 'learning', module.id)
          : tourFieldAttr('learning.module-open', 'learning', module.id))}
      >
        {path && (
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-blue-lighter text-brand-blue-primary">
            <Route className="h-4 w-4" aria-hidden />
          </span>
        )}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-semibold text-slate-900">
            {module.title || (path ? 'Untitled path' : 'Untitled module')}
          </span>
          <span className="truncate text-xs text-slate-600">
            {[...facts, ...(meta ?? [])].join(' · ')}
          </span>
        </span>
        {framed && state !== 'overdue' ? (
          <span className="shrink-0 text-sm text-slate-600">
            {LEARNER_STATE_LABELS[state]}
          </span>
        ) : (
          <StateBadge state={state} />
        )}
      </button>
    </li>
  );
};

export const ModuleList: React.FC<{ children: React.ReactNode }> = ({
  children,
}) =>
  usePageFrame() ? (
    <PageList>{children}</PageList>
  ) : (
    <ul className="flex flex-col divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
      {children}
    </ul>
  );

export const EmptyState: React.FC<{ title: string; line: string }> = ({
  title,
  line,
}) => (
  <div className="flex flex-col items-center gap-1 rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
    <p className="text-base font-semibold text-slate-900">{title}</p>
    <p className="text-sm text-slate-600">{line}</p>
  </div>
);
