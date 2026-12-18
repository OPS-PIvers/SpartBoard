import type { GuidedLearningTourBinding, WidgetData } from '@/types';
import {
  anchorPrerequisite,
  isTourAnchorId,
  parseTourAnchorRef,
  TOUR_ANCHORS,
  type TourAnchorDef,
  type TourAnchorPrerequisite,
} from '@/config/tourAnchors';
import type { SettingsTab } from '@/components/settings/schema/types';
import {
  findTourAnchor,
  quote,
  type TourAnchorScope,
} from './resolveTourAnchor';
import { asScriptedClick } from './autopilot';

export const TOUR_DOCK_EVENT = 'spart-tour-dock';

export interface TourDockRequest {
  expanded: boolean;
}

const dockElement = () =>
  document.querySelector<HTMLElement>('[data-role="dock"][data-dock-expanded]');

export const isDockExpanded = (): boolean =>
  dockElement()?.getAttribute('data-dock-expanded') === 'true';

const requestDock = (expanded: boolean) =>
  window.dispatchEvent(
    new CustomEvent<TourDockRequest>(TOUR_DOCK_EVENT, { detail: { expanded } })
  );

type TourBinding = Pick<
  GuidedLearningTourBinding,
  'anchor' | 'fallback' | 'slot'
>;

export interface PrerequisiteContext {
  binding: TourBinding;
  scope: TourAnchorScope;
  widgetId: string | null;
  isMinimized: (id: string) => boolean;
  isSelected: (id: string) => boolean;
  select: (id: string | null) => void;
  restore: (id: string) => void;
  isSettingsOpen: (id: string) => boolean;
  setSettingsOpen: (id: string, open: boolean) => void;
  fieldTab?: (
    widgetType: string,
    fieldKey: string
  ) => SettingsTab | null | undefined;
}

export interface PrerequisiteUndo {
  key: string;
  undo: () => void;
}

const restoreIfMinimized = (ctx: PrerequisiteContext, id: string) => {
  if (ctx.isMinimized(id)) ctx.restore(id);
};

const scrollIntoView = (ctx: PrerequisiteContext): PrerequisiteUndo[] => {
  findTourAnchor(ctx.binding, ctx.scope)?.scrollIntoView?.({
    block: 'nearest',
    inline: 'nearest',
  });
  return [];
};

const selectWidget = (ctx: PrerequisiteContext): PrerequisiteUndo[] => {
  const id = ctx.widgetId;
  if (!id) return [];
  restoreIfMinimized(ctx, id);
  if (ctx.isSelected(id)) return [];
  ctx.select(id);
  return [
    {
      key: `select:${id}`,
      undo: () => {
        if (ctx.isSelected(id)) ctx.select(null);
      },
    },
  ];
};

const isActiveTab = (el: Element) =>
  el.getAttribute('aria-selected') === 'true' ||
  el.getAttribute('aria-pressed') === 'true';

const showFieldTab = (ctx: PrerequisiteContext, widgetId: string) => {
  const { widgetType, fieldKey } = parseTourAnchorRef(ctx.binding.anchor);
  if (!widgetType || !fieldKey || !ctx.fieldTab) return;
  if (findTourAnchor(ctx.binding, ctx.scope)) return;
  const tab = ctx.fieldTab(widgetType, fieldKey);
  if (!tab) return;
  const tabEl = document.querySelector<HTMLElement>(
    `[data-tour=${quote(`settings.tab-${tab}`)}][data-tour-widget=${quote(widgetId)}]`
  );
  if (tabEl && !isActiveTab(tabEl)) asScriptedClick(() => tabEl.click());
};

export const settingsUndoKey = (widgetId: string) => `settings:${widgetId}`;

const SATISFIERS: Record<
  TourAnchorPrerequisite,
  (ctx: PrerequisiteContext) => PrerequisiteUndo[]
> = {
  'dock-expanded': (ctx) => {
    if (!dockElement()) return [];
    if (isDockExpanded()) return scrollIntoView(ctx);
    requestDock(true);
    return [
      {
        key: 'dock',
        undo: () => {
          if (isDockExpanded()) requestDock(false);
        },
      },
    ];
  },
  'widget-selected': selectWidget,
  'widget-restored': (ctx) => {
    if (ctx.widgetId) restoreIfMinimized(ctx, ctx.widgetId);
    return [];
  },
  'in-view': scrollIntoView,
  'settings-open': (ctx) => {
    const id = ctx.widgetId;
    if (!id) return [];
    const undos = selectWidget(ctx);
    if (ctx.isSettingsOpen(id)) {
      showFieldTab(ctx, id);
      return undos;
    }
    ctx.setSettingsOpen(id, true);
    return [
      ...undos,
      {
        key: settingsUndoKey(id),
        undo: () => {
          if (ctx.isSettingsOpen(id)) ctx.setSettingsOpen(id, false);
        },
      },
    ];
  },
};

export function satisfyPrerequisite(
  ctx: PrerequisiteContext
): PrerequisiteUndo[] {
  const requires = anchorPrerequisite(ctx.binding.anchor);
  return requires ? SATISFIERS[requires](ctx) : [];
}

export function prerequisiteWidgetId(
  binding: TourBinding,
  widgets: readonly Pick<WidgetData, 'id' | 'type'>[],
  scope: TourAnchorScope
): string | null {
  const { id, widgetType } = parseTourAnchorRef(binding.anchor);
  if (!isTourAnchorId(id)) return null;
  const def: TourAnchorDef = TOUR_ANCHORS[id];
  if (!def.perWidget && def.requires !== 'settings-open') return null;
  const bound =
    binding.slot === undefined ? undefined : scope.slots?.[binding.slot];
  if (bound) return widgets.some((w) => w.id === bound) ? bound : null;
  const ofType = widgetType
    ? widgets.filter((w) => w.type === widgetType)
    : widgets;
  return (
    ofType.find((w) => scope.widgetIds?.includes(w.id))?.id ??
    ofType[0]?.id ??
    null
  );
}
