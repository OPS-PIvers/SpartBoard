import React from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { tourFieldAttr } from '@/config/tourAnchors';
import { Button } from '@/components/common/Button';
import { ChecklistSelect } from '@/components/common/ChecklistSelect';
import { FieldShell } from '@/components/common/FieldShell';
import { IconButton } from '@/components/common/IconButton';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { SectionLabel } from '@/components/common/SectionLabel';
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
  changeKind,
  removeHealing,
  routeLines,
  routeTargets,
  scoredParts,
  tidyPath,
  type PathNext,
  type PathNextKind,
  type PathNode,
  type PathTarget,
} from '@/config/professionalLearningPaths';

const LEVEL_IDS = BUILDING_LEVELS.map((b) => b.id);

const KINDS: { value: PathNextKind; label: string }[] = [
  { value: 'go', label: 'Continue' },
  { value: 'score', label: 'Split by score' },
  { value: 'position', label: 'Split by position' },
  { value: 'level', label: 'Split by building level' },
];

interface Props {
  node: PathNode;
  index: number;
  nodes: readonly PathNode[];
  modules: readonly LearningModule[];
  config: LearningConfig;
  positionName: (id: string) => string;
  onChange: (node: PathNode) => void;
  /** Takes the module out; a split keeps the route that leads to `keep`. */
  onRemove: (keep?: PathTarget) => void;
}

const titleText = (m: LearningModule | undefined) =>
  m ? m.title || 'Untitled module' : 'Removed module';

/** "A", "A and B", "A, B and C". */
const andList = (names: readonly string[]) =>
  names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** The selected module on a path and the routes that leave it (L20, L21). */
