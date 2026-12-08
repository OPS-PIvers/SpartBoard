import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FC,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import { HelpCircle, RotateCcw, Search, ZoomIn, ZoomOut } from 'lucide-react';
import { useDashboard } from '@/context/useDashboard';
import { useClickOutside } from '@/hooks/useClickOutside';
import { Z_INDEX } from '@/config/zIndex';
import { FAB_BASE } from './fabClasses';
import {
  ZOOM_DEFAULT,
  clampZoom,
  sliderToZoom,
  zoomToSlider,
} from '@/utils/zoomMapping';
import { tourAttr } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';

interface BoardActionsFabProps {
  onOpenHelp: () => void;
}

const PRESETS: { value: number; labelKey: string; defaultLabel: string }[] = [
  { value: 0.5, labelKey: 'boardZoom.preset50', defaultLabel: '50%' },
  { value: 1, labelKey: 'boardZoom.preset100', defaultLabel: '100%' },
  { value: 2, labelKey: 'boardZoom.preset200', defaultLabel: '200%' },
  { value: 5, labelKey: 'boardZoom.preset500', defaultLabel: '500%' },
];

export const BoardActionsFab: FC<BoardActionsFabProps> = ({ onOpenHelp }) => {
  const { t } = useTranslation();
  const { zoom, setZoom, annotationActive, annotationState } = useDashboard();

  // A pen/shape tool is armed: ink, not the FAB, owns the pointer so a stroke
  // over this corner reaches the canvas. Switching to Select re-arms it.
  const inkingOwnsPointer =
    annotationActive && annotationState?.activeTool !== 'select';

  const [isSliderOpen, setIsSliderOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const zoomTriggerRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const headerId = useId();

  const closeSlider = useCallback((returnFocus = true) => {
    setIsSliderOpen(false);
    if (returnFocus) zoomTriggerRef.current?.focus();
  }, []);

  const handleClickOutside = useCallback(() => {
    setIsSliderOpen(false);
  }, []);

  useClickOutside(containerRef, handleClickOutside);

  // When the popup opens, drop focus into the slider so keyboard users land
  // on the primary control immediately.
  useEffect(() => {
    if (!isSliderOpen) return;
    const slider = popupRef.current?.querySelector<HTMLInputElement>(
      'input[type="range"]'
    );
    slider?.focus();
  }, [isSliderOpen]);

  const isZoomed = zoom !== ZOOM_DEFAULT;
  const percentage = Math.round(zoom * 100);

  const handleSliderChange = (rawValue: number) => {
    setZoom(sliderToZoom(rawValue));
  };

  // Explicit "go back to canonical view" actions: also reset pan to center.
  // Listened for in DashboardView, which owns panOffset state. Wheel-zoom
  // landing on z=1 deliberately does NOT fire this event so the cursor
  // anchor stays intact when the user zooms back through 100%.
  const requestCameraReset = () => {
    window.dispatchEvent(new CustomEvent('camera-reset'));
  };

  const handleReset = () => {
    setZoom(ZOOM_DEFAULT);
    requestCameraReset();
  };

  const handlePresetClick = (value: number) => {
    const next = clampZoom(value);
    setZoom(next);
    if (next === ZOOM_DEFAULT) requestCameraReset();
  };

  const handlePopupKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      // Stop the bubble to DashboardView's global Escape handler, which would otherwise minimize an unrelated widget.
      e.stopPropagation();
      closeSlider();
      return;
    }
    if (e.key === 'Tab') {
      // Tab takes focus out of the popup — close it so the open state stays
      // consistent with where focus actually is (mirrors BoardNavFab's menu).
      // Don't return focus to the trigger; let Tab proceed naturally.
      closeSlider(false);
    }
  };

  const ZoomIcon = isZoomed ? (zoom > 1 ? ZoomIn : ZoomOut) : Search;

  return (
    <div
      ref={containerRef}
      data-screenshot="exclude"
      data-tour-obstacle=""
      // inert (not aria-disabled on a div) so the faded FAB is unreachable by
      // keyboard too while the pen owns the pointer.
      inert={inkingOwnsPointer}
      // Faded so the dead pointer target reads as deliberate, not broken.
      className={`fixed bottom-6 right-4 z-dock transition-opacity ${
        inkingOwnsPointer ? 'pointer-events-none opacity-40' : ''
      }`}
      style={{
        // Above #dashboard-ink-layer so the FAB stays clickable in Select mode.
        zIndex: annotationActive ? Z_INDEX.annotationChromeLift : undefined,
      }}
    >
      {isSliderOpen && (
        <div
          ref={popupRef}
          role="dialog"
          aria-labelledby={headerId}
          onKeyDown={handlePopupKeyDown}
          className="absolute bottom-full right-0 mb-2 w-64 rounded-2xl border border-white/20 bg-slate-900/80 backdrop-blur-xl shadow-2xl px-3.5 py-3 animate-in fade-in slide-in-from-bottom-2 duration-150"
        >
          <div className="flex items-center justify-between mb-2">
            <SectionLabel
              as="span"
              tracking="wider"
              tone="onDarkFaint"
              block={false}
              id={headerId}
            >
              {t('boardZoom.zoomLevel', { defaultValue: 'Zoom' })}
            </SectionLabel>
            <span className="text-xs font-black text-white tabular-nums">
              {percentage}%
            </span>
          </div>

          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={zoomToSlider(zoom)}
            onChange={(e) => handleSliderChange(Number(e.target.value))}
            aria-label={t('boardZoom.slider', { defaultValue: 'Zoom level' })}
            // The native input drives valuemin/valuemax/valuenow from
            // min/max/value automatically — the underlying range is 0–100
            // (raw slider units), and aria-valuetext conveys the meaningful
            // zoom percentage to assistive tech without conflicting with
            // the implicit range.
            aria-valuetext={`${percentage}%`}
            {...tourAttr('board-actions.zoom-slider')}
            className="w-full accent-brand-blue-primary cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary rounded-sm"
          />

          <div className="grid grid-cols-4 gap-1 mt-2">
            {PRESETS.map(({ value, labelKey, defaultLabel }) => {
              const active = Math.abs(zoom - value) < 0.01;
              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => handlePresetClick(value)}
                  {...tourAttr('board-actions.zoom-preset')}
                  className={`text-xxs font-bold py-1 rounded-md transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/50 ${
                    active
                      ? 'bg-brand-blue-primary text-white'
                      : 'bg-white/10 text-white/70 hover:bg-white/20'
                  }`}
                >
                  {t(labelKey, { defaultValue: defaultLabel })}
                </button>
              );
            })}
          </div>

          {isZoomed && (
            <>
              <div className="h-px bg-white/10 my-2" />
              <button
                type="button"
                onClick={handleReset}
                {...tourAttr('board-actions.zoom-panel-reset')}
                className="w-full flex items-center justify-center gap-1.5 text-xs font-medium text-white/60 hover:text-white/90 py-1 rounded-md transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {t('boardZoom.reset', { defaultValue: 'Reset to 100%' })}
              </button>
            </>
          )}
        </div>
      )}

      <div className="flex items-center gap-1">
        {isZoomed && (
          <button
            type="button"
            onClick={handleReset}
            {...tourAttr('board-actions.zoom-reset')}
            aria-label={t('boardZoom.reset', { defaultValue: 'Reset to 100%' })}
            title={t('boardZoom.reset', { defaultValue: 'Reset to 100%' })}
            className={`${FAB_BASE} animate-in fade-in slide-in-from-right-2 duration-200`}
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        )}
        <button
          {...tourAttr('board-actions.zoom')}
          ref={zoomTriggerRef}
          type="button"
          onClick={() => setIsSliderOpen((v) => !v)}
          aria-label={t('boardZoom.slider', { defaultValue: 'Zoom level' })}
          aria-haspopup="dialog"
          aria-expanded={isSliderOpen}
          title={`${t('boardZoom.slider', { defaultValue: 'Zoom level' })} (Ctrl + scroll)`}
          className={FAB_BASE}
        >
          <ZoomIcon className="w-4 h-4" />
        </button>
        <button
          {...tourAttr('board-actions.help')}
          type="button"
          onClick={onOpenHelp}
          aria-label={t('helpCenter.title')}
          title={`${t('helpCenter.title')} (Ctrl+/)`}
          className={FAB_BASE}
        >
          <HelpCircle className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
