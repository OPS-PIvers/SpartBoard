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
import { tourAttr, type TourAnchorId } from '@/config/tourAnchors';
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
import { useMaterialsNeedItems } from './useMaterialsNeedItems';

const MAX_STEPS = 12;

type Look = 'accent' | 'neutral' | 'band';

const SHOW_ANCHORS: Record<NeedDoPutThenSectionId, TourAnchorId> = {
  need: 'need-do-put-then.show-need',
  do: 'need-do-put-then.show-do',
  put: 'need-do-put-then.show-put',
  then: 'need-do-put-then.show-then',
};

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
  const shownTiles = (id: Exclude<NeedDoPutThenSectionId, 'do'>) =>
    id === 'need' && materials
      ? materials.items
      : tiles[TILE_KEY[id]].filter((t) => t.checked !== false);

  const visible = resolveVisibleSections(config);
  const hidden = SECTION_ORDER.filter((id) => !visible.includes(id));

  const rowsFor = (id: NeedDoPutThenSectionId) =>
    id === 'do'
      ? editing
        ? doItems.length + 1
        : doItems.filter((s) => s.trim() !== '').length
      : shownTiles(id).length + (editing ? 1 : 0);
  const maxRows = Math.max(...visible.map(rowsFor), 3);

  const fontClass = getFontClass(
    config.fontFamily ?? 'global',
    globalStyle.fontFamily
  );
  const multiplier = resolveTextPresetMultiplier(config.textSizePreset);

  const toggleSection = (id: NeedDoPutThenSectionId, show: boolean) =>
    updateWidget(widget.id, {
      w: widthAfterToggle(widget.w, visible, id, show),
      config: { visibleSections: nextVisibleSections(visible, id, show) },
    });

  const setTitle = (id: NeedDoPutThenSectionId, title: string) =>
    updateWidget(widget.id, {
      config: {
        sections: {
          ...config.sections,
          [id]: { ...config.sections?.[id], title },
        },
      },
    });

  // TEMP: screenshot options only.
  const LOOK: Look =
    (globalThis as unknown as { __ndptLook?: Look }).__ndptLook ?? 'accent';
  const styleFor = (id: NeedDoPutThenSectionId) => {
    const base = resolveSectionStyle(config, id);
    if (LOOK === 'accent' || base.color) return base;
    return { ...base, accent: LOOK === 'band' ? base.accent : fontColor };
  };
  const iconColorFor = (id: NeedDoPutThenSectionId) => {
    const base = resolveSectionStyle(config, id);
    return LOOK === 'accent' || base.color ? base.accent : '#64748b';
  };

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
          numberColor={LOOK === 'accent' ? style.accent : iconColorFor(id)}
          maxSteps={MAX_STEPS}
          onChange={(next) =>
            updateWidget(widget.id, { config: { doItems: next } })
          }
        />
      );
    }
    const key = TILE_KEY[id];
    return (
      <TileList
        widgetId={widget.id}
        widgetType={widget.type}
        sectionId={id}
        items={shownTiles(id)}
        editing={editing}
        readOnlyItems={id === 'need' && !!materials}
        textColor={textColor}
        iconColor={iconColorFor(id)}
        maxItems={MAX_TILE_ITEMS}
        onChange={(next) => {
          // Hidden tiles from the old editor stay saved behind the shown ones.
          const kept = tiles[key].filter((t) => t.checked === false);
          updateWidget(widget.id, { config: { [key]: [...next, ...kept] } });
        }}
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
                visible.map((id) => [
                  id,
                  longestWord(
                    id === 'do' ? doItems : shownTiles(id).map((t) => t.label)
                  ),
                ])
              )
            ),
            // Controls stay clear of the window's 16px inner drag strips.
            padding: 'max(0.6em, 17px) max(0.3em, 9px)',
          }}
        >
          <div className="flex min-h-0 flex-1">
            {visible.map((id, index) => (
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
                  band={LOOK === 'band'}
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
                  divider={index > 0}
                  last={index === visible.length - 1}
                >
                  {renderBody(id)}
                </ColumnShell>
              </div>
            ))}
          </div>
          {editing && hidden.length > 0 && (
            <div
              className="flex shrink-0 flex-wrap items-center justify-center"
              style={{
                gap: '0.9em',
                padding: '0.35em 0.7em 0',
                fontSize: '0.8em',
              }}
            >
              {hidden.map((id) => (
                <button
                  key={id}
                  type="button"
                  {...tourAttr(SHOW_ANCHORS[id], widget.id, widget.type)}
                  onClick={() => toggleSection(id, true)}
                  className="flex items-center text-slate-500 transition-colors hover:text-slate-800"
                  style={{ gap: '0.3em' }}
                >
                  <Plus style={{ width: '1em', height: '1em' }} />
                  {resolveSectionStyle(config, id).title || id}
                </button>
              ))}
            </div>
          )}
        </div>
      }
    />
  );
};
