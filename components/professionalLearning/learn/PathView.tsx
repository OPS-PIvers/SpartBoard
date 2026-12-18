import React, { useEffect, useState } from 'react';
import { ArrowLeft, Award, ArrowRight } from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { Button } from '@/components/common/Button';
import { logError } from '@/utils/logError';
import type { LearningModule } from '@/config/professionalLearningModules';
import {
  dateText,
  hoursText,
  type LearnerFacts,
  type LearningProgress,
} from '@/config/professionalLearningDelivery';
import {
  moduleFacts,
  pathNodeStates,
  pathState,
  walkPath,
  type LearningPath,
} from '@/config/professionalLearningPaths';
import { completePart } from '../data/learningDelivery';
import { useLearningConfig } from '../useLearningConfig';
import { PathMap } from '../PathMap';
import { StateBadge } from './ModuleRow';

interface Props {
  path: LearningPath;
  modules: ReadonlyMap<string, LearningModule>;
  progress: ReadonlyMap<string, LearningProgress>;
  facts: LearnerFacts;
  dueAt: number | null;
  now: number;
  onClose: () => void;
  onOpenModule: (moduleId: string) => void;
}

/** One path as a staff member takes it: the map of their route and the module to open next (L20, L21). */
export const PathView: React.FC<Props> = ({
  path,
  modules,
  progress,
  facts,
  dueAt,
  now,
  onClose,
  onOpenModule,
}) => {
  const { config } = useLearningConfig(true);
  const walk = walkPath(
    path.nodes,
    (id) => moduleFacts(progress.get(id)),
    facts
  );
  const states = pathNodeStates(path.nodes, walk, facts);
  const state = pathState(path, progress, dueAt, now);
  const current = walk.finished ? undefined : walk.route.at(-1);
  const currentModule = current ? modules.get(current.moduleId) : undefined;
  const currentNumber = current
    ? path.nodes.findIndex((n) => n.id === current.nodeId) + 1
    : 0;
  const needsRecord = walk.finished && state !== 'completed';

  // The path id whose record request failed, so its Try again shows.
  const [failedFor, setFailedFor] = useState<string | null>(null);
  const failed = failedFor === path.id;
  const requestRecord = (pathId: string) =>
    completePart(pathId, 'path').catch((err: unknown) => {
      logError('ProfessionalLearning finish path', err, { pathId });
      setFailedFor(pathId);
    });
  useEffect(() => {
    // A route finished before the path reached this person still needs its record.
    if (needsRecord) void requestRecord(path.id);
  }, [needsRecord, path.id]);
  const retry = () => {
    setFailedFor(null);
    void requestRecord(path.id);
  };

  const positionName = (id: string) =>
    config?.positions.find((x) => x.id === id)?.name ?? 'Other positions';

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-3">
        <Button
          variant="quiet"
          textCase="sentence"
          icon={<ArrowLeft className="h-4 w-4" />}
          onClick={onClose}
          {...tourAttr('learning.path-close')}
        >
          Back
        </Button>
      </div>
      <section className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-start gap-3">
          <h2 className="min-w-0 flex-1 text-lg font-bold text-slate-900">
            {path.title || 'Untitled path'}
          </h2>
          <StateBadge state={state} />
        </div>
        <p className="text-sm text-slate-600">
          {[
            'Path',
            path.hours > 0 ? hoursText(path.hours) : '',
            dueAt !== null ? `Due ${dateText(dueAt)}` : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {path.objective && (
          <p className="whitespace-pre-wrap text-sm text-slate-700">
            {path.objective}
          </p>
        )}
      </section>

      {currentModule ? (
        <section className="flex flex-col gap-3 rounded-xl border border-brand-blue-primary/30 bg-brand-blue-lighter/60 p-4 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="text-xs font-semibold text-brand-blue-primary">
              {`Next: Module ${currentNumber}`}
            </span>
            <span className="truncate text-base font-semibold text-slate-900">
              {currentModule.title || 'Untitled module'}
            </span>
          </div>
          <Button
            variant="primary"
            textCase="sentence"
            icon={<ArrowRight className="h-4 w-4" aria-hidden />}
            onClick={() => onOpenModule(currentModule.id)}
            {...tourAttr('learning.path-open-next')}
          >
            Open
          </Button>
        </section>
      ) : walk.finished ? (
        <section className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
          <Award className="h-5 w-5 shrink-0 text-emerald-700" aria-hidden />
          <p className="min-w-0 flex-1 text-sm font-medium text-emerald-800">
            {state === 'completed'
              ? 'Path completed. The certificate is on the Completed tab.'
              : failed
                ? "Your record couldn't be saved."
                : 'Saving your record.'}
          </p>
          {failed && (
            <Button
              variant="outline"
              size="sm"
              textCase="sentence"
              onClick={retry}
              {...tourAttr('learning.path-retry')}
            >
              Try again
            </Button>
          )}
        </section>
      ) : (
        <p className="text-sm text-slate-600">
          A module on this path is no longer available.
        </p>
      )}

      <div className="min-w-0 rounded-2xl border border-slate-200 bg-slate-50 bg-[radial-gradient(circle,#cbd5e1_1px,transparent_1px)] [background-size:18px_18px]">
        <PathMap
          nodes={path.nodes}
          modules={modules}
          positionName={positionName}
          stateOf={(id) => states.get(id) ?? 'off-route'}
          onSelect={(id) => {
            const node = path.nodes.find((n) => n.id === id);
            if (node && modules.has(node.moduleId)) onOpenModule(node.moduleId);
          }}
          cardAttrs={(i) =>
            tourFieldAttr('learning.path-map-module', 'learning', String(i + 1))
          }
        />
      </div>
    </div>
  );
};
