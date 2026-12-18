import React, { useSyncExternalStore } from 'react';
import { Z_INDEX } from '@/config/zIndex';

interface TourSpotlightProps {
  rect: Rect | null;
  padding?: number;
  radius?: number;
  onMisclick?: () => void;
  pulse?: boolean;
  breathe?: boolean;
  clickThrough?: boolean;
  glide?: boolean;
  glideFor?: number;
  tick?: boolean;
  hole?: Rect | null;
  tickAt?: Rect | null;
}

type Rect = { x: number; y: number; width: number; height: number };

const round = (n: number) => Math.round(n * 10) / 10;

function dimPath(
  vw: number,
  vh: number,
  rect: Rect | null,
  padding: number,
  radius: number
): string {
  let d = `M0,0 H${vw} V${vh} H0 Z`;
  if (rect) {
    const x = round(rect.x - padding);
    const y = round(rect.y - padding);
    const w = round(rect.width + padding * 2);
    const h = round(rect.height + padding * 2);
    const r = Math.min(radius, w / 2, h / 2);
    d += ` M${x + r},${y} H${x + w - r} A${r},${r} 0 0,1 ${x + w},${y + r} V${y + h - r} A${r},${r} 0 0,1 ${x + w - r},${y + h} H${x + r} A${r},${r} 0 0,1 ${x},${y + h - r} V${y + r} A${r},${r} 0 0,1 ${x + r},${y} Z`;
  }
  return d;
}

const onResize = (cb: () => void) => {
  window.addEventListener('resize', cb);
  return () => window.removeEventListener('resize', cb);
};
const viewportKey = () => `${window.innerWidth}x${window.innerHeight}`;
const noViewport = () => '0x0';

const canScroll = (el: Element, dx: number, dy: number) => {
  const style = getComputedStyle(el);
  const y =
    dy !== 0 &&
    /(auto|scroll|overlay)/.test(style.overflowY) &&
    el.scrollHeight > el.clientHeight;
  const x =
    dx !== 0 &&
    /(auto|scroll|overlay)/.test(style.overflowX) &&
    el.scrollWidth > el.clientWidth;
  return x || y;
};

function passWheelThrough(e: WheelEvent, layer: Element | null): void {
  if (typeof document.elementsFromPoint !== 'function') return;
  const below = document
    .elementsFromPoint(e.clientX, e.clientY)
    .find((el) => !layer?.contains(el) && !el.closest('[data-tour-ignore]'));
  if (!below) return;
  const forwarded = new WheelEvent('wheel', {
    bubbles: true,
    cancelable: true,
    clientX: e.clientX,
    clientY: e.clientY,
    deltaX: e.deltaX,
    deltaY: e.deltaY,
    deltaMode: e.deltaMode,
    ctrlKey: e.ctrlKey,
    shiftKey: e.shiftKey,
    metaKey: e.metaKey,
    altKey: e.altKey,
  });
  if (!below.dispatchEvent(forwarded)) return;
  let el: Element | null = below;
  while (el && !canScroll(el, e.deltaX, e.deltaY)) el = el.parentElement;
  const unit =
    e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
  el?.scrollBy({ left: e.deltaX * unit, top: e.deltaY * unit });
}

