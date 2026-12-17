import React from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import { tourFieldAttr } from '@/config/tourAnchors';
import { Button } from '@/components/common/Button';
import { ChecklistSelect } from '@/components/common/ChecklistSelect';
import { FieldShell } from '@/components/common/FieldShell';
import { IconButton } from '@/components/common/IconButton';
import { Select } from '@/components/common/Select';
import { DraftNumberField } from '@/components/admin/DraftNumberField';
import { fieldClass } from '@/components/common/fieldStyles';
import type { BuildingType } from '@/types/organization';
import type { LearningConfig } from '@/config/professionalLearning';
import {
  BUILDING_LEVELS,
  toggle,
  type LearningModule,
} from '@/config/professionalLearningModules';
import {
  FINISH,
  MAX_BRANCHES,
  scoredParts,
  type PathNext,
  type PathNextKind,
  type PathNode,
  type PathTarget,
} from '@/config/professionalLearningPaths';

const LEVEL_IDS = BUILDING_LEVELS.map((b) => b.id);

interface Props {
  node: PathNode;
  index: number;
  nodes: readonly PathNode[];
  modules: readonly LearningModule[];
  config: LearningConfig;
  onChange: (node: PathNode) => void;
  onMove: (to: number) => void;
  onRemove: () => void;
}

const titleText = (m: LearningModule | undefined) =>
  m ? m.title || 'Untitled module' : 'Removed module';

