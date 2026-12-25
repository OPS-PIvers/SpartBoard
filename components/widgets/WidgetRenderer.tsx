import React, { memo, useMemo, useCallback } from 'react';
import { Z_INDEX } from '@/config/zIndex';
import {
  WidgetData,
  WidgetConfig,
  LiveStudent,
  LiveSession,
  GlobalStyle,
  WidgetType,
  DashboardSettings,
} from '@/types';
import { DraggableWindow } from '@/components/common/DraggableWindow';
import { LiveControl } from './LiveControl';
import { StickerItemWidget } from './stickers/StickerItemWidget';
import { getTitle } from '@/utils/widgetHelpers';
import { getJoinUrl } from '@/utils/urlHelpers';
import { ScalableWidget } from '@/components/common/ScalableWidget';
import { WidgetLayoutWrapper } from '@/components/widgets/WidgetLayout';
import { useWindowSize } from '@/hooks/useWindowSize';
import { useAuth } from '@/context/useAuth';
import {
  useDashboardCanvasSelector,
  useTourLayoutOverride,
  useTourWidgetPatch,
  type TourLayoutOverride,
  type TourWidgetPatch,
} from '@/context/dashboardCanvasStore';
import { computeWidgetPixelRect } from '@/utils/proportionalLayout';
import { UI_CONSTANTS } from '@/config/layout';
import {
  WIDGET_SCALING_CONFIG,
  DEFAULT_SCALING_CONFIG,
} from './WidgetRegistry';
import {
  POSITION_AWARE_WIDGETS,
  WIDGET_STRETCH_BEHAVIOR,
} from '@/config/widgetDefaults';
import { isTourSandboxActive } from '@/utils/tourSandbox';
import { prefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import {
  WidgetAccentContext,
  widgetDialogAccent,
} from '@/components/common/widgetAccentContext';

const LIVE_SESSION_UPDATE_DEBOUNCE_MS = 800;

interface WidgetRendererProps {
  widget: WidgetData;
  isStudentView?: boolean;
  studentPin?: string | null;
  sessionCode?: string;
  isGlobalFrozen?: boolean;
  isLive: boolean;
  students: LiveStudent[];
  updateSessionConfig: (config: WidgetConfig) => Promise<void>;
  updateSessionBackground: (background: string) => Promise<void>;
  startSession: (
    widgetId: string,
    widgetType: WidgetType,
    config?: WidgetConfig,
    background?: string
  ) => Promise<LiveSession>;
  endSession: () => Promise<void>;
  removeStudent: (studentId: string) => Promise<void>;
  toggleFreezeStudent: (
    studentId: string,
    currentStatus: 'active' | 'frozen' | 'disconnected'
  ) => Promise<void>;
  toggleGlobalFreeze: (freeze: boolean) => Promise<void>;
  updateWidget: (id: string, updates: Partial<WidgetData>) => void;
  removeWidget: (id: string) => void;
  duplicateWidget: (id: string) => void;
  bringToFront: (id: string) => void;
  addToast: (message: string, type?: 'info' | 'success' | 'error') => void;
  globalStyle: GlobalStyle;
  dashboardBackground?: string;
  dashboardSettings?: DashboardSettings;
  updateDashboardSettings?: (updates: Partial<DashboardSettings>) => void;
  isActive?: boolean;
}

const TOUR_GLIDE =
  'left 450ms ease-in-out, top 450ms ease-in-out, width 450ms ease-in-out, height 450ms ease-in-out';

const withTourLayout = (
  widget: WidgetData,
  layout: TourLayoutOverride
): WidgetData => {
  const rect = computeWidgetPixelRect(
    { ...layout, aspectRatio: layout.aspectRatio ?? widget.aspectRatio },
    window.innerWidth,
    window.innerHeight,
    WIDGET_STRETCH_BEHAVIOR[widget.type] ?? 'preserve-aspect'
  );
  return { ...widget, ...layout, ...rect };
};

const withTourPatch = (
  widget: WidgetData,
  patch: TourWidgetPatch
): WidgetData => ({
  ...widget,
  ...(patch.z === undefined ? {} : { z: patch.z }),
  ...(patch.restored ? { minimized: false } : {}),
  ...(patch.hidden ? { minimized: true } : {}),
});

const WidgetRendererComponent: React.FC<WidgetRendererProps> = ({
  widget: savedWidget,
  isStudentView = false,
  studentPin,
  sessionCode,
  isGlobalFrozen = false,
  isLive,
  students,
  updateSessionConfig,
  updateSessionBackground,
  startSession,
  endSession,
  removeStudent,
  toggleFreezeStudent,
  toggleGlobalFreeze,
  globalStyle,
  dashboardBackground,
  dashboardSettings,
  isActive = true,
}) => {
  const tourLayout = useTourLayoutOverride(savedWidget.id);
  const tourPatch = useTourWidgetPatch(savedWidget.id);
  const widget = useMemo(() => {
    const placed = tourLayout
      ? withTourLayout(savedWidget, tourLayout)
      : savedWidget;
    return tourPatch ? withTourPatch(placed, tourPatch) : placed;
  }, [savedWidget, tourLayout, tourPatch]);
  const isSpotlighted = dashboardSettings?.spotlightWidgetId === widget.id;
  const windowSize = useWindowSize(!!widget.maximized);
  const {
    canAccessFeature,
    featurePermissions,
    disableCloseConfirmation: accountDisableCloseConfirmation,
    alignmentGuidesEnabled,
  } = useAuth();
  const isActiveBoardReadOnly = useDashboardCanvasSelector(
    (s) => s.isActiveBoardReadOnly
  );

  const handleToggleLive = useCallback(async () => {
    if (isTourSandboxActive()) return;
    try {
      if (isLive) {
        await endSession();
      } else {
        await startSession(
          widget.id,
          widget.type,
          widget.config,
          dashboardBackground ?? undefined
        );
      }
    } catch (error) {
      console.error('Failed to toggle live session:', error);
    }
  }, [
    isLive,
    endSession,
    startSession,
    widget.id,
    widget.type,
    widget.config,
    dashboardBackground,
  ]);

  const configJson = useMemo(
    () => (isLive ? JSON.stringify(widget.config) : null),
    [widget.config, isLive]
  );
  React.useEffect(() => {
    if (!isLive || !configJson) {
      return undefined;
    }

    const timer = setTimeout(() => {
      void (async () => {
        try {
          await updateSessionConfig(JSON.parse(configJson) as WidgetConfig);
        } catch (error) {
          console.error('Failed to update live session config', error);
        }
      })();
    }, LIVE_SESSION_UPDATE_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
    };
  }, [configJson, isLive, updateSessionConfig]);

  React.useEffect(() => {
    if (!isLive || !dashboardBackground) {
      return;
    }
    void updateSessionBackground(dashboardBackground);
  }, [dashboardBackground, isLive, updateSessionBackground]);

  const tourGlide = !!tourLayout && !prefersReducedMotion();
  const customStyle: React.CSSProperties = useMemo(
    () => ({
      ...(tourGlide ? { transition: TOUR_GLIDE } : {}),
      ...(isSpotlighted
        ? {
            position: 'fixed',
            zIndex: Z_INDEX.backdrop + 1,
            outline: '3px solid #facc15', // yellow-400 ring
            outlineOffset: '2px',
            boxShadow: '0 0 32px 8px rgba(250,204,21,0.25)',
          }
        : {}),
    }),
    [isSpotlighted, tourGlide]
  );

  const scaling = WIDGET_SCALING_CONFIG[widget.type];
  const effectiveWidth = widget.maximized ? windowSize.width : widget.w;
  const effectiveHeight = widget.maximized ? windowSize.height : widget.h;

  const permission = useMemo(
    () => featurePermissions.find((p) => p.widgetType === widget.type),
    [featurePermissions, widget.type]
  );

  const HEADER_HEIGHT = UI_CONSTANTS.WIDGET_HEADER_HEIGHT;
  const PADDING = UI_CONSTANTS.WIDGET_PADDING;

  const positionKey = POSITION_AWARE_WIDGETS.has(widget.type)
    ? `${widget.x},${widget.y}`
    : '';

  const getWidgetContentInternal = useCallback(
    (w: number, h: number, scale?: number) => {
      return (
        <InnerWidgetRenderer
          widget={widget}
          w={w}
          h={h}
          scale={scale}
          isStudentView={isStudentView}
          studentPin={studentPin}
          isSpotlighted={isSpotlighted}
          isActive={isActive}
        />
      );
    },
    // We intentionally decompose the widget dependency here.
    // If we depend on the full `widget` object, this callback will be recreated on every
    // drag frame (since x/y change), forcing ScalableWidget to re-render constantly.
    // InnerWidgetRenderer is already memoized to ignore x/y for most widgets.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      widget.id,
      widget.type,
      widget.config,
      widget.flipped,
      widget.minimized,
      widget.maximized,
      widget.customTitle,
      widget.isLive,
      widget.transparency,
      widget.annotation,
      widget.baseTextSize,
      widget.backgroundColor,
      positionKey,
      isStudentView,
      isSpotlighted,
      isActive,
    ]
  );

  const renderScalableContent = useCallback(
    ({
      internalW,
      internalH,
      scale,
    }: {
      internalW: number;
      internalH: number;
      scale: number;
    }) => getWidgetContentInternal(internalW, internalH, scale),
    [getWidgetContentInternal]
  );

  if (widget.type === 'sticker') {
    return <StickerItemWidget widget={widget} />;
  }

  const scalingConfig = scaling ?? DEFAULT_SCALING_CONFIG;

  const finalContent = scalingConfig.skipScaling ? (
    <div
      className="h-full w-full relative"
      style={{
        padding: scalingConfig.padding ?? PADDING,
        containerType: 'size',
      }}
    >
      {getWidgetContentInternal(effectiveWidth, effectiveHeight)}
    </div>
  ) : (
    <ScalableWidget
      width={effectiveWidth}
      height={effectiveHeight}
      baseWidth={scalingConfig.baseWidth ?? 400}
      baseHeight={scalingConfig.baseHeight ?? 400}
      canSpread={scalingConfig.canSpread ?? true}
      headerHeight={HEADER_HEIGHT}
      padding={scalingConfig.padding ?? PADDING}
    >
      {renderScalableContent}
    </ScalableWidget>
  );

  if (isStudentView) {
    const isDrawing = widget.type === 'drawing';
    return (
      <div
        className={`h-full w-full rounded-xl overflow-hidden relative ${
          isDrawing ? 'bg-transparent' : 'bg-white shadow-xs'
        }`}
      >
        {finalContent}
      </div>
    );
  }

  return (
    <DraggableWindow
      widget={widget}
      title={getTitle(widget, permission)}
      style={customStyle}
      isSpotlighted={isSpotlighted}
      skipCloseConfirmation={
        widget.type === 'classes' || accountDisableCloseConfirmation
      }
      globalStyle={globalStyle}
      alignmentGuides={alignmentGuidesEnabled}
      headerActions={
        !isActiveBoardReadOnly &&
        (isLive || canAccessFeature('live-session')) && (
          <LiveControl
            isLive={isLive}
            studentCount={students.length}
            students={students}
            code={sessionCode}
            isGlobalFrozen={isGlobalFrozen}
            joinUrl={getJoinUrl()}
            onToggleLive={handleToggleLive}
            onFreezeStudent={(id, status) => {
              void toggleFreezeStudent(id, status).catch((err) =>
                console.error('Failed to freeze student:', err)
              );
            }}
            onRemoveStudent={(id) => {
              void removeStudent(id).catch((err) =>
                console.error('Failed to remove student:', err)
              );
            }}
            onFreezeAll={() => {
              void toggleGlobalFreeze(!isGlobalFrozen).catch((err) =>
                console.error('Failed to toggle global freeze:', err)
              );
            }}
          />
        )
      }
    >
      <WidgetAccentContext value={widgetDialogAccent(widget.type)}>
        {finalContent}
      </WidgetAccentContext>
    </DraggableWindow>
  );
};

