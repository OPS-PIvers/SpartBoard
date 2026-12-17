import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Map as MapIcon,
  MousePointerClick,
  Plus,
  SlidersHorizontal,
} from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { Button } from '@/components/common/Button';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { logError } from '@/utils/logError';
import type { LearningConfig } from '@/config/professionalLearning';
import type { LearningModule } from '@/config/professionalLearningModules';
import { hoursText } from '@/config/professionalLearningDelivery';
import {
  FINISH,
  MAP_CARD_H,
  MAP_CARD_W,
  MAX_PATH_MODULES,
  nextTargets,
  pathProblems,
  reachable,
  retarget,
  routeHours,
  scoredParts,
  type LearningPath,
  type PathNode,
} from '@/config/professionalLearningPaths';
import { savePath } from '../data/learningModules';
import { PathMap } from '../PathMap';
import { LearningFields, type FieldAnchors } from './LearningFields';
import { PathNodeEditor } from './PathNodeEditor';

const PATH_ANCHORS: FieldAnchors = {
  status: tourAttr('learning.path-status'),
  catalog: tourAttr('learning.path-catalog'),
  title: tourAttr('learning.path-title'),
  objective: tourAttr('learning.path-objective'),
  hours: tourAttr('learning.path-hours'),
  format: tourAttr('learning.path-format'),
  category: tourAttr('learning.path-category'),
  topics: tourAttr('learning.path-topics'),
  positions: tourAttr('learning.path-positions'),
  levels: tourAttr('learning.path-levels'),
  tags: tourAttr('learning.path-tags'),
};

type Tab = 'map' | 'details';
const TABS = [
  {
    value: 'map' as const,
    label: 'Map',
    icon: MapIcon,
    anchor: tourAttr('learning.path-tab-map'),
  },
  {
    value: 'details' as const,
    label: 'Details',
    icon: SlidersHorizontal,
    anchor: tourAttr('learning.path-tab-details'),
  },
];

const newNodeId = () => crypto.randomUUID().slice(0, 8);

const tileClass =
  'flex h-full w-full items-center justify-center gap-1.5 rounded-xl border-2 border-dashed text-sm font-semibold';

interface Props {
  initial: LearningPath;
  isNew: boolean;
  config: LearningConfig;
  /** The modules this author may put on a path. */
  modules: readonly LearningModule[];
  onClose: () => void;
}

