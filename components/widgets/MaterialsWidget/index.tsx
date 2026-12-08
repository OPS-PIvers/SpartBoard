import React from 'react';
import {
  MaterialsConfig,
  WidgetComponentProps,
  MaterialsGlobalConfig,
} from '@/types';
import {
  useDashboardActions,
  useGlobalStyle,
  useIsWidgetSelected,
} from '@/context/dashboardCanvasStore';
import { Package } from 'lucide-react';
import { getMaterialMap } from './constants';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { useAuth } from '@/context/useAuth';
import { tourFieldAttr } from '@/config/tourAnchors';

import { WidgetLayout } from '../WidgetLayout';
import { SectionLabel } from '@/components/common/SectionLabel';

export const MaterialsWidget: React.FC<WidgetComponentProps> = ({ widget }) => {
  const { updateWidget } = useDashboardActions();
  const { featurePermissions, customMaterials } = useAuth();
  const globalStyle = useGlobalStyle();
  const config = widget.config as MaterialsConfig;
  const isFocused = useIsWidgetSelected(widget.id);
  const permission = featurePermissions.find(
    (item) => item.widgetType === 'materials'
  );

  const {
    selectedItems = [],
    activeItems = [],
    title = 'What you need',
    titleFont = 'global',
    titleColor = '#2d3f89', // brand-blue
    customMaterialSnapshots,
  } = config;

  // Snapshots are a fallback only — a live definition always wins over the copy
  // stored on the widget, so shared and imported boards still render.
  const materialMap = React.useMemo(
    () =>
      getMaterialMap(permission?.config as Partial<MaterialsGlobalConfig>, {
        teacherMaterials: customMaterials,
        snapshots: customMaterialSnapshots,
      }),
    [customMaterialSnapshots, customMaterials, permission?.config]
  );

  const activeSet = React.useMemo(() => new Set(activeItems), [activeItems]);

  const toggleActive = (id: string) => {
    const newActive = new Set(activeSet);
    if (newActive.has(id)) {
      newActive.delete(id);
    } else {
      newActive.add(id);
    }
    updateWidget(widget.id, {
      config: {
        ...config,
        activeItems: Array.from(newActive),
      },
    });
  };

  // gridItems: Items to display in the main grid (only active items)
  const gridItems = React.useMemo(
    () =>
      activeItems
        .map((id) => materialMap.get(id))
        .filter((item): item is NonNullable<typeof item> => Boolean(item)),
    [activeItems, materialMap]
  );

  // selectionItems: All available items from settings (shown at bottom when focused)
  const selectionItems = React.useMemo(
    () =>
      selectedItems
        .map((id) => materialMap.get(id))
        .filter((item): item is NonNullable<typeof item> => Boolean(item)),
    [materialMap, selectedItems]
  );

  const numItems = gridItems.length;

  const { cols, rows } = React.useMemo(() => {
    if (numItems === 0) return { cols: 1, rows: 1 };
    let bestCols = 1;
    let bestRows = numItems;
    let maxCellSize = 0;
    const w = widget.w;
    const h = widget.h;
    for (let c = 1; c <= numItems; c++) {
      const r = Math.ceil(numItems / c);
      const cellSize = Math.min(w / c, h / r);
      if (cellSize > maxCellSize) {
        maxCellSize = cellSize;
        bestCols = c;
        bestRows = r;
      }
    }
    return { cols: bestCols, rows: bestRows };
  }, [numItems, widget.w, widget.h]);

  const getTitleFontClass = () => {
    if (titleFont === 'global') return `font-${globalStyle.fontFamily}`;
    if (titleFont.startsWith('font-')) return titleFont;
    return `font-${titleFont}`;
  };

  if (!isFocused && activeItems.length === 0) {
    return (
      <WidgetLayout
        padding="p-0"
        content={
          <ScaledEmptyState
            icon={Package}
            title="No materials active"
            subtitle="Focus widget to select materials"
            className="opacity-40"
          />
        }
      />
    );
  }

  return (
    <WidgetLayout
      padding="p-0"
      content={
        <div
          className={`h-full w-full overflow-hidden select-none flex flex-col font-${globalStyle.fontFamily}`}
          style={{ padding: 'min(12px, 3cqmin)' }}
        >
          {/* Title */}
          <div
            className={`w-full text-center font-bold leading-tight truncate ${getTitleFontClass()}`}
            style={{
              marginBottom: 'min(8px, 2cqmin)',
              fontSize:
                'calc(min(24px, max(14px, 7cqmin)) * var(--widget-text-scale, 1))',
              color: titleColor,
              opacity: gridItems.length === 0 ? 0.3 : 1,
            }}
          >
            {title}
          </div>

          {/* Main Grid Area */}
          <div
            className="flex-1 min-h-0 relative"
            style={{ marginBottom: 'min(8px, 2cqmin)' }}
          >
            {gridItems.length > 0 ? (
              <div
                className="grid h-full w-full"
                style={{
                  gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                  gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
                  gap: 'min(12px, 2.5cqmin)',
                }}
              >
                {gridItems.map((item) => (
                  <div
                    key={item.id}
                    style={{
                      containerType: 'size',
                      gap: 'min(8px, 4cqmin)',
                      padding: 'min(12px, 5cqmin)',
                      backgroundColor: item.color,
                      color: item.textColor,
                    }}
                    className="flex flex-col items-center justify-center rounded-2xl border-2 border-transparent shadow-lg scale-[1.02] z-10 transition-all duration-300"
                  >
                    <item.iconComponent
                      className="scale-110"
                      style={{
                        width: 'min(80px, 45cqmin)',
                        height: 'min(80px, 45cqmin)',
                      }}
                      strokeWidth={2.5}
                    />
                    <SectionLabel
                      as="span"
                      size="inherit"
                      weight="black"
                      tracking="wide"
                      tone="inherit"
                      block={false}
                      className="text-center leading-tight truncate w-full"
                      style={{
                        // Width cap keeps a long label whole at large text sizes.
                        fontSize: `calc(min(18px, 14cqmin, ${(110 / Math.max(item.label.length, 1)).toFixed(2)}cqw) * var(--widget-text-scale, 1))`,
                      }}
                    >
                      {item.label}
                    </SectionLabel>
                  </div>
                ))}
              </div>
            ) : (
              <ScaledEmptyState
                icon={Package}
                title={isFocused ? 'Select items below' : 'Nothing needed yet'}
                iconClassName="text-slate-300 opacity-20"
              />
            )}
          </div>

          {/* Selection Bar (only when focused) */}
          {isFocused && selectionItems.length > 0 && (
            <div
              className="w-full shrink-0 bg-slate-100/80 rounded-2xl flex overflow-x-auto custom-scrollbar no-scrollbar"
              style={{
                minHeight: 'max(64px, min(80px, 20cqmin))',
                padding: 'min(6px, 1.5cqmin)',
                gap: 'min(8px, 2cqmin)',
              }}
            >
              {selectionItems.map((item, itemIndex) => {
                const isActive = activeSet.has(item.id);
                return (
                  <button
                    key={item.id}
                    onClick={() => toggleActive(item.id)}
                    aria-pressed={isActive}
                    {...tourFieldAttr(
                      'materials.tray-item',
                      widget.type,
                      `row-${itemIndex + 1}`
                    )}
                    data-tour-widget={widget.id}
                    className={`shrink-0 flex flex-col items-center justify-center rounded-xl border-2 transition-all relative ${
                      isActive
                        ? 'bg-white border-blue-500 shadow-xs'
                        : 'bg-white/40 border-transparent text-slate-400'
                    }`}
                    style={{
                      width: 'max(54px, min(70px, 18cqmin))',
                      height: 'max(54px, min(70px, 18cqmin))',
                      gap: '2px',
                    }}
                  >
                    <item.iconComponent
                      style={{
                        width: 'max(20px, min(28px, 8cqmin))',
                        height: 'max(20px, min(28px, 8cqmin))',
                      }}
                      className={isActive ? 'text-blue-600' : 'opacity-40'}
                    />
                    <span
                      className="text-xxxs font-bold uppercase truncate w-full text-center"
                      style={{
                        fontSize:
                          'calc(max(8px, min(10px, 3cqmin)) * var(--widget-text-scale, 1))',
                        paddingLeft: 'min(4px, 1cqmin)',
                        paddingRight: 'min(4px, 1cqmin)',
                      }}
                    >
                      {item.label}
                    </span>
                    {isActive && (
                      <div className="absolute top-0.5 right-0.5 w-2 h-2 bg-blue-500 rounded-full border border-white shadow-xs" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      }
    />
  );
};