interface InnerWidgetRendererProps {
  widget: WidgetData;
  w: number;
  h: number;
  scale?: number;
  isStudentView: boolean;
  studentPin?: string | null;
  isSpotlighted: boolean;
  isActive: boolean;
}

const InnerWidgetRenderer = memo(
  function InnerWidgetRenderer({
    widget,
    w,
    h,
    scale,
    isStudentView,
    studentPin,
    isSpotlighted,
    isActive,
  }: InnerWidgetRendererProps) {
    return (
      <WidgetLayoutWrapper
        widget={widget}
        w={w}
        h={h}
        scale={scale}
        isStudentView={isStudentView}
        studentPin={studentPin}
        isSpotlighted={isSpotlighted}
        isActive={isActive}
      />
    );
  },
  (prev, next) => {
    if (prev.w !== next.w) return false;
    if (prev.h !== next.h) return false;
    if (prev.scale !== next.scale) return false;
    if (prev.isStudentView !== next.isStudentView) return false;
    if (prev.studentPin !== next.studentPin) return false;
    if (prev.isSpotlighted !== next.isSpotlighted) return false;
    if (prev.isActive !== next.isActive) return false;

    const pw = prev.widget;
    const nw = next.widget;

    if (pw.id !== nw.id) return false;
    if (pw.type !== nw.type) return false;

    if (POSITION_AWARE_WIDGETS.has(nw.type)) {
      if (pw.x !== nw.x) return false;
      if (pw.y !== nw.y) return false;
    }

    if (pw.flipped !== nw.flipped) return false;
    if (pw.minimized !== nw.minimized) return false;
    if (pw.maximized !== nw.maximized) return false;
    if (pw.customTitle !== nw.customTitle) return false;
    if (pw.isLive !== nw.isLive) return false;
    if (pw.transparency !== nw.transparency) return false;
    if (pw.annotation !== nw.annotation) return false;
    if (pw.baseTextSize !== nw.baseTextSize) return false;
    if (pw.backgroundColor !== nw.backgroundColor) return false;
    if (pw.config !== nw.config) return false;

    return true;
  }
);

export const WidgetRenderer = memo(WidgetRendererComponent);
