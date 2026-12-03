import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
} from 'react';
import { createPortal } from 'react-dom';
import { WidgetData, EmbedConfig, MiniAppConfig } from '@/types';
import {
  Globe,
  ExternalLink,
  Code,
  XCircle,
  Wand2,
  Loader2,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  RefreshCw,
} from 'lucide-react';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import {
  convertToEmbedUrl,
  ensureProtocol,
  extractGoogleFileId,
} from '@/utils/urlHelpers';
import { WidgetLayout } from '@/components/widgets/WidgetLayout';
import {
  useDashboardActions,
  useDashboardCanvasSelector,
} from '@/context/dashboardCanvasStore';
import { generateMiniAppCode } from '@/utils/ai';
import { useEmbedConfig } from './hooks/useEmbedConfig';
import { TRUSTED_EMBED_HOSTNAMES } from './trustedHostnames';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import { useAuth } from '@/context/useAuth';
import { useWidgetBuildingId } from '@/hooks/useWidgetBuildingId';
import { Z_INDEX } from '@/config/zIndex';

import { applyAutoplay } from './applyAutoplay';
import { applyStartAt } from './applyStartAt';
import { applyLinkedSlide } from './applyLinkedSlide';
import { isVideoEmbed } from './isVideoEmbed';
import { tourAttr } from '@/config/tourAnchors';

const NEW_WIDGET_SPACING = 20;
const TOOLBAR_GAP = 6;
const ESTIMATED_TOOLBAR_HEIGHT = 44;

