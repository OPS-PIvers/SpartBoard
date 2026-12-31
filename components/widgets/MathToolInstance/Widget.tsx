import React, { Suspense, useRef } from 'react';
import { WidgetData, MathToolConfig } from '@/types';
import { useDashboardActions } from '@/context/dashboardCanvasStore';
import { CSS_PPI } from '@/components/widgets/math-tools/mathToolUtils';
import { StickerPieceSVG } from '@/components/widgets/math-tools/StickerPieces';
import { WidgetLayout } from '../WidgetLayout';
import { ROTATABLE_TOOLS } from './constants';
import { RotationHandle } from './RotationHandle';
import { lazyNamed } from '@/utils/lazyNamed';

const RulerTool = lazyNamed(
  () => import('@/components/widgets/math-tools/RulerTool'),
  'RulerTool'
);
const ProtractorTool = lazyNamed(
  () => import('@/components/widgets/math-tools/ProtractorTool'),
  'ProtractorTool'
);
const NumberLineTool = lazyNamed(
  () => import('@/components/widgets/math-tools/NumberLineTool'),
  'NumberLineTool'
);
const Base10BlocksTool = lazyNamed(
  () => import('@/components/widgets/math-tools/Base10BlocksTool'),
  'Base10BlocksTool'
);
const FractionTilesTool = lazyNamed(
  () => import('@/components/widgets/math-tools/FractionTilesTool'),
  'FractionTilesTool'
);
const GeoboardTool = lazyNamed(
  () => import('@/components/widgets/math-tools/GeoboardTool'),
  'GeoboardTool'
);
const PatternBlocksTool = lazyNamed(
  () => import('@/components/widgets/math-tools/PatternBlocksTool'),
  'PatternBlocksTool'
);
const AlgebraTilesTool = lazyNamed(
  () => import('@/components/widgets/math-tools/AlgebraTilesTool'),
  'AlgebraTilesTool'
);
const CoordinatePlaneTool = lazyNamed(
  () => import('@/components/widgets/math-tools/CoordinatePlaneTool'),
  'CoordinatePlaneTool'
);
const CalculatorTool = lazyNamed(
  () => import('@/components/widgets/math-tools/CalculatorTool'),
  'CalculatorTool'
);

function ToolContent({
  config,
  onUpdate,
  contain = true,
}: {
  config: MathToolConfig;
  onUpdate: (updates: Partial<MathToolConfig>) => void;
  contain?: boolean;
}) {
  const ppi = config.pixelsPerInch ?? CSS_PPI;
  const toolType = config.toolType;

  switch (toolType) {
    case 'ruler-in':
      return (
        <RulerTool
          units={config.rulerUnits ?? 'in'}
          pixelsPerInch={ppi}
          rotation={config.rotation ?? 0}
          contain={contain}
        />
      );

    case 'ruler-cm':
      return (
        <RulerTool
          units={config.rulerUnits ?? 'cm'}
          pixelsPerInch={ppi}
          rotation={config.rotation ?? 0}
          contain={contain}
        />
      );

    case 'protractor':
      return <ProtractorTool pixelsPerInch={ppi} />;

    case 'number-line':
      return (
        <NumberLineTool
          mode={config.numberLineMode ?? 'integers'}
          min={config.numberLineMin ?? -10}
          max={config.numberLineMax ?? 10}
          onModeChange={(mode) => onUpdate({ numberLineMode: mode })}
          onRangeChange={(min, max) =>
            onUpdate({
              numberLineMin: Math.max(-1000, Math.min(1000, min)),
              numberLineMax: Math.max(-1000, Math.min(1000, max)),
            })
          }
        />
      );

    case 'base-10':
      return <Base10BlocksTool />;

    case 'fraction-tiles':
      return <FractionTilesTool />;

    case 'geoboard':
      return <GeoboardTool />;

    case 'pattern-blocks':
      return <PatternBlocksTool />;

    case 'algebra-tiles':
      return <AlgebraTilesTool />;

    case 'coordinate-plane':
      return <CoordinatePlaneTool />;

    case 'calculator':
      return <CalculatorTool />;

    default:
      return (
        <div
          className="text-slate-500 p-4"
          style={{
            fontSize: 'calc(min(14px, 3.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          Unknown tool: {toolType}
        </div>
      );
  }
}

export const MathToolInstanceWidget: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => {
  const { updateWidget } = useDashboardActions();
  const config = widget.config as MathToolConfig;
  const containerRef = useRef<HTMLDivElement>(null);

  const handleUpdate = (updates: Partial<MathToolConfig>) => {
    updateWidget(widget.id, { config: { ...config, ...updates } });
  };

  const isRotatable = ROTATABLE_TOOLS.includes(config.toolType);
  const isRuler =
    config.toolType === 'ruler-in' || config.toolType === 'ruler-cm';
  const rotation = config.rotation ?? 0;

  if (config.stickerMode && config.stickerPiece) {
    return (
      <div
        ref={containerRef}
        className="h-full w-full flex items-center justify-center p-1 group relative overflow-visible"
      >
        <div
          className="transition-transform duration-200 will-change-transform"
          style={{ transform: `rotate(${rotation}deg)` }}
        >
          <StickerPieceSVG
            toolType={config.toolType}
            pieceId={config.stickerPiece}
          />
        </div>
        {isRotatable && (
          <RotationHandle
            rotation={rotation}
            onRotate={(r) => handleUpdate({ rotation: r })}
            containerRef={containerRef}
          />
        )}
      </div>
    );
  }

  if (config.stickerMode) {
    return (
      <div
        ref={containerRef}
        className="h-full w-full overflow-visible group relative"
      >
        <Suspense
          fallback={
            <div
              className="h-full flex items-center justify-center text-slate-500"
              style={{
                fontSize:
                  'calc(min(14px, 3.5cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              Loading…
            </div>
          }
        >
          <div
            className="h-full w-full flex items-center justify-center transition-transform duration-200 will-change-transform"
            style={{ transform: `rotate(${rotation}deg)` }}
          >
            <ToolContent
              config={config}
              onUpdate={handleUpdate}
              contain={false}
            />
          </div>
          {isRotatable && (
            <RotationHandle
              rotation={rotation}
              onRotate={(r) => handleUpdate({ rotation: r })}
              containerRef={containerRef}
            />
          )}
        </Suspense>
      </div>
    );
  }

  return (
    <WidgetLayout
      contentClassName="flex flex-col flex-1 min-h-0 overflow-visible relative group"
      content={
        <Suspense
          fallback={
            <div
              className="flex-1 flex items-center justify-center text-slate-500"
              style={{
                fontSize:
                  'calc(min(14px, 3.5cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              Loading…
            </div>
          }
        >
          <div
            ref={containerRef}
            className={`flex-1 ${isRuler ? 'min-h-0 min-w-0' : ''} flex items-center justify-center transition-transform duration-200 will-change-transform relative group`}
            style={{ transform: `rotate(${rotation}deg)` }}
          >
            <ToolContent config={config} onUpdate={handleUpdate} />
          </div>
          {isRotatable && (
            <RotationHandle
              rotation={rotation}
              onRotate={(r) => handleUpdate({ rotation: r })}
              containerRef={containerRef}
            />
          )}
        </Suspense>
      }
    />
  );
};
