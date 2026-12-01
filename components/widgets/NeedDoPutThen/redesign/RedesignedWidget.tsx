import React from 'react';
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
  longestWord,
  nextVisibleSections,
  rowFontSize,
  widthAfterToggle,
} from './layout';
import { ColumnShell, StepList, TileList } from './SectionColumn';
import { TileGrid } from './TileGrid';
import { useMaterialsNeedItems } from './useMaterialsNeedItems';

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
      window.innerWidth - widget.x - 16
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

  const styleFor = (id: NeedDoPutThenSectionId) =>
    resolveSectionStyle(config, id);

  // TEMP: look options for Paul's pick; removed before merge.
  const devLook = (key: string, fallback: string) => {
    try {
      return import.meta.env.DEV
        ? (localStorage.getItem(key) ?? fallback)
        : fallback;
    } catch {
      return fallback;
    }
  };
  const look = devLook('ndptLook', 'tint');
  const addLook = devLook('ndptAdd', 'strip');
  const surfaceFor = (
    id: NeedDoPutThenSectionId
  ): { surface?: React.CSSProperties; header?: React.CSSProperties } => {
    const accent = styleFor(id).accent;
    if (look === 'tint')
      return {
        surface: {
          background: hexToRgba(accent, 0.08),
          borderRadius: '0.6em',
          padding: '0.5em 0.6em',
        },
      };
    if (look === 'band')
      return {
        header: {
          background: hexToRgba(accent, 0.13),
          borderRadius: '0.45em',
          padding: '0.2em 0.5em',
        },
      };
    return {
      surface: {
        background: hexToRgba(accent, 0.05),
        borderRadius: '0.6em',
        padding: '0 0.6em 0.5em',
      },
      header: {
        background: hexToRgba(accent, 0.14),
        borderRadius: '0.6em 0.6em 0 0',
        margin: '0 -0.6em',
        padding: '0.3em 0.6em',
      },
    };
  };
  const separated = look !== 'band';

  const renderBody = (id: NeedDoPutThenSectionId) => {
    const style = styleFor(id);
    const textColor = style.color ?? fontColor;
    if (id === 'do') {
      return (
        <StepList
          widgetId={widget.id}
          widgetType={widget.type}
          steps={doItems}
          editing={editing}
          textColor={textColor}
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
          readOnlyItems={id === 'need' && !!materials}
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
        textColor={textColor}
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
              )
            ),
            // Controls stay clear of the window's 16px inner drag strips.
            padding: 'max(0.6em, 17px) max(0.3em, 9px)',
          }}
        >
          <div
            className="flex min-h-0 flex-1"
            style={{ gap: separated ? '0.45em' : 0 }}
          >
            {visible.map((id, index) => {
              const { surface, header } = surfaceFor(id);
              return (
                <div
                  key={id}
                  className="flex min-w-0"
                  style={{ flex: `${id === 'do' ? 1.5 : 1} 1 0` }}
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
                    note={
                      id === 'need' && materials
                        ? 'From the Materials widget'
                        : undefined
                    }
                    rowCount={rowsFor(id)}
                    divider={!separated && index > 0}
                    last={
                      index === visible.length - 1 &&
                      !(editing && hidden.length > 0)
                    }
                    surface={surface}
                    headerSurface={header}
                  >
                    {renderBody(id)}
                  </ColumnShell>
                </div>
              );
            })}
            {editing && hidden.length > 0 && addLook === 'strip' && (
              <div
                className="flex shrink-0 flex-col items-center border-l border-dashed border-slate-300"
                style={{ gap: '0.8em', padding: '0.2em 0 0 0.45em' }}
              >
                {hidden.map((id) => {
                  const { title, accent } = styleFor(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      {...showAnchor(id, widget.id, widget.type)}
                      onClick={() => toggleSection(id, true)}
                      aria-label={`Show ${title}`}
                      className="flex flex-col items-center font-semibold transition-opacity hover:opacity-75"
                      style={{
                        gap: '0.2em',
                        color: accent,
                        fontSize: '0.75em',
                      }}
                    >
                      <span
                        className="flex items-center justify-center rounded-full"
                        style={{
                          width: '1.9em',
                          height: '1.9em',
                          border: `1.5px solid ${accent}`,
                          background: hexToRgba(accent, 0.08),
                        }}
                      >
                        <Plus style={{ width: '1.1em', height: '1.1em' }} />
                      </span>
                      {title}
                    </button>
                  );
                })}
              </div>
            )}
            {editing && hidden.length > 0 && addLook === 'ghost' && (
              <div
                className="flex min-w-0 flex-col rounded-[0.6em] border-[1.5px] border-dashed border-slate-300"
                style={{ flex: '0.75 1 0', padding: '0.45em 0.6em' }}
              >
                <span
                  className="font-semibold text-slate-500"
                  style={{ fontSize: '0.8em', paddingBottom: '0.3em' }}
                >
                  Add column
                </span>
                {hidden.map((id) => {
                  const { title, accent } = styleFor(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      {...showAnchor(id, widget.id, widget.type)}
                      onClick={() => toggleSection(id, true)}
                      className="flex items-center border-t border-slate-900/10 text-left font-bold transition-opacity hover:opacity-75"
                      style={{
                        gap: '0.35em',
                        padding: '0.4em 0',
                        color: accent,
                      }}
                    >
                      <Plus
                        className="shrink-0"
                        style={{ width: '1em', height: '1em' }}
                      />
                      <span className="min-w-0 wrap-break-word">{title}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      }
    />
  );
};
