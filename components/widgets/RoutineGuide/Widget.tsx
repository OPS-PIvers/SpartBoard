import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Info,
  List,
  RectangleHorizontal,
  Rocket,
  Star,
} from 'lucide-react';
import {
  RoutineGuideCategory,
  RoutineGuideConfig,
  RoutineGuideFilter,
  RoutineGuideGlobalConfig,
  RoutineGuideRoutine,
  RoutineGuideStep,
  WidgetComponentProps,
} from '@/types';
import { useDashboardActions } from '@/context/dashboardCanvasStore';
import { useAuth } from '@/context/useAuth';
import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import { WidgetLayout } from '../WidgetLayout';
import { prepareLaunchConfig } from '@/components/widgets/InstructionalRoutines/constants';
import {
  getRoutineGuideColor,
  hasRoutineInfo,
  resolveRoutineGuideCategories,
  resolveRoutineGuideLibrary,
  sortRoutinesForLibrary,
} from '@/config/routineGuide';
import { RoutineIcon } from './RoutineIcon';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { AllSteps } from './AllSteps';
import { RoutineInfoModal } from './RoutineInfoModal';
import {
  GROUP_FILTER_PREFIX,
  useRoutineGuideGroups,
} from './useRoutineGuideGroups';
import { SearchField } from '@/components/common/SearchField';
import { SectionLabel } from '@/components/common/SectionLabel';

// Keeps corner controls clear of DraggableWindow's 24px corner resize handles.
const CORNER_CLEARANCE = 'max(26px, 3cqmin)';

const SCOPES: { id: RoutineGuideFilter; label: string }[] = [
  { id: 'grade', label: 'My grades' },
  { id: 'favorites', label: 'Favorites' },
  { id: 'all', label: 'All routines' },
];

const iconBtn =
  'shrink-0 flex items-center justify-center rounded-md text-slate-500 hover:bg-slate-900/5 hover:text-slate-800 transition-colors';
const smallIcon = { width: 'min(18px, 5cqmin)', height: 'min(18px, 5cqmin)' };

const ToolLaunchButton: React.FC<{ step: RoutineGuideStep; lg?: boolean }> = ({
  step,
  lg,
}) => {
  const { addWidget } = useDashboardActions();
  const { canAccessWidget } = useAuth();
  const tool = step.attachedWidget;
  if (!tool || !canAccessWidget(tool.type)) return null;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        const config = prepareLaunchConfig(tool.type, tool.config);
        addWidget(tool.type, config ? { config } : {});
      }}
      {...tourTypeAttr('routine-guide.tool', 'routineGuide')}
      className="inline-flex items-center shrink-0 rounded-lg border border-slate-300 bg-white text-slate-700 font-bold hover:bg-slate-50 transition-colors"
      style={{
        gap: 'min(6px, 1.5cqmin)',
        padding: lg
          ? 'min(8px, 2cqmin) min(14px, 3.5cqmin)'
          : 'min(4px, 1cqmin) min(8px, 2cqmin)',
        fontSize: lg
          ? 'calc(min(15px, 4.5cqmin) * var(--widget-text-scale, 1))'
          : 'calc(min(12px, 3.5cqmin) * var(--widget-text-scale, 1))',
      }}
    >
      <Rocket style={{ width: '1.1em', height: '1.1em' }} />
      {tool.label}
    </button>
  );
};