export const EmbedWidget: React.FC<{ widget: WidgetData }> = ({ widget }) => {
  const { addWidget, addToast, updateWidget } = useDashboardActions();
  const { canAccessFeature } = useAuth();
  const canGenerateApp =
    canAccessFeature('gemini-functions') && canAccessFeature('embed-mini-app');
  const canReload = canAccessFeature('embed-reload');
  const buildingId = useWidgetBuildingId(widget);
  const { config: globalConfig } = useEmbedConfig(buildingId);
  const { getDriveFileTextContent } = useGoogleDrive();
  const [isGeneratingApp, setIsGeneratingApp] = useState(false);
  const config = widget.config as EmbedConfig;
  const {
    mode = 'url',
    url = '',
    html = '',
    refreshInterval = 0,
    isEmbeddable = true,
    blockedReason = '',
    zoom = 1,
    autoplay = false,
    startAtSeconds,
    blockNewTabs = false,
  } = config;
  const boardZoom = useDashboardCanvasSelector((s) => s.zoom);
  const isSpotlighted = useDashboardCanvasSelector(
    (s) => s.activeDashboard?.settings?.spotlightWidgetId === widget.id
  );

  const ZOOM_STEPS = [
    0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7, 0.75, 0.8, 0.9, 1.0, 1.25, 1.5, 1.75,
    2.0, 2.25, 2.5,
  ];
  const DEFAULT_ZOOM = 1.0;
  const effectiveZoom = ZOOM_STEPS.reduce((closest, step) => {
    return Math.abs(step - zoom) < Math.abs(closest - zoom) ? step : closest;
  }, DEFAULT_ZOOM);
  const currentZoomIndex = ZOOM_STEPS.indexOf(effectiveZoom);
  const canZoomOut = currentZoomIndex > 0;
  const canZoomIn = currentZoomIndex < ZOOM_STEPS.length - 1;
  const isDefaultZoom = effectiveZoom === DEFAULT_ZOOM;

  const handleZoomOut = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!canZoomOut) return;
    updateWidget(widget.id, {
      config: { ...config, zoom: ZOOM_STEPS[currentZoomIndex - 1] },
    });
  };

  const handleZoomIn = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!canZoomIn) return;
    updateWidget(widget.id, {
      config: { ...config, zoom: ZOOM_STEPS[currentZoomIndex + 1] },
    });
  };

  const handleZoomReset = (e: React.MouseEvent) => {
    e.stopPropagation();
    updateWidget(widget.id, { config: { ...config, zoom: 1.0 } });
  };

  // Track the outer widget element so we can anchor the floating toolbar
  // just outside the widget's frame (bottom-left). The toolbar lives in a
  // portal under <body> so it never overlaps full-bleed iframe content
  // (Google Docs tabs, YouTube chrome, etc.).
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [widgetEl, setWidgetEl] = useState<HTMLElement | null>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [isHot, setIsHot] = useState(false);
  const [focusCount, setFocusCount] = useState(0);
  // Delayed-hide timer so the pointer can cross the small gap between the
  // widget and the portaled toolbar without the toolbar flickering off.
  const hideTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const el =
      contentRef.current?.closest<HTMLElement>(
        `[data-widget-id="${widget.id}"]`
      ) ?? null;
    if (!el && contentRef.current) {
      // The floating toolbar anchors to the nearest [data-widget-id] ancestor.
      // If an EmbedWidget is ever rendered outside DraggableWindow (preview
      // surfaces, starter-pack thumbnails, etc.) the toolbar silently won't
      // render — this warns so the gap is discoverable.
      if (import.meta.env.DEV) {
        console.warn(
          `[EmbedWidget] No [data-widget-id="${widget.id}"] ancestor found; floating toolbar will not render.`
        );
      }
    }
    setWidgetEl(el);
    if (el) setRect(el.getBoundingClientRect());
  }, [widget.id]);

  const updateRect = useCallback(() => {
    if (!widgetEl) return;
    setRect(widgetEl.getBoundingClientRect());
  }, [widgetEl]);

  useEffect(() => {
    if (!widgetEl) return;
    updateRect();

    // Coalesce all rect updates (observers + scroll/resize) into one per
    // animation frame. DraggableWindow updates inline `transform`/`left`/`top`
    // on every pointermove during drag, which would otherwise trigger a
    // synchronous getBoundingClientRect + setState + re-render at pointer
    // rate (~120+Hz on high-DPI).
    let rafId: number | null = null;
    const scheduleUpdate = () => {
      if (rafId != null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        updateRect();
      });
    };

    const resizeObserver = new ResizeObserver(scheduleUpdate);
    resizeObserver.observe(widgetEl);

    const mutationObserver = new MutationObserver(scheduleUpdate);
    mutationObserver.observe(widgetEl, {
      attributes: true,
      attributeFilter: ['style'],
    });

    window.addEventListener('scroll', scheduleUpdate, true);
    window.addEventListener('resize', scheduleUpdate);

    return () => {
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      window.removeEventListener('scroll', scheduleUpdate, true);
      window.removeEventListener('resize', scheduleUpdate);
      if (rafId != null) window.cancelAnimationFrame(rafId);
    };
  }, [widgetEl, updateRect]);

  const cancelPendingHide = useCallback(() => {
    if (hideTimerRef.current != null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const showToolbar = useCallback(() => {
    cancelPendingHide();
    setIsHot(true);
  }, [cancelPendingHide]);

  const scheduleHide = useCallback(() => {
    cancelPendingHide();
    hideTimerRef.current = window.setTimeout(() => {
      hideTimerRef.current = null;
      setIsHot(false);
    }, 150);
  }, [cancelPendingHide]);

  useEffect(() => () => cancelPendingHide(), [cancelPendingHide]);

  useEffect(() => {
    if (!widgetEl) return;
    widgetEl.addEventListener('pointerenter', showToolbar);
    widgetEl.addEventListener('pointerleave', scheduleHide);
    return () => {
      widgetEl.removeEventListener('pointerenter', showToolbar);
      widgetEl.removeEventListener('pointerleave', scheduleHide);
    };
  }, [widgetEl, showToolbar, scheduleHide]);

  // Reset hover/focus state whenever the widget minimizes/restores or flips
  // to/from the settings face so the toolbar doesn't pop back up afterwards
  // just because isHot was left true from a pre-transition hover.
  useEffect(() => {
    cancelPendingHide();
    setIsHot(false);
    setFocusCount(0);
  }, [widget.minimized, widget.flipped, cancelPendingHide]);

  const sanitizedUrl = ensureProtocol(url);
  const embedUrl = convertToEmbedUrl(sanitizedUrl);

  // When autoplay is enabled, append ?autoplay=1 for supported hosts
  // and apply the YouTube start-at offset (no-op for non-YouTube hosts).
  const finalEmbedUrl = React.useMemo(
    () =>
      applyLinkedSlide(
        applyStartAt(applyAutoplay(embedUrl, autoplay), startAtSeconds),
        sanitizedUrl
      ),
    [embedUrl, autoplay, startAtSeconds, sanitizedUrl]
  );

  const [refreshKey, setRefreshKey] = useState(0);

  const isActuallyEmbeddable = React.useMemo(() => {
    if (isEmbeddable) return true;
    try {
      const parsedUrl = new URL(embedUrl);
      const hostname = parsedUrl.hostname.toLowerCase();
      const allowListedDomains = new Set([
        'www.carriderpro.com',
        'carriderpro.com',
        ...TRUSTED_EMBED_HOSTNAMES,
        window.location.hostname.toLowerCase(),
        ...(globalConfig?.whitelistUrls ?? []).map((d) => d.toLowerCase()),
      ]);
      return allowListedDomains.has(hostname);
    } catch (_e) {
      return isEmbeddable;
    }
  }, [isEmbeddable, embedUrl, globalConfig?.whitelistUrls]);

  useEffect(() => {
    if (refreshInterval <= 0) return;

    const interval = setInterval(
      () => {
        setRefreshKey((prev) => prev + 1);
      },
      refreshInterval * 60 * 1000
    );

    return () => clearInterval(interval);
  }, [refreshInterval]);

  const sandbox = React.useMemo(() => {
    let base = blockNewTabs
      ? 'allow-scripts allow-forms'
      : 'allow-scripts allow-forms allow-popups';
    if (mode === 'url') {
      base += ' allow-modals';
      try {
        const parsedUrl = new URL(embedUrl);
        const hostname = parsedUrl.hostname.toLowerCase();
        const allowSameOriginHosts = new Set([
          'docs.google.com',
          'drive.google.com',
          'vids.google.com',
          'www.youtube.com',
          'youtube.com',
          'www.carriderpro.com',
          'carriderpro.com',
          ...(globalConfig?.whitelistUrls ?? []).map((d) => d.toLowerCase()),
        ]);
        if (allowSameOriginHosts.has(hostname)) {
          base += ' allow-same-origin';
        }
      } catch (_e) {
        // Fallback for malformed URLs
      }
    }
    return base;
  }, [mode, embedUrl, globalConfig?.whitelistUrls, blockNewTabs]);

  const handleGenerateMiniApp = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!canGenerateApp) return;
    if (isGeneratingApp) return;
    if (displayMode === 'url' && !url.trim()) return;
    if (displayMode === 'code' && !html.trim()) return;

    setIsGeneratingApp(true);
    try {
      const resourceContent = displayMode === 'url' ? sanitizedUrl : html;
      let prompt = `Create an interactive educational mini app based on this content/resource: ${resourceContent}`;

      // Try to extract text from Google Drive if it's a Drive URL
      if (displayMode === 'url') {
        const fileId = extractGoogleFileId(sanitizedUrl);
        if (fileId) {
          addToast('Reading Google Drive file content...', 'info');
          const fileText = await getDriveFileTextContent(fileId);
          if (fileText) {
            // Trim to avoid hitting Gemini context limits (though Flash is generous, this keeps it focused)
            const trimmedText = fileText.substring(0, 30000);
            prompt = `Create an interactive educational mini app based on the following content extracted from a user's resource:\n\n${trimmedText}`;
          } else {
            addToast(
              'Could not access Google Drive content. Please ensure the file is shared or you have permission to read it.',
              'error'
            );
            setIsGeneratingApp(false);
            return;
          }
        }
      }

      addToast('Analyzing content and generating Mini App...', 'info');

      const result = await generateMiniAppCode(prompt);

      // Create new Mini App widget next to this embed
      addWidget('miniApp', {
        x: widget.x + widget.w + NEW_WIDGET_SPACING,
        y: widget.y,
        config: {
          activeApp: {
            id: crypto.randomUUID(),
            title: result.title,
            html: result.html,
            createdAt: Date.now(),
          },
          activeAppUnsaved: true,
        } as Partial<MiniAppConfig>,
      });

      addToast('Mini App generated successfully!', 'success');
    } catch (error) {
      addToast(
        error instanceof Error ? error.message : 'Failed to generate app',
        'error'
      );
    } finally {
      setIsGeneratingApp(false);
    }
  };

  const hideUrlField = globalConfig?.hideUrlField ?? false;
  const displayMode = hideUrlField ? 'code' : mode;
  const isVideo = useMemo(
    () => isVideoEmbed(displayMode, embedUrl, html),
    [displayMode, embedUrl, html]
  );
  // Maximized and spotlighted widgets are portaled out of the zoomed board.
  const boardScale =
    widget.maximized || isSpotlighted ? 1 : Math.max(1, boardZoom);
  const appliedZoom = isVideo ? 1 / boardScale : effectiveZoom;
  const zoomStyle = {
    transform: `scale(${appliedZoom})`,
    transformOrigin: 'top left',
    width: `${100 / appliedZoom}%`,
    height: `${100 / appliedZoom}%`,
  };

  if (displayMode === 'url' && !url) {
    return (
      <WidgetLayout
        padding="p-0"
        content={
          <ScaledEmptyState
            icon={Globe}
            title="No link yet"
            subtitle="Open settings to add a link."
          />
        }
      />
    );
  }

  if (displayMode === 'code' && !html) {
    return (
      <WidgetLayout
        padding="p-0"
        content={
          <ScaledEmptyState
            icon={Code}
            title="No code yet"
            subtitle="Open settings to add code."
          />
        }
      />
    );
  }

  const hasContent =
    (displayMode === 'url' && url.trim().length > 0) ||
    (displayMode === 'code' && html.trim().length > 0);
  // Hide toolbar when flipped to settings — the settings panel sits at the
  // same z-index and hover on the card edge would otherwise show the iframe
  // toolbar overlapping the settings UI.
  const toolbarVisible =
    !widget.minimized && !widget.flipped && (isHot || focusCount > 0);
  const flipAbove =
    rect != null &&
    rect.bottom + ESTIMATED_TOOLBAR_HEIGHT + TOOLBAR_GAP > window.innerHeight;

  return (
    <WidgetLayout
      padding="p-0"
      content={
        <div
          ref={contentRef}
          className="w-full h-full bg-transparent flex flex-col overflow-hidden relative"
        >
          {hasContent &&
            rect &&
            typeof document !== 'undefined' &&
            createPortal(
              <div
                data-settings-exclude
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                onPointerEnter={showToolbar}
                onPointerLeave={scheduleHide}
                onFocusCapture={() => {
                  cancelPendingHide();
                  setFocusCount(1);
                }}
                onBlurCapture={(e) => {
                  const nextFocused = e.relatedTarget;
                  if (
                    !(nextFocused instanceof Node) ||
                    !e.currentTarget.contains(nextFocused)
                  ) {
                    setFocusCount(0);
                  }
                }}
                style={{
                  position: 'fixed',
                  left: rect.left,
                  top: flipAbove
                    ? rect.top - TOOLBAR_GAP
                    : rect.bottom + TOOLBAR_GAP,
                  transform: flipAbove ? 'translateY(-100%)' : undefined,
                  zIndex: Z_INDEX.widgetActionBar,
                  opacity: toolbarVisible ? 1 : 0,
                  pointerEvents: toolbarVisible ? 'auto' : 'none',
                  transition: 'opacity 150ms ease',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'min(4px, 0.5vmin)',
                }}
              >
                {!isVideo && (
                  <div className="flex items-center bg-white/80 backdrop-blur-xs shadow-xs border border-slate-200/50 rounded-lg overflow-hidden">
                    <button
                      {...tourAttr('embed.zoom-out', widget.id, widget.type)}
                      onClick={handleZoomOut}
                      disabled={!canZoomOut}
                      className="text-slate-500 hover:text-blue-500 hover:bg-slate-50 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                      style={{ padding: 'min(8px, 1vmin)' }}
                      title="Zoom out"
                      aria-label="Zoom out"
                    >
                      <ZoomOut
                        style={{
                          width: 'min(16px, 2vmin)',
                          height: 'min(16px, 2vmin)',
                        }}
                      />
                    </button>
                    <span title={isDefaultZoom ? 'Current zoom' : undefined}>
                      <button
                        {...tourAttr(
                          'embed.zoom-level',
                          widget.id,
                          widget.type
                        )}
                        onClick={handleZoomReset}
                        disabled={isDefaultZoom}
                        className="font-mono font-bold text-slate-600 select-none hover:text-blue-500 hover:bg-slate-50 transition-colors disabled:cursor-default disabled:hover:text-slate-600 disabled:hover:bg-transparent"
                        style={{
                          minWidth: '3em',
                          fontSize: 'min(12px, 1.5vmin)',
                          paddingLeft: 'min(4px, 0.5vmin)',
                          paddingRight: 'min(4px, 0.5vmin)',
                        }}
                        title={isDefaultZoom ? undefined : 'Reset to 100%'}
                      >
                        {Math.round(effectiveZoom * 100)}%
                      </button>
                    </span>
                    <button
                      {...tourAttr('embed.zoom-in', widget.id, widget.type)}
                      onClick={handleZoomIn}
                      disabled={!canZoomIn}
                      className="text-slate-500 hover:text-blue-500 hover:bg-slate-50 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                      style={{ padding: 'min(8px, 1vmin)' }}
                      title="Zoom in"
                      aria-label="Zoom in"
                    >
                      <ZoomIn
                        style={{
                          width: 'min(16px, 2vmin)',
                          height: 'min(16px, 2vmin)',
                        }}
                      />
                    </button>
                    {!isDefaultZoom && (
                      <button
                        {...tourAttr(
                          'embed.zoom-reset',
                          widget.id,
                          widget.type
                        )}
                        onClick={handleZoomReset}
                        className="text-slate-400 hover:text-orange-500 hover:bg-orange-50 transition-colors border-l border-slate-200/50"
                        style={{ padding: 'min(8px, 1vmin)' }}
                        title="Reset zoom to 100%"
                        aria-label="Reset zoom to 100%"
                      >
                        <RotateCcw
                          style={{
                            width: 'min(14px, 1.75vmin)',
                            height: 'min(14px, 1.75vmin)',
                          }}
                        />
                      </button>
                    )}
                  </div>
                )}
                {canGenerateApp && (
                  <button
                    {...tourAttr(
                      'embed.generate-mini-app',
                      widget.id,
                      widget.type
                    )}
                    onClick={handleGenerateMiniApp}
                    disabled={isGeneratingApp}
                    className="bg-white/80 backdrop-blur-xs hover:bg-slate-50 text-slate-600 shadow-xs border border-slate-200 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center"
                    style={{ padding: 'min(8px, 1vmin)' }}
                    title="Generate Interactive Mini App"
                    aria-label="Generate Interactive Mini App"
                  >
                    {isGeneratingApp ? (
                      <Loader2
                        className="animate-spin"
                        style={{
                          width: 'min(16px, 2vmin)',
                          height: 'min(16px, 2vmin)',
                        }}
                      />
                    ) : (
                      <Wand2
                        style={{
                          width: 'min(16px, 2vmin)',
                          height: 'min(16px, 2vmin)',
                        }}
                      />
                    )}
                  </button>
                )}
                {canReload && (
                  <button
                    {...tourAttr('embed.reload', widget.id, widget.type)}
                    onClick={(e) => {
                      e.stopPropagation();
                      setRefreshKey((prev) => prev + 1);
                    }}
                    className="bg-white/80 backdrop-blur-xs hover:bg-white text-slate-500 hover:text-blue-500 shadow-xs border border-slate-200/50 rounded-lg transition-colors flex items-center justify-center"
                    style={{ padding: 'min(8px, 1vmin)' }}
                    title="Reload to get the latest content"
                    aria-label="Reload embedded content"
                  >
                    <RefreshCw
                      style={{
                        width: 'min(16px, 2vmin)',
                        height: 'min(16px, 2vmin)',
                      }}
                    />
                  </button>
                )}
                {displayMode === 'url' && sanitizedUrl && (
                  <a
                    {...tourAttr('embed.open-link', widget.id, widget.type)}
                    href={sanitizedUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="bg-white/80 backdrop-blur-xs hover:bg-white text-slate-500 hover:text-blue-500 shadow-xs border border-slate-200/50 rounded-lg transition-colors flex items-center justify-center"
                    style={{ padding: 'min(8px, 1vmin)' }}
                    title="Open in new tab"
                    aria-label="Open in new tab"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <ExternalLink
                      style={{
                        width: 'min(16px, 2vmin)',
                        height: 'min(16px, 2vmin)',
                      }}
                    />
                  </a>
                )}
              </div>,
              document.body
            )}
          {displayMode === 'url' && isActuallyEmbeddable === false ? (
            <div className="flex-1 flex flex-col items-center justify-center p-[6cqmin] text-center bg-slate-50">
              <div
                className="bg-amber-100 rounded-full flex items-center justify-center"
                style={{
                  padding: 'min(16px, 4cqmin)',
                  marginBottom: 'min(16px, 4cqmin)',
                }}
              >
                <XCircle
                  className="text-amber-600"
                  style={{
                    width: 'min(48px, 12cqmin)',
                    height: 'min(48px, 12cqmin)',
                  }}
                />
              </div>
              <h3
                className="font-bold text-slate-900"
                style={{
                  fontSize:
                    'calc(min(14px, 3.5cqmin) * var(--widget-text-scale, 1))',
                  marginBottom: 'min(8px, 2cqmin)',
                }}
              >
                Embedding Blocked
              </h3>
              <p
                className="text-slate-500 opacity-80 leading-relaxed"
                style={{
                  fontSize:
                    'calc(min(12px, 3cqmin) * var(--widget-text-scale, 1))',
                  marginBottom: 'min(24px, 6cqmin)',
                  maxWidth: 'min(200px, 50cqmin)',
                }}
              >
                {blockedReason ||
                  "This website's security policy prevents it from being displayed here."}
              </p>
              <a
                {...tourAttr('embed.open-blocked', widget.id, widget.type)}
                href={sanitizedUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center bg-blue-600 text-white rounded-[2cqmin] font-bold hover:bg-blue-700 transition-all shadow-xs active:scale-95"
                style={{
                  gap: 'min(8px, 2cqmin)',
                  padding: 'min(8px, 2cqmin) min(16px, 4cqmin)',
                  fontSize:
                    'calc(min(12px, 3cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                OPEN IN NEW TAB{' '}
                <ExternalLink
                  style={{
                    width: 'min(12px, 3cqmin)',
                    height: 'min(12px, 3cqmin)',
                  }}
                />
              </a>
            </div>
          ) : (
            <div className="flex-1 relative overflow-hidden">
              {displayMode === 'code' && blockNewTabs ? (
                <iframe
                  key={`code-blocked-${refreshKey}`}
                  title="Embed Content"
                  srcDoc={html}
                  className="absolute top-0 left-0 border-none block"
                  style={zoomStyle}
                  sandbox="allow-scripts allow-forms"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                />
              ) : displayMode === 'code' ? (
                <iframe
                  key={`code-${refreshKey}`}
                  title="Embed Content"
                  srcDoc={html}
                  className="absolute top-0 left-0 border-none block"
                  style={zoomStyle}
                  sandbox="allow-scripts allow-forms allow-popups"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                />
              ) : (
                <iframe
                  key={`url-${refreshKey}-${sandbox}`}
                  title="Embed Content"
                  src={finalEmbedUrl}
                  className="absolute top-0 left-0 border-none block"
                  style={zoomStyle}
                  sandbox={sandbox}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                />
              )}
              {/* Top and left edge strips drag the widget; right and bottom stay clear for the page's scrollbars. */}
              {!widget.maximized && (
                <>
                  <div className="absolute inset-x-0 top-0 h-[min(14px,4cqmin)] cursor-grab" />
                  <div className="absolute inset-y-0 left-0 w-[min(14px,4cqmin)] cursor-grab" />
                </>
              )}
            </div>
          )}
        </div>
      }
    />
  );
};
