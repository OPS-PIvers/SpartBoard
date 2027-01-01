import {
  useEffect,
  useRef,
  useState,
  type FC,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { ChevronRight } from 'lucide-react';
import { GlassCard } from '@/components/common/GlassCard';
import { useTourEditTarget } from '@/components/tours/editor/tourEditStore';
import { useTourRunning } from '@/components/tours/tourState';
import { Z_INDEX } from '@/config/zIndex';
import type { GlobalStyle } from '@/types';
import { useWidgetsUnder } from './useWidgetsUnder';

const TAP_SHOW_MS = 4000;
const MOUSE_LEAVE_MS = 1000;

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
  const [held, setHeld] = useState(false);

  const hold = () => {
    clearTimeout(timerRef.current);
    setHeld(true);
  };
  const holdFor = (ms: number) => {
    hold();
    const releaseUnlessFocused = () => {
      if (rootRef.current?.querySelector(':focus-visible'))
        timerRef.current = setTimeout(releaseUnlessFocused, ms);
      else setHeld(false);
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
      setHeld(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () =>
      document.removeEventListener('pointerdown', onPointerDown, true);
  }, [held]);

  return { rootRef, held, hold, holdFor };
}

export const FadingToolbar: FC<ToolbarProps> = ({
  annotationActive,
  globalStyle,
  children,
}) => {
  const { t } = useTranslation();
  const { rootRef, held, hold, holdFor } = useHeldOpen();
  const covered = useWidgetsUnder(rootRef);
  const tourRunning = useTourRunning();
  const tourEditing = useTourEditTarget() !== null;
  const away =
    covered && !held && !annotationActive && !tourRunning && !tourEditing;

  const onPointerEnter = (e: ReactPointerEvent) => {
    if (e.pointerType === 'mouse') hold();
  };
  const onPointerLeave = (e: ReactPointerEvent) => {
    if (e.pointerType === 'mouse') holdFor(MOUSE_LEAVE_MS);
  };
  const onPointerDown = (e: ReactPointerEvent) => {
    if (e.pointerType !== 'mouse') holdFor(TAP_SHOW_MS);
  };
  const onTabClick = (e: MouseEvent<HTMLButtonElement>) => {
    const { nativeEvent } = e;
    if (e.detail > 0) {
      const byMouse =
        nativeEvent instanceof PointerEvent &&
        nativeEvent.pointerType === 'mouse';
      if (byMouse) hold();
      else holdFor(TAP_SHOW_MS);
      return;
    }
    flushSync(() => holdFor(TAP_SHOW_MS));
    rootRef.current
      ?.querySelector<HTMLElement>('[data-floating-toolbar] button')
      ?.focus();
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
        tabIndex={away ? 0 : -1}
        aria-hidden={!away}
        onClick={onTabClick}
        className={`fixed left-0 h-14 w-11 flex items-center justify-start outline-hidden group/tab [-webkit-tap-highlight-color:transparent] transition-opacity duration-200 motion-reduce:transition-none ${
          away ? 'opacity-100 delay-150' : 'opacity-0'
        } ${covered ? 'pointer-events-auto' : ''}`}
        style={{ top: TOOLBAR_POSITION.top }}
      >
        <span className="flex h-full w-5 items-center justify-center rounded-r-xl border border-l-0 border-white/60 bg-brand-blue-primary/90 text-white shadow-md group-focus-visible/tab:ring-2 group-focus-visible/tab:ring-brand-blue-light">
          <ChevronRight className="w-4 h-4" strokeWidth={3} aria-hidden />
        </span>
      </button>

      <GlassCard
        globalStyle={globalStyle}
        data-floating-toolbar=""
        data-tour-obstacle=""
        inert={away}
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
