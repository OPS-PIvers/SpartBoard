import React, { useEffect, useEffectEvent, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Map as MapIcon,
  MousePointerClick,
  Plus,
  Redo2,
  SlidersHorizontal,
  Undo2,
} from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { Button } from '@/components/common/Button';
import { IconButton } from '@/components/common/IconButton';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { logError } from '@/utils/logError';
import { isTextEntryTarget } from '@/utils/domHelpers';
import type { LearningConfig } from '@/config/professionalLearning';
import type { LearningModule } from '@/config/professionalLearningModules';
import { hoursText } from '@/config/professionalLearningDelivery';
import {
  MAP_CARD_H,
  MAP_CARD_W,
  MAX_PATH_MODULES,
  insertOnLine,
  nextTargets,
  orderNodes,
  pathProblems,
  reachable,
  removeHealing,
  routeHours,
  scoredParts,
  tidyPath,
  FINISH,
  type LearningPath,
  type Outlet,
  type PathLine,
  type PathNode,
  type PathTarget,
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
const HISTORY = 50;

const tileClass =
  'flex h-full w-full items-center justify-center gap-1.5 rounded-xl border-2 border-dashed text-sm font-semibold';

/** A line's tour field: "start", "2", "2-pass", "2-else" or "2-1" for module 2's first route. */
const lineKey = (line: PathLine, number: (id: string) => number) => {
  if (line.from === null) return 'start';
  const n = number(line.from);
  const outlet: Outlet = line.outlet;
  if (outlet === 'to') return String(n);
  if (outlet === 'pass') return `${n}-pass`;
  if (outlet === 'otherwise') return `${n}-else`;
  return `${n}-${outlet + 1}`;
};

/** "A", "A and B", "A, B and C". */
const andList = (names: readonly string[]) =>
  names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

interface Props {
  initial: LearningPath;
  isNew: boolean;
  config: LearningConfig;
  /** The modules this author may put on a path. */
  modules: readonly LearningModule[];
  onClose: () => void;
}

/** Builds one path on its map: a + on every line adds a module there, and removing one joins the lines around it (L20, L21). */
export const PathEditor: React.FC<Props> = ({
  initial,
  isNew,
  config,
  modules,
  onClose,
}) => {
  const [p, setP] = useState(() => ({
    ...initial,
    nodes: orderNodes(initial.nodes),
  }));
  const [past, setPast] = useState<PathNode[][]>([]);
  const [future, setFuture] = useState<PathNode[][]>([]);
  const [notice, setNotice] = useState<string | null>(null);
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
  const used = new Set(p.nodes.map((n) => n.moduleId));
  const unused = modules.filter((m) => !used.has(m.id));
  const hours = routeHours(p.nodes, (id) => byId.get(id)?.hours ?? 0);
  const reach = reachable(p.nodes);
  const selectedIndex = p.nodes.findIndex((n) => n.id === selectedId);
  const selected = selectedIndex >= 0 ? p.nodes[selectedIndex] : undefined;
  const positionName = (id: string) =>
    config.positions.find((x) => x.id === id)?.name ?? 'Removed position';
  const titleOf = (node: PathNode) =>
    (byId.get(node.moduleId)?.title ?? '') || 'Untitled module';
  const numberOf = (id: string) => p.nodes.findIndex((n) => n.id === id) + 1;

  /** Every change to the map: drops what no route reaches, orders the rest, and can be undone. */
  const commit = (raw: PathNode[]) => {
    const { nodes, dropped } = tidyPath(raw);
    setPast((prev) => [...prev.slice(1 - HISTORY), p.nodes]);
    setFuture([]);
    set({ nodes });
    setNotice(
      dropped.length
        ? `Removed ${andList(dropped.map(titleOf))} from the path.`
        : null
    );
  };
  const undo = () => {
    const prev = past.at(-1);
    if (!prev) return;
    setPast(past.slice(0, -1));
    setFuture([p.nodes, ...future]);
    set({ nodes: prev });
    setNotice(null);
  };
  const redo = () => {
    const [next, ...rest] = future;
    if (!next) return;
    setFuture(rest);
    setPast([...past, p.nodes]);
    set({ nodes: next });
    setNotice(null);
  };

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || isTextEntryTarget(e.target))
      return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) {
      e.preventDefault();
      undo();
    } else if ((k === 'z' && e.shiftKey) || k === 'y') {
      e.preventDefault();
      redo();
    }
  });
  useEffect(() => {
    if (tab !== 'map') return;
    const handler = (e: KeyboardEvent) => onKey(e);
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [tab]);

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

  const insert = (line: PathLine, moduleId: string) => {
    const id = newNodeId();
    commit(insertOnLine(p.nodes, line, moduleId, id));
    setSelectedId(id);
  };

  const removeNode = (node: PathNode, keep?: PathTarget) => {
    commit(removeHealing(p.nodes, node.id, keep));
    setSelectedId('');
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
  const cannotAdd =
    unused.length === 0
      ? 'Every module is on this path.'
      : `A path holds up to ${MAX_PATH_MODULES} modules.`;
  const addItems = (line: PathLine) =>
    unused.map((m) => ({
      id: m.id,
      label: m.title || 'Untitled module',
      description:
        m.status === 'published'
          ? hoursText(m.hours)
          : `${hoursText(m.hours)} · Draft`,
      onClick: () => insert(line, m.id),
    }));
  const firstTile =
    p.nodes.length > 0 ? null : canAdd ? (
      <OverflowMenu
        ariaLabel="Add module"
        placement="bottom-start"
        triggerStyle={{ width: MAP_CARD_W, height: MAP_CARD_H }}
        triggerClassName={`${tileClass} border-brand-blue-primary/40 bg-white text-brand-blue-primary hover:border-brand-blue-primary hover:bg-brand-blue-lighter`}
        triggerContent={
          <>
            <Plus className="h-4 w-4" aria-hidden />
            Add module
          </>
        }
        triggerAnchor={tourAttr('learning.path-module-add')}
        items={addItems({ from: null, outlet: 'to' })}
      />
    ) : (
      <div className={`${tileClass} border-slate-300 bg-white text-slate-600`}>
        Build a module first
      </div>
    );

  const lineControl = (
    line: PathLine,
    route: { label: string; full: string } | null,
    active: boolean
  ) => {
    const label = route?.label ?? '';
    const where =
      line.from === null
        ? 'at the start'
        : `after module ${numberOf(line.from)}${label ? `, ${label}` : ''}`;
    const tone = active
      ? 'border-brand-blue-primary/50 bg-brand-blue-lighter text-brand-blue-dark'
      : 'border-slate-300 bg-white text-slate-700';
    const content = (
      <>
        {label && <span className="min-w-0 truncate">{label}</span>}
        <Plus
          className={`h-3.5 w-3.5 shrink-0 ${canAdd ? 'text-brand-blue-primary' : 'text-slate-400'}`}
          aria-hidden
        />
      </>
    );
    const shape = label
      ? 'max-w-full gap-1 rounded-full py-0.5 pl-2.5 pr-1.5 text-[11px] font-medium leading-4'
      : 'h-6 w-6 rounded-full';
    if (!canAdd) {
      return (
        <span
          title={(route?.full ?? '') || cannotAdd}
          className={`inline-flex items-center border shadow-xs ${shape} ${tone}`}
        >
          {label ? <span className="min-w-0 truncate">{label}</span> : null}
        </span>
      );
    }
    return (
      <OverflowMenu
        ariaLabel={`Add module ${where}`}
        placement="bottom-start"
        triggerTitle={
          route?.full ? `${route.full}. Add module here.` : 'Add module here'
        }
        triggerClassName={`border shadow-xs hover:border-brand-blue-primary hover:text-brand-blue-primary ${shape} ${tone}`}
        triggerContent={content}
        triggerAnchor={tourFieldAttr(
          'learning.path-insert',
          'learning',
          lineKey(line, numberOf)
        )}
        items={addItems(line)}
      />
    );
  };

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
            <div className="flex flex-wrap items-center gap-2 px-3 pt-3">
              <div className="flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-0.5 shadow-xs">
                <IconButton
                  icon={<Undo2 className="h-4 w-4" />}
                  label="Undo"
                  title="Undo (Ctrl+Z)"
                  variant="muted"
                  size="sm"
                  disabled={past.length === 0}
                  onClick={undo}
                  {...tourAttr('learning.path-undo')}
                />
                <IconButton
                  icon={<Redo2 className="h-4 w-4" />}
                  label="Redo"
                  title="Redo (Ctrl+Y)"
                  variant="muted"
                  size="sm"
                  disabled={future.length === 0}
                  onClick={redo}
                  {...tourAttr('learning.path-redo')}
                />
              </div>
              {notice && (
                <p
                  role="status"
                  className="flex min-w-0 items-center gap-2 rounded-lg bg-white px-3 py-1 text-sm text-slate-700 shadow-xs"
                >
                  <span className="min-w-0 truncate">{notice}</span>
                  <Button
                    variant="quiet"
                    textCase="sentence"
                    size="xs"
                    onClick={undo}
                    {...tourAttr('learning.path-notice-undo')}
                  >
                    Undo
                  </Button>
                </p>
              )}
            </div>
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
              lineControl={lineControl}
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
                positionName={positionName}
                onChange={(next) =>
                  commit(p.nodes.map((x) => (x.id === next.id ? next : x)))
                }
                onRemove={(keep) => removeNode(selected, keep)}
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