/** Builds one path on its map of modules and routes, with its details on a second tab (L20, L21). */
export const PathEditor: React.FC<Props> = ({
  initial,
  isNew,
  config,
  modules,
  onClose,
}) => {
  const [p, setP] = useState(initial);
  const [tab, setTab] = useState<Tab>('map');
  const [selectedId, setSelectedId] = useState(initial.nodes[0]?.id ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [savedOnce, setSavedOnce] = useState(false);
  const byId = useMemo(() => new Map(modules.map((m) => [m.id, m])), [modules]);
  const problems = pathProblems(p, byId);
  const set = (patch: Partial<LearningPath>) =>
    setP((prev) => ({ ...prev, ...patch }));
  const setNodes = (fn: (nodes: PathNode[]) => PathNode[]) =>
    setP((prev) => ({ ...prev, nodes: fn(prev.nodes) }));
  const used = new Set(p.nodes.map((n) => n.moduleId));
  const unused = modules.filter((m) => !used.has(m.id));
  const hours = routeHours(p.nodes, (id) => byId.get(id)?.hours ?? 0);
  const reach = reachable(p.nodes);
  const selectedIndex = p.nodes.findIndex((n) => n.id === selectedId);
  const selected = selectedIndex >= 0 ? p.nodes[selectedIndex] : undefined;
  const positionName = (id: string) =>
    config.positions.find((x) => x.id === id)?.name ?? 'Removed position';

  const issueOf = (node: PathNode): string => {
    const m = byId.get(node.moduleId);
    const at = p.nodes.indexOf(node);
    if (!m) return 'Module removed';
    if (!reach.has(node.id)) return 'No route leads here';
    const back = nextTargets(node.next).some(
      (t) => t !== FINISH && p.nodes.findIndex((x) => x.id === t) <= at
    );
    if (back) return 'Route leads back';
    const next = node.next;
    if (
      next.kind === 'score' &&
      !scoredParts(m).some((x) => x.id === next.partId)
    )
      return 'Select a scored Part';
    if (next.kind === 'position' && next.branches.some((b) => !b.ids.length))
      return 'Select positions';
    if (next.kind === 'level' && next.branches.some((b) => !b.ids.length))
      return 'Select building levels';
    if (p.status === 'published' && m.status !== 'published')
      return 'Draft module';
    return '';
  };

  const addNode = (moduleId: string) => {
    const id = newNodeId();
    setNodes((nodes) => {
      const last = nodes[nodes.length - 1];
      const linked =
        last && last.next.kind === 'go' && last.next.to === FINISH
          ? [
              ...nodes.slice(0, -1),
              { ...last, next: { kind: 'go' as const, to: id } },
            ]
          : nodes;
      return [...linked, { id, moduleId, next: { kind: 'go', to: FINISH } }];
    });
    setSelectedId(id);
  };

  const removeNode = (node: PathNode, at: number) => {
    setNodes((nodes) =>
      nodes
        .filter((x) => x.id !== node.id)
        .map((x) => ({ ...x, next: retarget(x.next, node.id) }))
    );
    const neighbour = p.nodes[at - 1] ?? p.nodes[at + 1];
    setSelectedId(neighbour?.id ?? '');
  };

  const save = async () => {
    setTried(true);
    if (problems.length > 0) return;
    setSaving(true);
    setError(null);
    const saved = {
      ...p,
      version: isNew && !savedOnce ? 1 : p.version + 1,
      updatedAt: Date.now(),
    };
    try {
      await savePath(saved);
      setSavedOnce(true);
      onClose();
    } catch (err) {
      logError('ProfessionalLearning save path', err, { pathId: p.id });
      setError("The path couldn't be saved. Try again.");
      setSaving(false);
    }
  };

  const canAdd = p.nodes.length < MAX_PATH_MODULES && unused.length > 0;
  const addItems = unused.map((m) => ({
    id: m.id,
    label: m.title || 'Untitled module',
    description:
      m.status === 'published'
        ? hoursText(m.hours)
        : `${hoursText(m.hours)} · Draft`,
    onClick: () => addNode(m.id),
  }));
  const addContent = (
    <>
      <Plus className="h-4 w-4" aria-hidden />
      Add module
    </>
  );
  const firstTile =
    p.nodes.length > 0 ? null : canAdd ? (
      <OverflowMenu
        ariaLabel="Add module"
        placement="bottom-start"
        triggerStyle={{ width: MAP_CARD_W, height: MAP_CARD_H }}
        triggerClassName={`${tileClass} border-brand-blue-primary/40 bg-white text-brand-blue-primary hover:border-brand-blue-primary hover:bg-brand-blue-lighter`}
        triggerContent={addContent}
        triggerAnchor={tourAttr('learning.path-module-add')}
        items={addItems}
      />
    ) : (
      <div className={`${tileClass} border-slate-300 bg-white text-slate-600`}>
        Build a module first
      </div>
    );

  const summary =
    p.nodes.length === 0
      ? ''
      : [
          `${p.nodes.length} ${p.nodes.length === 1 ? 'module' : 'modules'}`,
          hours.min === hours.max
            ? hoursText(hours.max)
            : `${hours.min} to ${hoursText(hours.max)}`,
        ].join(' · ');

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="quiet"
          textCase="sentence"
          icon={<ArrowLeft className="h-4 w-4" />}
          onClick={onClose}
          {...tourAttr('learning.path-back')}
        >
          Paths
        </Button>
        <div className="order-last flex min-w-0 basis-full flex-col sm:order-none sm:basis-0 sm:flex-1">
          <h2 className="truncate text-lg font-bold text-slate-900">
            {p.title || (isNew ? 'New path' : 'Untitled path')}
          </h2>
          {summary && (
            <p className="truncate text-xs text-slate-600">{summary}</p>
          )}
        </div>
        <SegmentedControl
          className="ml-auto sm:ml-0"
          size="sm"
          ariaLabel="Path editor"
          value={tab}
          onChange={setTab}
          options={TABS}
        />
        <Button
          textCase="sentence"
          isLoading={saving}
          disabled={saving}
          onClick={() => void save()}
          {...tourAttr('learning.path-save')}
        >
          Save
        </Button>
      </div>

      {tried && problems.length > 0 && (
        <ul
          role="alert"
          className="flex flex-col gap-1 rounded-xl border border-brand-red-primary/30 bg-red-50 px-4 py-3 text-sm text-brand-red-primary"
        >
          {problems.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-sm font-medium text-brand-red-primary">
          {error}
        </p>
      )}

      {tab === 'details' ? (
        <div
          role="tabpanel"
          aria-label="Details"
          className="flex flex-col gap-5"
        >
          <LearningFields
            value={p}
            onChange={set}
            config={config}
            minHours={0}
            anchors={PATH_ANCHORS}
          />
        </div>
      ) : (
        <div
          role="tabpanel"
          aria-label="Map"
          className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]"
        >
          <div className="min-w-0 rounded-2xl border border-slate-200 bg-slate-50 bg-[radial-gradient(circle,#cbd5e1_1px,transparent_1px)] [background-size:18px_18px]">
            {p.nodes.length > 0 && (
              <div className="flex justify-end px-3 pt-3">
                {canAdd ? (
                  <OverflowMenu
                    ariaLabel="Add module"
                    placement="bottom-end"
                    triggerClassName="gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-brand-blue-primary shadow-xs hover:border-brand-blue-primary"
                    triggerContent={addContent}
                    triggerAnchor={tourAttr('learning.path-module-add')}
                    items={addItems}
                  />
                ) : (
                  <Button
                    variant="outline"
                    textCase="sentence"
                    size="sm"
                    icon={<Plus className="h-4 w-4" />}
                    disabled
                    title={
                      unused.length === 0
                        ? 'Every module is on this path.'
                        : `A path holds up to ${MAX_PATH_MODULES} modules.`
                    }
                    {...tourAttr('learning.path-module-add')}
                  >
                    Add module
                  </Button>
                )}
              </div>
            )}
            <PathMap
              nodes={p.nodes}
              modules={byId}
              positionName={positionName}
              issueOf={issueOf}
              selectedId={selected?.id}
              onSelect={setSelectedId}
              cardAttrs={(i) =>
                tourFieldAttr('learning.path-node', 'learning', String(i + 1))
              }
              addTile={firstTile}
            />
          </div>
          <div className="lg:sticky lg:top-4">
            {selected ? (
              <PathNodeEditor
                key={selected.id}
                node={selected}
                index={selectedIndex}
                nodes={p.nodes}
                modules={modules}
                config={config}
                onChange={(next) =>
                  setNodes((nodes) =>
                    nodes.map((x) => (x.id === next.id ? next : x))
                  )
                }
                onMove={(to) =>
                  setNodes((nodes) => {
                    const next = [...nodes];
                    const [moved] = next.splice(selectedIndex, 1);
                    next.splice(to, 0, moved);
                    return next;
                  })
                }
                onRemove={() => removeNode(selected, selectedIndex)}
              />
            ) : (
              <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
                <MousePointerClick
                  className="h-6 w-6 text-slate-400"
                  aria-hidden
                />
                <p className="text-sm font-semibold text-slate-900">
                  {p.nodes.length === 0
                    ? 'No modules yet'
                    : 'No module selected'}
                </p>
                <p className="text-sm text-slate-600">
                  {p.nodes.length === 0
                    ? 'Select Add module on the map.'
                    : 'Select a module on the map.'}
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