export const PathNodeEditor: React.FC<Props> = ({
  node,
  index,
  nodes,
  modules,
  config,
  positionName,
  onChange,
  onRemove,
}) => {
  const n = index + 1;
  const key = String(n);
  const byId = new Map(modules.map((m) => [m.id, m]));
  const module = byId.get(node.moduleId);
  const usedElsewhere = new Set(
    nodes.filter((x) => x.id !== node.id).map((x) => x.moduleId)
  );
  const scored = scoredParts(module);
  const next = node.next;
  const setNext = (value: PathNext) => onChange({ ...node, next: value });
  const nodeTitle = (id: PathTarget) =>
    titleText(byId.get(nodes.find((x) => x.id === id)?.moduleId ?? ''));

  const targets = routeTargets(nodes, node.id).map((t) => ({
    value: t,
    label: t === FINISH ? 'Finish the path' : nodeTitle(t),
  }));
  // A route that loops back still shows, so the author can fix it.
  const targetOptions = (current: PathTarget) =>
    targets.some((t) => t.value === current)
      ? targets
      : [...targets, { value: current, label: 'An earlier module' }];

  const targetSelect = (
    value: PathTarget,
    onPick: (to: PathTarget) => void,
    label: string,
    anchor: ReturnType<typeof tourFieldAttr>
  ) => (
    <Select
      value={value}
      onChange={onPick}
      options={targetOptions(value)}
      aria-label={label}
      anchor={anchor}
    />
  );

  // Removing a split asks which route stays; each choice names what goes with it.
  const lines = routeLines(node, byId, positionName);
  const keepChoices = [...new Map(lines.map((l) => [l.to, l])).values()];
  const removeLabel = `Remove module ${n}`;
  const removeButton =
    keepChoices.length > 1 ? (
      <OverflowMenu
        ariaLabel={removeLabel}
        triggerIcon={Trash2}
        triggerTitle={removeLabel}
        triggerClassName="rounded-lg text-slate-500 hover:bg-red-50 hover:text-brand-red-primary"
        triggerStyle={{ width: 32, height: 32 }}
        triggerAnchor={tourFieldAttr(
          'learning.path-module-remove',
          'learning',
          key
        )}
        items={keepChoices.map((l, i) => {
          const dropped = tidyPath(removeHealing(nodes, node.id, l.to)).dropped;
          return {
            id: `keep-${i + 1}`,
            label: `Keep ${l.label}`,
            description: dropped.length
              ? `Also removes ${andList(dropped.map((d) => titleText(byId.get(d.moduleId))))}`
              : 'Removes only this module',
            destructive: true,
            onClick: () => onRemove(l.to),
            anchor: tourFieldAttr(
              'learning.path-module-keep',
              'learning',
              `${n}-${i + 1}`
            ),
          };
        })}
        destructiveLast={false}
      />
    ) : (
      <IconButton
        icon={<Trash2 className="h-4 w-4" />}
        label={removeLabel}
        variant="danger-hover"
        size="sm"
        onClick={() => onRemove()}
        {...tourFieldAttr('learning.path-module-remove', 'learning', key)}
      />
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
    // A new route joins Everyone else until a module goes on it.
    const addBranch = () => {
      if (next.kind === 'position')
        setNext({
          ...next,
          branches: [...next.branches, { ids: [], to: next.otherwise }],
        });
      if (next.kind === 'level')
        setNext({
          ...next,
          branches: [...next.branches, { ids: [], to: next.otherwise }],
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
                <SectionLabel className="flex-1">Route {i + 1}</SectionLabel>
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
              <FieldShell label="Goes to">
                {targetSelect(
                  b.to,
                  (to) => setBranch(i, { to }),
                  `Where route ${i + 1} from module ${n} goes`,
                  tourFieldAttr('learning.path-branch-to', 'learning', bKey)
                )}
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
        <FieldShell label="Everyone else goes to">
          {targetSelect(
            next.otherwise,
            (to) => setNext({ ...next, otherwise: to }),
            `Where everyone else goes after module ${n}`,
            tourFieldAttr('learning.path-otherwise', 'learning', key)
          )}
        </FieldShell>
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
        {removeButton}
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
      <FieldShell label="After this module">
        <Select
          value={next.kind}
          onChange={(kind) => {
            const found = KINDS.find((k) => k.value === kind);
            if (found)
              setNext(changeKind(next, found.value, scored[0]?.id ?? ''));
          }}
          options={KINDS}
          aria-label={`What comes after module ${n}`}
          anchor={tourFieldAttr('learning.path-next', 'learning', key)}
        />
      </FieldShell>

      {next.kind === 'go' && (
        <FieldShell label="Goes to">
          {targetSelect(
            next.to,
            (to) => setNext({ kind: 'go', to }),
            `Where module ${n} goes`,
            tourFieldAttr('learning.path-to', 'learning', key)
          )}
        </FieldShell>
      )}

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
                    : [{ value: next.partId, label: 'Select a scored part' }]),
                  ...scored.map((p) => ({
                    value: p.id,
                    label: p.title || 'Untitled part',
                  })),
                ]}
                aria-label={`Scored part in module ${n}`}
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
          <FieldShell label={`Scored ${next.minPercent}% or more goes to`}>
            {targetSelect(
              next.pass,
              (pass) => setNext({ ...next, pass }),
              `Where module ${n} goes at ${next.minPercent}% or more`,
              tourFieldAttr('learning.path-pass', 'learning', key)
            )}
          </FieldShell>
          <FieldShell label={`Scored under ${next.minPercent}% goes to`}>
            {targetSelect(
              next.otherwise,
              (otherwise) => setNext({ ...next, otherwise }),
              `Where module ${n} goes under ${next.minPercent}%`,
              tourFieldAttr('learning.path-otherwise', 'learning', key)
            )}
          </FieldShell>
        </>
      )}

      {branchRows}
    </section>
  );
};

/** Keeps only known building levels. */
function toggleAll(ids: readonly string[]): BuildingType[] {
  return LEVEL_IDS.filter((l) => ids.includes(l));
}