const StepBadge: React.FC<{ step: RoutineGuideStep; size: string }> = ({
  step,
  size,
}) => {
  const color = getRoutineGuideColor(step.color);
  if (step.imageUrl) {
    return (
      <img
        src={step.imageUrl}
        alt=""
        className="shrink-0 object-cover rounded-lg border border-slate-200 bg-white"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      className="shrink-0 rounded-full flex items-center justify-center"
      style={{
        width: size,
        height: size,
        backgroundColor: color.tint,
        color: color.ink,
      }}
    >
      <RoutineIcon name={step.icon} style={{ width: '55%', height: '55%' }} />
    </span>
  );
};

const RoutineLibrary: React.FC<{
  routines: RoutineGuideRoutine[];
  categories: RoutineGuideCategory[];
  groups: { id: string; name: string }[];
  loading?: boolean;
  filter: RoutineGuideFilter;
  favorites: string[];
  onFilter: (f: RoutineGuideFilter) => void;
  onToggleFavorite: (id: string) => void;
  onSelect: (r: RoutineGuideRoutine) => void;
}> = ({
  routines,
  categories,
  groups,
  loading,
  filter,
  favorites,
  onFilter,
  onToggleFavorite,
  onSelect,
}) => {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const shown = q
    ? routines.filter((r) => r.name.toLowerCase().includes(q))
    : routines;
  return (
    <div className="h-full w-full flex flex-col">
      <div
        className="shrink-0 flex items-center border-b border-slate-200"
        style={{
          gap: 'min(8px, 2cqmin)',
          padding: `min(8px, 2cqmin) ${CORNER_CLEARANCE}`,
        }}
      >
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder="Search"
          ariaLabel="Search routines"
          anchor={tourTypeAttr('routine-guide.search', 'routineGuide')}
          size="scaled"
          className="flex-1 min-w-0"
        />
        <select
          aria-label="Show"
          {...tourTypeAttr('routine-guide.filter', 'routineGuide')}
          value={filter}
          onChange={(e) => onFilter(e.target.value)}
          className="shrink-0 rounded-lg border border-slate-300 bg-white text-slate-800 font-semibold"
          style={{
            fontSize:
              'calc(min(14px, 4.25cqmin) * var(--widget-text-scale, 1))',
            padding: 'min(5px, 1.25cqmin) min(6px, 1.5cqmin)',
            maxWidth: '45%',
          }}
        >
          {SCOPES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
          {categories.length > 0 && (
            <optgroup label="Categories">
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </optgroup>
          )}
          {groups.length > 0 && (
            <optgroup label="My teams">
              {groups.map((g) => (
                <option key={g.id} value={`${GROUP_FILTER_PREFIX}${g.id}`}>
                  {g.name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">
        {loading && shown.length === 0 ? null : shown.length === 0 ? (
          <p
            className="text-center text-slate-500 font-medium"
            style={{
              fontSize:
                'calc(min(14px, 4.5cqmin) * var(--widget-text-scale, 1))',
              padding: 'min(24px, 6cqmin)',
            }}
          >
            {q
              ? 'No routines'
              : filter === 'favorites'
                ? 'No favorites yet'
                : filter.startsWith(GROUP_FILTER_PREFIX)
                  ? "No routines in this group's goals"
                  : 'No routines'}
          </p>
        ) : (
          <ul
            className="grid"
            style={{
              gridTemplateColumns:
                'repeat(auto-fill, minmax(max(96px, 22cqw), 1fr))',
              gap: 'min(10px, 2.5cqmin)',
              padding:
                'min(10px, 2.5cqmin) min(10px, 2.5cqmin) min(16px, 4cqmin)',
            }}
          >
            {shown.map((r, routineIndex) => {
              const color = getRoutineGuideColor(r.color);
              const fav = favorites.includes(r.id);
              return (
                <li key={r.id} className="relative aspect-square">
                  <button
                    type="button"
                    onClick={() => onSelect(r)}
                    {...tourFieldAttr(
                      'routine-guide.routine',
                      'routineGuide',
                      `routine-${routineIndex + 1}`
                    )}
                    className="relative h-full w-full overflow-hidden flex items-center justify-center text-center rounded-xl text-white hover:brightness-110 transition"
                    style={{ backgroundColor: color.ink, padding: '12%' }}
                  >
                    <RoutineIcon
                      name={r.icon}
                      aria-hidden="true"
                      className="absolute pointer-events-none opacity-20"
                      style={{ width: '72%', height: '72%' }}
                    />
                    <span
                      className="relative font-black leading-tight line-clamp-3"
                      style={{
                        fontSize:
                          'calc(min(17px, 4.75cqmin) * var(--widget-text-scale, 1))',
                      }}
                    >
                      {r.name}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={
                      fav ? `Unfavorite ${r.name}` : `Favorite ${r.name}`
                    }
                    aria-pressed={fav}
                    onClick={() => onToggleFavorite(r.id)}
                    {...tourFieldAttr(
                      'routine-guide.favorite',
                      'routineGuide',
                      `routine-${routineIndex + 1}`
                    )}
                    className={`absolute top-0 right-0 text-white transition-opacity ${
                      fav ? 'opacity-100' : 'opacity-50 hover:opacity-90'
                    }`}
                    style={{ padding: 'min(8px, 2cqmin)' }}
                  >
                    <Star
                      fill={fav ? 'currentColor' : 'none'}
                      style={{
                        width: 'min(16px, 4.5cqmin)',
                        height: 'min(16px, 4.5cqmin)',
                      }}
                    />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};

const StepView: React.FC<{
  step: RoutineGuideStep;
  index: number;
  total: number;
  onMove: (i: number) => void;
}> = ({ step, index, total, onMove }) => {
  const color = getRoutineGuideColor(step.color);
  const navBtn =
    'flex items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-30 disabled:hover:bg-white transition-colors';
  return (
    <div className="h-full w-full flex flex-col">
      <div
        className="flex-1 min-h-0 flex flex-col items-center justify-center text-center"
        style={{ padding: 'min(16px, 4cqmin)', gap: 'min(12px, 3cqmin)' }}
      >
        <StepBadge
          step={step}
          size={step.imageUrl ? 'min(220px, 42cqmin)' : 'min(96px, 24cqmin)'}
        />
        {step.label && (
          <SectionLabel
            as="span"
            size="inherit"
            weight="black"
            tracking="wider"
            tone="inherit"
            block={false}
            style={{
              fontSize:
                'calc(min(15px, 4.5cqmin) * var(--widget-text-scale, 1))',
              color: color.ink,
            }}
          >
            {step.label}
          </SectionLabel>
        )}
        <p
          className="font-bold text-slate-800 leading-snug"
          style={{
            fontSize: 'calc(min(34px, 8cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {step.text}
        </p>
        <ToolLaunchButton step={step} lg />
      </div>
      <div
        className="shrink-0 flex items-center justify-between border-t border-slate-200"
        style={{ padding: `min(10px, 2.5cqmin) ${CORNER_CLEARANCE}` }}
      >
        <button
          type="button"
          aria-label="Previous step"
          {...tourTypeAttr('routine-guide.prev', 'routineGuide')}
          disabled={index === 0}
          onClick={() => onMove(index - 1)}
          className={navBtn}
          style={{ width: 'min(40px, 11cqmin)', height: 'min(40px, 11cqmin)' }}
        >
          <ChevronLeft style={{ width: '60%', height: '60%' }} />
        </button>
        <span
          className="font-bold text-slate-600 tabular-nums"
          style={{
            fontSize: 'calc(min(14px, 4.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          Step {index + 1} of {total}
        </span>
        <button
          type="button"
          aria-label="Next step"
          {...tourTypeAttr('routine-guide.next', 'routineGuide')}
          disabled={index >= total - 1}
          onClick={() => onMove(index + 1)}
          className={navBtn}
          style={{ width: 'min(40px, 11cqmin)', height: 'min(40px, 11cqmin)' }}
        >
          <ChevronRight style={{ width: '60%', height: '60%' }} />
        </button>
      </div>
    </div>
  );
};

export const RoutineGuideWidget: React.FC<WidgetComponentProps> = ({
  widget,
}) => {
  const { updateWidget, addWidget } = useDashboardActions();
  const {
    featurePermissions,
    userGradeLevels,
    savedWidgetPresets,
    saveWidgetPreset,
  } = useAuth();
  const [infoOpen, setInfoOpen] = useState(false);
  const config = widget.config as RoutineGuideConfig;
  const prefs = savedWidgetPresets.routineGuide as
    Partial<RoutineGuideConfig> | undefined;
  const favorites = useMemo(() => prefs?.favorites ?? [], [prefs?.favorites]);
  const savedFilter: RoutineGuideFilter = prefs?.libraryFilter ?? 'grade';
  const groupScope = useRoutineGuideGroups(savedFilter);
  const filter: RoutineGuideFilter =
    savedFilter.startsWith(GROUP_FILTER_PREFIX) && groupScope.missing
      ? 'grade'
      : savedFilter;

  const globalConfig = featurePermissions.find(
    (p) => p.widgetType === 'routineGuide'
  )?.config as RoutineGuideGlobalConfig | undefined;
  const library = useMemo(
    () => resolveRoutineGuideLibrary(globalConfig),
    [globalConfig]
  );
  const categories = useMemo(
    () => resolveRoutineGuideCategories(globalConfig),
    [globalConfig]
  );

  const visible = useMemo(() => {
    const inGrades = (r: RoutineGuideRoutine) =>
      userGradeLevels.length === 0 ||
      r.gradeLevels.length === 0 ||
      r.gradeLevels.some((g) => userGradeLevels.includes(g));
    let list: RoutineGuideRoutine[];
    if (filter === 'all') list = library;
    else if (filter === 'favorites')
      list = library.filter((r) => favorites.includes(r.id));
    else if (filter === 'grade') list = library.filter(inGrades);
    else if (filter.startsWith(GROUP_FILTER_PREFIX))
      list = library.filter((r) => groupScope.routineIds.has(r.id));
    else list = library.filter((r) => r.categoryIds.includes(filter));
    return sortRoutinesForLibrary(list, favorites);
  }, [library, filter, favorites, userGradeLevels, groupScope.routineIds]);

  const update = (patch: Partial<RoutineGuideConfig>) =>
    updateWidget(widget.id, { config: { ...config, ...patch } });

  const routine = config.selectedRoutineId
    ? library.find((r) => r.id === config.selectedRoutineId)
    : undefined;
  const isDisplay = config.mode === 'display';

  if (!routine || routine.steps.length === 0) {
    return (
      <WidgetLayout
        padding="p-0"
        contentClassName="flex-1 min-h-0"
        content={
          <RoutineLibrary
            routines={visible}
            categories={categories}
            groups={groupScope.groups}
            loading={
              filter.startsWith(GROUP_FILTER_PREFIX) && groupScope.loading
            }
            filter={filter}
            favorites={favorites}
            onFilter={(f) =>
              saveWidgetPreset('routineGuide', { libraryFilter: f })
            }
            onToggleFavorite={(id) =>
              saveWidgetPreset('routineGuide', {
                favorites: favorites.includes(id)
                  ? favorites.filter((f) => f !== id)
                  : [...favorites, id],
              })
            }
            onSelect={(r) => update({ selectedRoutineId: r.id, stepIndex: 0 })}
          />
        }
      />
    );
  }

  const stepIndex = Math.min(
    Math.max(config.stepIndex ?? 0, 0),
    routine.steps.length - 1
  );
  const view = config.view ?? 'step';
  const routineColor = getRoutineGuideColor(routine.color);
  const viewBtn = (active: boolean) =>
    `flex items-center justify-center rounded-md transition-colors ${
      active ? 'bg-slate-800 text-white' : 'text-slate-500 hover:bg-slate-900/5'
    }`;
  const defaults = WIDGET_DEFAULTS.routineGuide;

  return (
    <>
      <WidgetLayout
        padding="p-0"
        contentClassName="flex-1 min-h-0"
        header={
          <div
            className="flex items-center border-b border-slate-200"
            style={{
              gap: 'min(8px, 2cqmin)',
              padding: `min(8px, 2cqmin) ${CORNER_CLEARANCE}`,
            }}
          >
            {!isDisplay && (
              <button
                type="button"
                aria-label="All routines"
                {...tourTypeAttr('routine-guide.back', 'routineGuide')}
                onClick={() =>
                  update({ selectedRoutineId: null, stepIndex: 0 })
                }
                className={iconBtn}
                style={{ padding: 'min(6px, 1.5cqmin)' }}
              >
                <ArrowLeft style={smallIcon} />
              </button>
            )}
            <RoutineIcon
              name={routine.icon}
              className="shrink-0"
              style={{ ...smallIcon, color: routineColor.ink }}
            />
            <h3
              className="flex-1 min-w-0 truncate font-black text-slate-800"
              style={{
                fontSize:
                  'calc(min(16px, 5cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {routine.name}
            </h3>
            {hasRoutineInfo(routine) && (
              <button
                type="button"
                aria-label={`About ${routine.name}`}
                {...tourTypeAttr('routine-guide.info', 'routineGuide')}
                onClick={() => setInfoOpen(true)}
                className={iconBtn}
                style={{ padding: 'min(6px, 1.5cqmin)' }}
              >
                <Info style={smallIcon} />
              </button>
            )}
            {isDisplay ? (
              <div
                role="group"
                aria-label="Step view"
                className="shrink-0 flex rounded-lg border border-slate-200 bg-white"
                style={{
                  padding: 'min(2px, 0.5cqmin)',
                  gap: 'min(2px, 0.5cqmin)',
                }}
              >
                <button
                  type="button"
                  aria-label="Current step"
                  {...tourFieldAttr(
                    'routine-guide.view',
                    'routineGuide',
                    'step'
                  )}
                  aria-pressed={view === 'step'}
                  onClick={() => update({ view: 'step' })}
                  className={viewBtn(view === 'step')}
                  style={{ padding: 'min(5px, 1.25cqmin)' }}
                >
                  <RectangleHorizontal style={smallIcon} />
                </button>
                <button
                  type="button"
                  aria-label="All steps"
                  {...tourFieldAttr(
                    'routine-guide.view',
                    'routineGuide',
                    'all'
                  )}
                  aria-pressed={view === 'all'}
                  onClick={() => update({ view: 'all' })}
                  className={viewBtn(view === 'all')}
                  style={{ padding: 'min(5px, 1.25cqmin)' }}
                >
                  <List style={smallIcon} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() =>
                  addWidget('routineGuide', {
                    w: defaults.w,
                    h: defaults.h,
                    config: {
                      selectedRoutineId: routine.id,
                      stepIndex: 0,
                      view: 'step',
                      mode: 'display',
                    },
                  })
                }
                {...tourTypeAttr('routine-guide.launch', 'routineGuide')}
                className="shrink-0 inline-flex items-center rounded-lg bg-slate-800 text-white font-bold hover:bg-slate-900 transition-colors"
                style={{
                  gap: 'min(6px, 1.5cqmin)',
                  padding: 'min(6px, 1.5cqmin) min(10px, 2.5cqmin)',
                  fontSize:
                    'calc(min(13px, 4cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                <Rocket style={{ width: '1.1em', height: '1.1em' }} />
                Launch
              </button>
            )}
          </div>
        }
        content={
          !isDisplay ? (
            <AllSteps steps={routine.steps} />
          ) : view === 'all' ? (
            <AllSteps
              steps={routine.steps}
              index={stepIndex}
              onMove={(i) => update({ stepIndex: i })}
              renderTool={(step) => <ToolLaunchButton step={step} />}
            />
          ) : (
            <StepView
              step={routine.steps[stepIndex]}
              index={stepIndex}
              total={routine.steps.length}
              onMove={(i) => update({ stepIndex: i })}
            />
          )
        }
      />
      {infoOpen && (
        <RoutineInfoModal
          routine={routine}
          onClose={() => setInfoOpen(false)}
        />
      )}
    </>
  );
};