/** The selected module on a path and the route that leaves it (L20, L21). */
export const PathNodeEditor: React.FC<Props> = ({
  node,
  index,
  nodes,
  modules,
  config,
  onChange,
  onMove,
  onRemove,
}) => {
  const n = index + 1;
  const key = String(n);
  const byId = new Map(modules.map((m) => [m.id, m]));
  const module = byId.get(node.moduleId);
  const usedElsewhere = new Set(
    nodes.filter((x) => x.id !== node.id).map((x) => x.moduleId)
  );
  const later = nodes.slice(index + 1);
  const following: PathTarget = later[0]?.id ?? FINISH;
  const scored = scoredParts(module);
  const next = node.next;
  const setNext = (value: PathNext) => onChange({ ...node, next: value });

  const targets = [
    { value: FINISH, label: 'Finish the path' },
    ...later.map((x) => ({
      value: x.id,
      label: `Go to ${titleText(byId.get(x.moduleId))}`,
    })),
  ];
  // A target that no longer leads forward still shows, so the editor can fix it.
  const targetOptions = (current: PathTarget) =>
    targets.some((t) => t.value === current)
      ? targets
      : [...targets, { value: current, label: 'An earlier module' }];

  const startKind = (kind: PathNextKind) => {
    if (kind === 'go') setNext({ kind: 'go', to: following });
    if (kind === 'score')
      setNext({
        kind: 'score',
        partId: scored[0]?.id ?? '',
        minPercent: 80,
        pass: following,
        otherwise: following,
      });
    if (kind === 'position')
      setNext({
        kind: 'position',
        branches: [{ ids: [], to: following }],
        otherwise: following,
      });
    if (kind === 'level')
      setNext({
        kind: 'level',
        branches: [{ ids: [], to: following }],
        otherwise: following,
      });
  };

  const thenValue = next.kind === 'go' ? `go:${next.to}` : next.kind;
  const thenOptions = [
    ...targetOptions(next.kind === 'go' ? next.to : FINISH).map((t) => ({
      value: `go:${t.value}`,
      label: t.label,
    })),
    { value: 'score', label: 'Route by score' },
    { value: 'position', label: 'Route by position' },
    { value: 'level', label: 'Route by building level' },
  ];
  const onThen = (value: string) => {
    if (value.startsWith('go:')) {
      setNext({ kind: 'go', to: value.slice(3) });
    } else if (value === 'score' || value === 'position' || value === 'level') {
      if (next.kind !== value) startKind(value);
    }
  };

  const otherwise =
    next.kind === 'go' ? null : (
      <FieldShell label="Otherwise">
        <Select
          value={next.otherwise}
          onChange={(to) => setNext({ ...next, otherwise: to })}
          options={targetOptions(next.otherwise)}
          aria-label={`Otherwise route from module ${n}`}
          anchor={tourFieldAttr('learning.path-otherwise', 'learning', key)}
        />
      </FieldShell>
    );

  const branchRows = (() => {
    if (next.kind !== 'position' && next.kind !== 'level') return null;
    const isPosition = next.kind === 'position';
    const options = isPosition
      ? config.positions.map((p) => ({ id: p.id, label: p.name }))
      : BUILDING_LEVELS.map((b) => ({ id: b.id, label: b.label }));
    const setBranch = (i: number, patch: { ids?: string[]; to?: string }) => {
      if (next.kind === 'position') {
        setNext({
          ...next,
          branches: next.branches.map((b, j) =>
            j === i ? { ids: patch.ids ?? b.ids, to: patch.to ?? b.to } : b
          ),
        });
      } else if (next.kind === 'level') {
        setNext({
          ...next,
          branches: next.branches.map((b, j) =>
            j === i
              ? {
                  ids: patch.ids ? toggleAll(patch.ids) : b.ids,
                  to: patch.to ?? b.to,
                }
              : b
          ),
        });
      }
    };
    const removeBranch = (i: number) => {
      if (next.kind === 'position')
        setNext({ ...next, branches: next.branches.filter((_, j) => j !== i) });
      if (next.kind === 'level')
        setNext({ ...next, branches: next.branches.filter((_, j) => j !== i) });
    };
    const addBranch = () => {
      if (next.kind === 'position')
        setNext({
          ...next,
          branches: [...next.branches, { ids: [], to: following }],
        });
      if (next.kind === 'level')
        setNext({
          ...next,
          branches: [...next.branches, { ids: [], to: following }],
        });
    };
    const allowed = isPosition ? options.map((o) => o.id) : LEVEL_IDS;
    const idsLabel = isPosition ? 'Positions' : 'Building levels';
    return (
      <div className="flex flex-col gap-3">
        {next.branches.map((b, i) => {
          const bKey = `${n}-${i + 1}`;
          const ids: readonly string[] = b.ids;
          return (
            <div
              key={i}
              className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3"
            >
              <div className="flex items-center gap-2">
                <p className="flex-1 text-xs font-bold uppercase tracking-wide text-slate-600">
                  Route {i + 1}
                </p>
                <IconButton
                  icon={<X className="h-4 w-4" />}
                  label={`Remove route ${i + 1} from module ${n}`}
                  variant="danger-hover"
                  size="sm"
                  disabled={next.branches.length === 1}
                  onClick={() => removeBranch(i)}
                  {...tourFieldAttr(
                    'learning.path-branch-remove',
                    'learning',
                    bKey
                  )}
                />
              </div>
              <FieldShell label={idsLabel}>
                <ChecklistSelect
                  className="w-full"
                  label={idsLabel}
                  options={options}
                  selected={[...ids]}
                  onToggle={(id, on) =>
                    setBranch(i, { ids: toggle(ids, allowed, id, on) })
                  }
                  emptyText="None"
                  anchor={tourFieldAttr(
                    'learning.path-branch-ids',
                    'learning',
                    bKey
                  )}
                />
              </FieldShell>
              <FieldShell label="Then">
                <Select
                  value={b.to}
                  onChange={(to) => setBranch(i, { to })}
                  options={targetOptions(b.to)}
                  aria-label={`Where route ${i + 1} from module ${n} goes`}
                  anchor={tourFieldAttr(
                    'learning.path-branch-to',
                    'learning',
                    bKey
                  )}
                />
              </FieldShell>
            </div>
          );
        })}
        {next.branches.length < MAX_BRANCHES && (
          <div>
            <Button
              variant="quiet"
              textCase="sentence"
              size="sm"
              icon={<Plus className="h-4 w-4" />}
              onClick={addBranch}
              {...tourFieldAttr('learning.path-branch-add', 'learning', key)}
            >
              Add route
            </Button>
          </div>
        )}
      </div>
    );
  })();

  return (
    <section
      aria-label={`Module ${n}`}
      className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
    >
      <div className="flex items-center gap-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-blue-primary text-xs font-bold text-white">
          {n}
        </span>
        <p className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">
          Module {n}
        </p>
        <IconButton
          icon={<ArrowUp className="h-4 w-4" />}
          label={`Move module ${n} up`}
          variant="ghost"
          size="sm"
          disabled={index === 0}
          onClick={() => onMove(index - 1)}
          {...tourFieldAttr('learning.path-module-up', 'learning', key)}
        />
        <IconButton
          icon={<ArrowDown className="h-4 w-4" />}
          label={`Move module ${n} down`}
          variant="ghost"
          size="sm"
          disabled={index === nodes.length - 1}
          onClick={() => onMove(index + 1)}
          {...tourFieldAttr('learning.path-module-down', 'learning', key)}
        />
        <IconButton
          icon={<Trash2 className="h-4 w-4" />}
          label={`Remove module ${n}`}
          variant="danger-hover"
          size="sm"
          onClick={onRemove}
          {...tourFieldAttr('learning.path-module-remove', 'learning', key)}
        />
      </div>

      <FieldShell label="Module">
        <Select
          value={node.moduleId}
          onChange={(moduleId) => onChange({ ...node, moduleId })}
          options={[
            ...(module
              ? []
              : [{ value: node.moduleId, label: 'Removed module' }]),
            ...modules
              .filter((m) => m.id === node.moduleId || !usedElsewhere.has(m.id))
              .map((m) => ({
                value: m.id,
                label:
                  m.status === 'published'
                    ? titleText(m)
                    : `${titleText(m)} (Draft)`,
              })),
          ]}
          aria-label={`Module ${n}`}
          anchor={tourFieldAttr('learning.path-module', 'learning', key)}
        />
      </FieldShell>
      <FieldShell label="Then">
        <Select
          value={thenValue}
          onChange={onThen}
          options={thenOptions}
          aria-label={`What comes after module ${n}`}
          anchor={tourFieldAttr('learning.path-next', 'learning', key)}
        />
      </FieldShell>

      {next.kind === 'score' && (
        <>
          <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
            <FieldShell label="Part">
              <Select
                value={next.partId}
                onChange={(partId) => setNext({ ...next, partId })}
                options={[
                  ...(scored.some((p) => p.id === next.partId)
                    ? []
                    : [{ value: next.partId, label: 'Select a scored Part' }]),
                  ...scored.map((p) => ({
                    value: p.id,
                    label: p.title || 'Untitled Part',
                  })),
                ]}
                aria-label={`Scored Part in module ${n}`}
                anchor={tourFieldAttr(
                  'learning.path-score-part',
                  'learning',
                  key
                )}
              />
            </FieldShell>
            <FieldShell label="Score (%)">
              <DraftNumberField
                value={next.minPercent}
                min={1}
                max={100}
                step={1}
                aria-label={`Lowest score for the first route from module ${n}`}
                className={fieldClass()}
                normalize={(v) => Math.min(100, Math.max(1, Math.round(v)))}
                onCommit={(minPercent) => setNext({ ...next, minPercent })}
                {...tourFieldAttr('learning.path-score-min', 'learning', key)}
              />
            </FieldShell>
          </div>
          <FieldShell label={`${next.minPercent}% or more`}>
            <Select
              value={next.pass}
              onChange={(pass) => setNext({ ...next, pass })}
              options={targetOptions(next.pass)}
              aria-label={`Route from module ${n} at ${next.minPercent}% or more`}
              anchor={tourFieldAttr('learning.path-pass', 'learning', key)}
            />
          </FieldShell>
        </>
      )}

      {branchRows}
      {otherwise}
    </section>
  );
};

/** Keeps only known building levels. */
function toggleAll(ids: readonly string[]): BuildingType[] {
  return LEVEL_IDS.filter((l) => ids.includes(l));
}
