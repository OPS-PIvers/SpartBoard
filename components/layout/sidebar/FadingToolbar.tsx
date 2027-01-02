import {
  useEffect,
  useRef,
  useState,
  type FC,
  type FocusEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Menu } from 'lucide-react';
import { GlassCard } from '@/components/common/GlassCard';
import { useTourEditTarget } from '@/components/tours/editor/tourEditStore';
import { useTourRunning } from '@/components/tours/tourState';
import { Z_INDEX } from '@/config/zIndex';
import type { GlobalStyle } from '@/types';
import { useWidgetsUnder } from './useWidgetsUnder';

const TAP_SHOW_MS = 8000;
const MOUSE_LEAVE_MS = 1000;

const TAB_WIDTH = 'clamp(20px, calc(1.8vw - 5px), 48px)';
const TAB_HEIGHT = 'clamp(56px, calc(6vw - 26px), 160px)';
const TAB_TOUCH_WIDTH = `max(44px, ${TAB_WIDTH})`;

const TOOLBAR_POSITION = {
  top: 'calc(1.5rem + env(safe-area-inset-top, 0px))',
  left: 'calc(1.5rem + env(safe-area-inset-left, 0px))',
};

interface ToolbarProps {
  annotationActive: boolean;
  globalStyle?: GlobalStyle;
  children: ReactNode;
}

const layerFor = (annotationActive: boolean) =>
  annotationActive ? Z_INDEX.annotationChromeLift : Z_INDEX.dock;

export const PinnedToolbar: FC<ToolbarProps> = ({
  annotationActive,
  globalStyle,
  children,
}) => (
  <GlassCard
    globalStyle={globalStyle}
    data-screenshot="exclude"
    data-tour-obstacle=""
    className="fixed flex items-center gap-2 p-2 rounded-full"
    style={{ ...TOOLBAR_POSITION, zIndex: layerFor(annotationActive) }}
  >
    {children}
  </GlassCard>
);

function useHeldOpen() {
  const rootRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [hold, setHold] = useState<'mouse' | 'timed' | null>(null);
  const held = hold !== null;

  const holdForMouse = () => {
    clearTimeout(timerRef.current);
    setHold('mouse');
  };
  const holdFor = (ms: number) => {
    clearTimeout(timerRef.current);
    setHold('timed');
    const releaseUnlessFocused = () => {
      if (rootRef.current?.querySelector(':focus-visible'))
        timerRef.current = setTimeout(releaseUnlessFocused, ms);
      else setHold(null);
    };
    timerRef.current = setTimeout(releaseUnlessFocused, ms);
  };

  useEffect(() => () => clearTimeout(timerRef.current), []);

  useEffect(() => {
    if (!held) return undefined;
    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Node && rootRef.current?.contains(e.target))
        return;
      clearTimeout(timerRef.current);
      setHold(null);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () =>
      document.removeEventListener('pointerdown', onPointerDown, true);
  }, [held]);

  return { rootRef, hold, holdForMouse, holdFor };
}

export const FadingToolbar: FC<ToolbarProps> = ({
  annotationActive,
  globalStyle,
  children,
}) => {
  const { t } = useTranslation();
  const { rootRef, hold, holdForMouse, holdFor } = useHeldOpen();
  const covered = useWidgetsUnder(rootRef);
  const tourRunning = useTourRunning();
  const tourEditing = useTourEditTarget() !== null;
  const away =
    covered &&
    hold === null &&
    !annotationActive &&
    !tourRunning &&
    !tourEditing;

  const tabTakesPointer = away || (covered && hold === 'mouse');

  const onPointerEnter = (e: ReactPointerEvent) => {
    if (e.pointerType === 'mouse') holdForMouse();
  };
  const onPointerLeave = (e: ReactPointerEvent) => {
    if (e.pointerType === 'mouse') holdFor(MOUSE_LEAVE_MS);
  };
  const onPointerDown = (e: ReactPointerEvent) => {
    if (e.pointerType !== 'mouse') holdFor(TAP_SHOW_MS);
  };
  const onFocus = (e: FocusEvent) => {
    if (e.target.matches(':focus-visible')) holdFor(TAP_SHOW_MS);
  };
  const onTabClick = ({ nativeEvent }: MouseEvent) => {
    const byMouse =
      nativeEvent instanceof PointerEvent &&
      nativeEvent.pointerType === 'mouse';
    if (byMouse) holdForMouse();
    else holdFor(TAP_SHOW_MS);
  };

  return (
    <div
      ref={rootRef}
      data-screenshot="exclude"
      className="fixed pointer-events-none"
      style={{ ...TOOLBAR_POSITION, zIndex: layerFor(annotationActive) }}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      <button
        /* no-tour-anchor: the toolbar stays in view while a tour runs */
        type="button"
        aria-label={t('sidebar.header.showToolbar')}
        inert={!covered}
        tabIndex={-1}
        onClick={onTabClick}
        className={`fixed left-0 flex items-center justify-start outline-hidden [-webkit-tap-highlight-color:transparent] transition-opacity duration-200 motion-reduce:transition-none ${
          away ? 'opacity-100 delay-150' : 'opacity-0'
        } ${tabTakesPointer ? 'pointer-events-auto' : 'pointer-events-none'}`}
        style={{
          top: TOOLBAR_POSITION.top,
          width: TAB_TOUCH_WIDTH,
          height: TAB_HEIGHT,
        }}
      >
        <span
          style={{ width: TAB_WIDTH }}
          className="flex h-full items-center justify-center rounded-r-xl border border-l-0 border-white/60 bg-brand-blue-primary/90 text-white shadow-md"
        >
          <Menu className="h-auto w-[65%]" strokeWidth={2.5} aria-hidden />
        </span>
      </button>

      <GlassCard
        globalStyle={globalStyle}
        data-floating-toolbar=""
        data-tour-obstacle=""
        data-faded={away}
        onFocus={onFocus}
        onPointerDown={onPointerDown}
        className={`relative isolate flex items-center gap-2 p-2 rounded-full transition duration-200 ease-out motion-reduce:transition-none ${
          away
            ? 'pointer-events-none opacity-0 -translate-x-6 delay-150'
            : 'pointer-events-auto opacity-100'
        }`}
      >
        {children}
      </GlassCard>
    </div>
  );
};