export const TourSpotlight: React.FC<TourSpotlightProps> = ({
  rect,
  padding = 6,
  radius = 10,
  onMisclick,
  pulse = false,
  breathe = false,
  clickThrough = false,
  glide = true,
  glideFor = 0,
  tick = false,
  hole,
  tickAt = null,
}) => {
  const ease = `${glideFor}ms cubic-bezier(0.2, 0.8, 0.2, 1)`;
  const [vw, vh] = useSyncExternalStore(onResize, viewportKey, noViewport)
    .split('x')
    .map(Number);
  const d = dimPath(vw, vh, rect, padding, radius);
  const splitHit = hole !== undefined && !clickThrough;
  const blocks = !clickThrough && !splitHit;
  const onWheel = (e: React.WheelEvent<SVGPathElement>) =>
    passWheelThrough(e.nativeEvent, e.currentTarget.ownerSVGElement);
  const ringBox = rect && {
    x: rect.x - padding,
    y: rect.y - padding,
    width: rect.width + padding * 2,
    height: rect.height + padding * 2,
    rx: radius,
  };
  const ringStyle: React.CSSProperties | undefined =
    ringBox && glideFor
      ? {
          x: ringBox.x,
          y: ringBox.y,
          width: ringBox.width,
          height: ringBox.height,
          transition: ['x', 'y', 'width', 'height']
            .map((p) => `${p} ${ease}`)
            .join(', '),
        }
      : undefined;
  return (
    <>
      <svg
        data-testid="tour-spotlight"
        data-tour-overlay=""
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none"
        style={{ zIndex: Z_INDEX.tour }}
        width={vw}
        height={vh}
      >
        <path
          d={d}
          fillRule="evenodd"
          fill="rgba(2,6,23,0.55)"
          className={`fill-slate-950/55 ${glide && !glideFor ? 'motion-safe:transition-[d] motion-safe:duration-300' : ''}`}
          style={{
            pointerEvents: blocks ? 'auto' : 'none',
            ...(glideFor ? { transition: `d ${ease}` } : {}),
          }}
          onClick={blocks ? onMisclick : undefined}
          onWheel={blocks ? onWheel : undefined}
        />
        {splitHit && (
          <path
            data-testid="tour-spotlight-hit"
            d={dimPath(vw, vh, hole, padding, radius)}
            fillRule="evenodd"
            fill="transparent"
            style={{ pointerEvents: 'fill' }}
            onClick={onMisclick}
            onWheel={onWheel}
          />
        )}
      </svg>
      {ringBox && (
        <svg
          aria-hidden="true"
          data-tour-overlay=""
          className="fixed inset-0 pointer-events-none"
          style={{ zIndex: Z_INDEX.tourCallout }}
          width={vw}
          height={vh}
        >
          <rect
            data-testid="tour-spotlight-glow"
            {...ringBox}
            className="fill-none stroke-white/20"
            strokeWidth={10}
            style={{
              filter: 'drop-shadow(0 0 12px rgba(255,255,255,.45))',
              ...ringStyle,
            }}
          />
          <rect
            data-testid="tour-spotlight-ring"
            {...ringBox}
            className="fill-none stroke-white"
            strokeWidth={3}
            style={ringStyle}
          />
          {tick && <TickMark box={ringBox} />}
          {glideFor || tick ? null : breathe ? (
            <rect
              data-testid="tour-spotlight-breathe"
              {...ringBox}
              className="fill-none stroke-white transform-fill origin-center motion-safe:animate-tour-breathe motion-reduce:hidden"
              strokeWidth={3}
            />
          ) : (
            pulse && (
              <rect
                data-testid="tour-spotlight-pulse"
                {...ringBox}
                className="fill-none stroke-white transform-fill origin-center motion-safe:animate-tour-pulse motion-reduce:hidden"
                strokeWidth={3}
              />
            )
          )}
        </svg>
      )}
      {tickAt && (
        <svg
          aria-hidden="true"
          data-tour-overlay=""
          className="fixed inset-0 pointer-events-none"
          style={{ zIndex: Z_INDEX.tourCallout }}
          width={vw}
          height={vh}
        >
          <TickMark
            box={{
              x: tickAt.x - padding,
              y: tickAt.y - padding,
              width: tickAt.width + padding * 2,
            }}
          />
        </svg>
      )}
    </>
  );
};

const TickMark: React.FC<{ box: { x: number; y: number; width: number } }> = ({
  box,
}) => (
  <g
    data-testid="tour-spotlight-tick"
    className="transform-fill origin-center motion-safe:animate-tour-tick"
  >
    <circle
      cx={box.x + box.width}
      cy={box.y}
      r={11}
      className="fill-emerald-500 stroke-white"
      strokeWidth={2}
    />
    <path
      d={`M${box.x + box.width - 4.5},${box.y + 0.5} l3,3 l6,-6.5`}
      className="fill-none stroke-white"
      strokeWidth={2.25}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </g>
);
