import React, { useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import type {
  NeedDoPutThenConfig,
  NeedDoPutThenSectionId,
  NeedDoPutThenTile,
  WidgetData,
} from '@/types';
import {
  useDashboardActions,
  useGlobalStyle,
  useIsActiveBoardReadOnly,
  useIsWidgetSelected,
} from '@/context/dashboardCanvasStore';
import { WidgetLayout } from '@/components/widgets/WidgetLayout';
import { tourAttr } from '@/config/tourAnchors';
import { getFontClass, hexToRgba } from '@/utils/styles';
import { resolveTextPresetMultiplier } from '@/config/widgetAppearance';
import {
  DEFAULT_DO_ITEMS,
  DEFAULT_NEED_ITEMS,
  DEFAULT_PUT_ITEMS,
  DEFAULT_THEN_ITEMS,
  MAX_TILE_ITEMS,
} from '../constants';
import {
  SECTION_ORDER,
  resolveSectionStyle,
  resolveVisibleSections,
} from './sections';
import {
  type ColumnWeights,
  dragBorder,
  longestWord,
  nextVisibleSections,
  rowFontSize,
  weightFor,
  widthAfterToggle,
} from './layout';
import { ColumnShell, StepList, TileList } from './SectionColumn';
import { TileGrid } from './TileGrid';
import { FloatingControls } from './FloatingControls';
import { MaterialsTray } from './MaterialsTray';
import {
  useMaterialCatalogTiles,
  useMaterialsNeedItems,
} from './useMaterialsNeedItems';

const MAX_STEPS = 12;

const showAnchor = (
  id: NeedDoPutThenSectionId,
  widgetId: string,
  widgetType: string
) =>
  ({
    need: tourAttr('need-do-put-then.show-need', widgetId, widgetType),
    do: tourAttr('need-do-put-then.show-do', widgetId, widgetType),
    put: tourAttr('need-do-put-then.show-put', widgetId, widgetType),
    then: tourAttr('need-do-put-then.show-then', widgetId, widgetType),
  })[id];

type TileKey = 'needItems' | 'putItems' | 'thenItems';
const TILE_KEY: Record<Exclude<NeedDoPutThenSectionId, 'do'>, TileKey> = {
  need: 'needItems',
  put: 'putItems',
  then: 'thenItems',
};

export const NeedDoPutThenRedesign: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => {
  const { updateWidget } = useDashboardActions();
  const globalStyle = useGlobalStyle();
  const isSelected = useIsWidgetSelected(widget.id);
  const readOnly = useIsActiveBoardReadOnly();
  const config = widget.config as NeedDoPutThenConfig;
  const materials = useMaterialsNeedItems(widget);
  const catalog = useMaterialCatalogTiles();
  const rowRef = useRef<HTMLDivElement>(null);
  const [draftWeights, setDraftWeights] = useState<ColumnWeights | null>(null);
  const editing = isSelected && !readOnly;

  const {
    doItems = DEFAULT_DO_ITEMS,
    cardColor = '#ffffff',
    cardOpacity = 1,
    fontColor = '#1e293b',
  } = config;
  const tiles: Record<TileKey, NeedDoPutThenTile[]> = {
    needItems: config.needItems ?? DEFAULT_NEED_ITEMS,
    putItems: config.putItems ?? DEFAULT_PUT_ITEMS,
    thenItems: config.thenItems ?? DEFAULT_THEN_ITEMS,
  };
  // Need and Put tiles hidden in the old editor stay saved behind the shown ones; Next never hid any.
  const hiddenTiles = (key: TileKey) =>
    key === 'thenItems' ? [] : tiles[key].filter((t) => t.checked === false);
  const shownTiles = (id: Exclude<NeedDoPutThenSectionId, 'do'>) =>
    id === 'need' && materials
      ? materials.items
      : id === 'then'
        ? tiles.thenItems
        : tiles[TILE_KEY[id]].filter((t) => t.checked !== false);

  const visible = resolveVisibleSections(config);
  const hidden = SECTION_ORDER.filter((id) => !visible.includes(id));

  // Edit rows aren't counted, so text keeps its size when the widget is selected.
  const rowsFor = (id: NeedDoPutThenSectionId) =>
    id === 'do'
      ? doItems.filter((s) => s.trim() !== '').length
      : shownTiles(id).length;
  const maxRows = Math.max(...visible.map(rowsFor), 3);

  const fontClass = getFontClass(
    config.fontFamily ?? 'global',
    globalStyle.fontFamily
  );
  const multiplier = resolveTextPresetMultiplier(config.textSizePreset);

  const toggleSection = (id: NeedDoPutThenSectionId, show: boolean) => {
    const { w, unit } = widthAfterToggle(
      widget.w,
      visible,
      id,
      show,
      config.columnUnit,
      window.innerWidth - widget.x - 16,
      config.columnWeights
    );
    updateWidget(widget.id, {
      w,
      config: {
        visibleSections: nextVisibleSections(visible, id, show),
        columnUnit: unit,
      },
    });
  };

  // An empty title falls back to the column's name.
  const setTitle = (id: NeedDoPutThenSectionId, title: string) => {
    const next = { ...config.sections?.[id], title: title || undefined };
    if (next.title === undefined) delete next.title;
    updateWidget(widget.id, {
      config: { sections: { ...config.sections, [id]: next } },
    });
  };

  const setSectionStyle = (
    id: NeedDoPutThenSectionId,
    patch: { showTitle?: false; color?: string }
  ) => {
    const next = { ...config.sections?.[id], ...patch };
    if (next.showTitle === undefined) delete next.showTitle;
    if (next.color === undefined) delete next.color;
    updateWidget(widget.id, {
      config: { sections: { ...config.sections, [id]: next } },
    });
  };

  const styleFor = (id: NeedDoPutThenSectionId) =>
    resolveSectionStyle(config, id);

  // Colored title row per column; columns are split by hairlines, not cards.
  const headerSurface = (id: NeedDoPutThenSectionId): React.CSSProperties => ({
    background: hexToRgba(styleFor(id).accent, 0.13),
    borderRadius: '0.45em',
    padding: '0.2em 0.5em',
  });

  // Need offers the Materials widget's picker: the leader's materials when following, else the catalog.
  const needAll = tiles.needItems;
  const needTray = materials
    ? {
        items: materials.offered,
        active: new Set(materials.items.map((t) => t.id)),
        toggle: materials.toggle,
      }
    : {
        items: [
          ...needAll,
          ...catalog.filter(
            (m) =>
              !needAll.some(
                (t) =>
                  t.id === m.id ||
                  t.label.trim().toLowerCase() === m.label.toLowerCase()
              )
          ),
        ],
        active: new Set(
          needAll.filter((t) => t.checked !== false).map((t) => t.id)
        ),
        toggle: (id: string) => {
          const existing = needAll.find((t) => t.id === id);
          const next = existing
            ? needAll.map((t) => {
                if (t.id !== id) return t;
                if (t.checked === false) {
                  const { checked: _checked, ...rest } = t;
                  return rest;
                }
                return { ...t, checked: false };
              })
            : [...needAll, ...catalog.filter((m) => m.id === id)];
          updateWidget(widget.id, { config: { needItems: next } });
        },
      };

  const weights = draftWeights ?? config.columnWeights;
  const startBorderDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    left: NeedDoPutThenSectionId,
    right: NeedDoPutThenSectionId
  ) => {
    const row = rowRef.current;
    if (!row) return;
    e.stopPropagation();
    e.preventDefault();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const width = row.getBoundingClientRect().width;
    const base = config.columnWeights;
    let latest = base;
    const move = (ev: PointerEvent) => {
      latest = dragBorder(
        visible,
        left,
        right,
        (ev.clientX - startX) / width,
        base
      );
      setDraftWeights(latest);
    };
    const end = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', end);
      target.removeEventListener('pointercancel', end);
      setDraftWeights(null);
      if (latest !== base)
        updateWidget(widget.id, { config: { columnWeights: latest } });
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
  };

  const renderBody = (id: NeedDoPutThenSectionId) => {
    const style = styleFor(id);
    if (id === 'do') {
      return (
        <StepList
          widgetId={widget.id}
          widgetType={widget.type}
          steps={doItems}
          editing={editing}
          textColor={fontColor}
          numberColor={style.accent}
          maxSteps={MAX_STEPS}
          onChange={(next) =>
            updateWidget(widget.id, { config: { doItems: next } })
          }
        />
      );
    }
    const key = TILE_KEY[id];
    if (id !== 'then') {
      return (
        <TileGrid
          widgetId={widget.id}
          widgetType={widget.type}
          sectionId={id}
          items={shownTiles(id)}
          editing={editing}
          readOnlyItems={id === 'need'}
          maxItems={MAX_TILE_ITEMS - hiddenTiles(key).length}
          multiplier={multiplier}
          onChange={(next) =>
            updateWidget(widget.id, {
              config: { [key]: [...next, ...hiddenTiles(key)] },
            })
          }
        />
      );
    }
    return (
      <TileList
        widgetId={widget.id}
        widgetType={widget.type}
        sectionId={id}
        items={shownTiles(id)}
        editing={editing}
        readOnlyItems={false}
        textColor={fontColor}
        maxItems={MAX_TILE_ITEMS - hiddenTiles(key).length}
        onChange={(next) =>
          updateWidget(widget.id, {
            config: { [key]: [...next, ...hiddenTiles(key)] },
          })
        }
      />
    );
  };

  return (
    <WidgetLayout
      padding="p-0"
      content={
        <div
          data-testid="ndpt-redesign"
          className={`flex h-full w-full flex-col overflow-hidden rounded-(--window-radius,0px) ${fontClass}`}
          style={{
            background: hexToRgba(cardColor, cardOpacity),
            color: fontColor,
            fontSize: rowFontSize(
              visible,
              maxRows,
              multiplier,
              Object.fromEntries(
                visible
                  .filter((id) => id === 'do' || id === 'then')
                  .map((id) => [
                    id,
                    longestWord(
                      id === 'do'
                        ? doItems
                        : tiles.thenItems.map((t) => t.label)
                    ),
                  ])
              ),
              weights
            ),
            // Controls stay clear of the window's 16px inner drag strips.
            padding: 'max(0.6em, 17px) max(0.3em, 9px)',
          }}
        >
          <div ref={rowRef} className="flex min-h-0 flex-1">
            {visible.map((id, index) => (
              <React.Fragment key={id}>
                {index > 0 && (
                  <div
                    // no-tour-anchor: column borders are dragged, not clicked
                    role="separator"
                    aria-orientation="vertical"
                    aria-label={`Resize ${styleFor(visible[index - 1]).title} and ${styleFor(id).title}`}
                    onPointerDown={
                      editing
                        ? (e) => startBorderDrag(e, visible[index - 1], id)
                        : undefined
                    }
                    className={`group/border relative flex shrink-0 justify-center ${editing ? 'cursor-col-resize' : ''}`}
                    style={{ width: '0.9em', touchAction: 'none' }}
                  >
                    <span
                      className={`h-full w-px transition-colors ${editing ? 'bg-slate-900/15 group-hover/border:w-0.5 group-hover/border:bg-slate-400' : 'bg-slate-900/10'}`}
                    />
                  </div>
                )}
                <div
                  className="flex min-w-0"
                  style={{ flex: `${weightFor(id, weights)} 1 0` }}
                >
                  <ColumnShell
                    widgetId={widget.id}
                    widgetType={widget.type}
                    sectionId={id}
                    style={styleFor(id)}
                    editing={editing}
                    canClose={visible.length > 1}
                    onClose={() => toggleSection(id, false)}
                    onTitleChange={(title) => setTitle(id, title)}
                    onShowTitle={(show) =>
                      setSectionStyle(id, {
                        showTitle: show ? undefined : false,
                      })
                    }
                    onColor={(color) => setSectionStyle(id, { color })}
                    note={
                      id === 'need' && materials
                        ? 'From the Materials widget'
                        : undefined
                    }
                    rowCount={rowsFor(id)}
                    divider={false}
                    last={index === visible.length - 1}
                    surface={{ padding: 0 }}
                    headerSurface={headerSurface(id)}
                  >
                    {renderBody(id)}
                  </ColumnShell>
                </div>
              </React.Fragment>
            ))}
          </div>
          {editing && hidden.length > 0 && (
            <FloatingControls widgetId={widget.id} side="right">
              <div className="flex flex-col items-start gap-1.5">
                {hidden.map((id) => (
                  <button
                    key={id}
                    type="button"
                    {...showAnchor(id, widget.id, widget.type)}
                    onClick={() => toggleSection(id, true)}
                    aria-label={`Show ${styleFor(id).title}`}
                    className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl border-[1.5px] border-dashed border-slate-300 bg-white/95 px-3 text-sm font-semibold text-slate-600 shadow-md backdrop-blur transition-colors hover:border-slate-400 hover:text-slate-900 [-webkit-tap-highlight-color:transparent]"
                  >
                    <Plus className="h-4 w-4" />
                    {styleFor(id).title}
                  </button>
                ))}
              </div>
            </FloatingControls>
          )}
          {editing && visible.includes('need') && (
            <FloatingControls widgetId={widget.id} side="below">
              <MaterialsTray
                widgetId={widget.id}
                widgetType={widget.type}
                items={needTray.items}
                activeIds={needTray.active}
                onToggle={needTray.toggle}
              />
            </FloatingControls>
          )}
        </div>
      }
    />
  );
};
