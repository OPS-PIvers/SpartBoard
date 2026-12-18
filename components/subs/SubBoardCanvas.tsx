import React from 'react';
import { useDashboard } from '@/context/useDashboard';
import { useWindowSize } from '@/hooks/useWindowSize';
import { WidgetRenderer } from '@/components/widgets/WidgetRenderer';
import { StickerItemWidget } from '@/components/widgets/stickers/StickerItemWidget';
import {
  isExternalBackground,
  isCustomBackground,
  getCustomBackgroundStyle,
} from '@/utils/backgrounds';
import {
  DEFAULT_GLOBAL_STYLE,
  type LiveStudent,
  type LiveSession,
  type WidgetConfig,
  type WidgetType,
  type WidgetData,
} from '@/types';

const TOOLBAR_RESERVED_HEIGHT_PX = 80;

const MIN_FIT_SCALE = 0.4;

const EMPTY_STUDENTS: LiveStudent[] = [];

export const ReadOnlySticker: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => (
  <div data-testid="readonly-sticker-wrapper" style={{ pointerEvents: 'none' }}>
    <StickerItemWidget widget={widget} />
  </div>
);

const NO_LIVE_SESSION = {
  isLive: false,
  students: EMPTY_STUDENTS,
  sessionCode: undefined as string | undefined,
  isGlobalFrozen: false,
  updateSessionConfig: (_config: WidgetConfig): Promise<void> =>
    Promise.resolve(),
  updateSessionBackground: (_bg: string): Promise<void> => Promise.resolve(),
  startSession: (
    _widgetId: string,
    _widgetType: WidgetType,
    _config?: WidgetConfig,
    _background?: string
  ): Promise<LiveSession> =>
    Promise.reject(
      new Error('Live sessions are disabled in the substitute view')
    ),
  endSession: (): Promise<void> => Promise.resolve(),
  removeStudent: (_studentId: string): Promise<void> => Promise.resolve(),
  toggleFreezeStudent: (
    _studentId: string,
    _currentStatus: 'active' | 'frozen' | 'disconnected'
  ): Promise<void> => Promise.resolve(),
  toggleGlobalFreeze: (_freeze: boolean): Promise<void> => Promise.resolve(),
};

interface SubBoardCanvasProps {
  resetKey: number;
}

export const SubBoardCanvas: React.FC<SubBoardCanvasProps> = ({ resetKey }) => {
  const dashboard = useDashboard();
  const { width: viewportW, height: viewportH } = useWindowSize();
  const active = dashboard.activeDashboard;
  if (!active) return null;

  const background = active.background ?? '';
  const isCustom = isCustomBackground(background);
  const isExternal = isExternalBackground(background);
  const customBgStyle = isCustom
    ? getCustomBackgroundStyle(background)
    : undefined;

  const globalStyle = active.globalStyle ?? DEFAULT_GLOBAL_STYLE;

  const widgetBoundsW = active.widgets.reduce(
    (acc, w) => Math.max(acc, (w.x ?? 0) + (w.w ?? 0)),
    0
  );
  const widgetBoundsH = active.widgets.reduce(
    (acc, w) => Math.max(acc, (w.y ?? 0) + (w.h ?? 0)),
    0
  );
  const canvasW = Math.max(active.viewportWidth ?? 0, widgetBoundsW, 1200);
  const canvasH = Math.max(active.viewportHeight ?? 0, widgetBoundsH, 800);

  const availableW = viewportW > 0 ? viewportW : canvasW;
  const availableH =
    viewportH > 0
      ? Math.max(0, viewportH - TOOLBAR_RESERVED_HEIGHT_PX)
      : canvasH;
  const rawFitScale = Math.min(availableW / canvasW, availableH / canvasH);
  const fitScale = Math.max(
    MIN_FIT_SCALE,
    Math.min(1, Number.isFinite(rawFitScale) ? rawFitScale : 1)
  );

  const safeBackgroundUrl = isExternal
    ? background.replace(/["'\\\n\r]/g, '')
    : '';

  const outerStyle: React.CSSProperties | undefined = isCustom
    ? customBgStyle
    : isExternal
      ? {
          backgroundImage: `url("${safeBackgroundUrl}")`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          backgroundRepeat: 'no-repeat',
        }
      : undefined;

  const scaledW = canvasW * fitScale;
  const scaledH = canvasH * fitScale;

  return (
    <div className="absolute inset-0 overflow-auto" style={outerStyle}>
      <div
        className={
          !isCustom && !isExternal && background ? background : undefined
        }
        style={{
          position: 'relative',
          width: scaledW,
          height: scaledH,
          minWidth: '100%',
          minHeight: '100%',
        }}
      >
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: canvasW,
            height: canvasH,
            transform: fitScale === 1 ? undefined : `scale(${fitScale})`,
            transformOrigin: 'top left',
          }}
        >
          {active.widgets.map((widget) =>
            widget.type === 'sticker' ? (
              <ReadOnlySticker
                key={`${widget.id}-${resetKey}`}
                widget={widget}
              />
            ) : (
              <WidgetRenderer
                key={`${widget.id}-${resetKey}`}
                widget={widget}
                isLive={NO_LIVE_SESSION.isLive}
                students={NO_LIVE_SESSION.students}
                sessionCode={NO_LIVE_SESSION.sessionCode}
                isGlobalFrozen={NO_LIVE_SESSION.isGlobalFrozen}
                updateSessionConfig={NO_LIVE_SESSION.updateSessionConfig}
                updateSessionBackground={
                  NO_LIVE_SESSION.updateSessionBackground
                }
                startSession={NO_LIVE_SESSION.startSession}
                endSession={NO_LIVE_SESSION.endSession}
                removeStudent={NO_LIVE_SESSION.removeStudent}
                toggleFreezeStudent={NO_LIVE_SESSION.toggleFreezeStudent}
                toggleGlobalFreeze={NO_LIVE_SESSION.toggleGlobalFreeze}
                updateWidget={dashboard.updateWidget}
                removeWidget={dashboard.removeWidget}
                duplicateWidget={dashboard.duplicateWidget}
                bringToFront={dashboard.bringToFront}
                addToast={dashboard.addToast}
                globalStyle={globalStyle}
                dashboardBackground={background}
                dashboardSettings={active.settings}
                updateDashboardSettings={dashboard.updateDashboardSettings}
              />
            )
          )}
        </div>
      </div>
    </div>
  );
};
