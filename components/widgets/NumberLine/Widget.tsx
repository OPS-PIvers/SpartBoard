import React, { useState, useRef, useMemo, useEffect, useId } from 'react';
import { useDashboardActions } from '@/context/dashboardCanvasStore';
import { WidgetData, NumberLineConfig, NumberLineMarker } from '@/types';
import { WidgetLayout } from '../WidgetLayout';
import { WIDGET_PALETTE } from '@/config/colors';
import { hexToRgba } from '@/utils/styles';
import { tourFieldAttr } from '@/config/tourAnchors';
import { lineGrow } from './lineGrow';
import { visibleBand } from './visibleBand';

const FONT_CLASS_MAP: Record<string, string> = {
  sans: 'font-sans',
  serif: 'font-serif',
  mono: 'font-mono',
  handwritten: 'font-handwritten',
  rounded: 'font-rounded',
  fun: 'font-fun',
  comic: 'font-comic',
  slab: 'font-slab',
  retro: 'font-retro',
  marker: 'font-marker',
  cursive: 'font-cursive',
};

function fractionLabel(num: number, denom: number): string {
  const sign = num < 0 ? -1 : 1;
  const absNum = Math.abs(num);
  const whole = Math.floor(absNum / denom);
  const rem = absNum % denom;

  if (rem === 0) {
    const value = whole === 0 ? '0' : `${whole}`;
    return sign < 0 && value !== '0' ? `-${value}` : value;
  }
  if (whole === 0) {
    const frac = `${rem}/${denom}`;
    return sign < 0 ? `-${frac}` : frac;
  }
  const mixed = `${whole} ${rem}/${denom}`;
  return sign < 0 ? `-${mixed}` : mixed;
}

const CHAR_EM = 0.62;
const textWidth = (text: string, fontPx: number): number =>
  text.length * CHAR_EM * fontPx;

const LABEL_PX = 14;
const TICK_LABEL_PX = 12;

const niceUp = (n: number): number => {
  if (!(n > 1)) return 1;
  const pow = 10 ** Math.floor(Math.log10(n));
  const m = [1, 2, 5, 10].find((f) => f * pow >= n - 1e-9) ?? 10;
  return m * pow;
};

const fitLabel = (
  text: string,
  x: number,
  left: number,
  right: number
): { x: number; fontSize: number } => {
  const fontSize = Math.min(
    LABEL_PX,
    (right - left) / Math.max(1, text.length * CHAR_EM)
  );
  const half = textWidth(text, fontSize) / 2;
  return {
    fontSize,
    x: Math.min(Math.max(x, left + half), right - half),
  };
};

const PAD_X = 40;
const FULL_H = 200;
const AXIS_Y = 120;

const layoutMarkerRows = (
  markers: NumberLineMarker[],
  min: number,
  pxPerUnit: number,
  svgWidth: number
): { rows: Map<string, number>; crowded: boolean } => {
  const rows = new Map<string, number>();
  const rowEnds: number[] = [];
  let crowded = false;
  const placed = markers
    .filter((m) => m.label)
    .map((m) => ({ m, x: PAD_X + (m.value - min) * pxPerUnit }))
    .filter(({ x }) => x >= PAD_X && x <= svgWidth - PAD_X)
    .sort((a, b) => a.x - b.x);
  for (const { m, x } of placed) {
    const label = m.label ?? '';
    const { x: lx, fontSize } = fitLabel(label, x, 4, svgWidth - 4);
    const half = textWidth(label, fontSize) / 2;
    let row = rowEnds.findIndex((end) => end + 6 <= lx - half);
    if (row === -1) {
      if (rowEnds.length >= 4) crowded = true;
      row = Math.min(rowEnds.length, 3);
    }
    rowEnds[row] = lx + half;
    rows.set(m.id, row);
  }
  return { rows, crowded };
};

export const NumberLineWidget: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => {
  const { updateWidget } = useDashboardActions();
  const markerId = useId();
  const config = widget.config as NumberLineConfig;
  const containerRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 700, h: FULL_H, grow: 0 });
  const [hoveredTick, setHoveredTick] = useState<number | null>(null);

  const {
    min,
    max,
    step,
    displayMode,
    markers = [],
    jumps = [],
    showArrows,
    cardColor = '#ffffff',
    cardOpacity = 1,
    fontFamily,
    fontColor = '#1e293b',
  } = config;

  const fontClass =
    typeof fontFamily === 'string' && FONT_CLASS_MAP[fontFamily]
      ? FONT_CLASS_MAP[fontFamily]
      : '';

  useEffect(() => {
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(400, entry.contentRect.width);
        const h = Math.min(FULL_H, entry.contentRect.height);
        const grow = lineGrow(entry.contentRect.height);
        setBox((prev) =>
          prev.w === w && prev.h === h && prev.grow === grow
            ? prev
            : { w, h, grow }
        );
      }
    });
    if (containerRef.current) {
      observer.observe(containerRef.current);
    }
    return () => observer.disconnect();
  }, []);

  const padL = PAD_X;
  const padR = PAD_X;
  const axisY = AXIS_Y;

  const safeMax = Math.max(min + 1, max);
  const range = safeMax - min;
  const zoom = useMemo(() => {
    let z = 1 + (Math.min(1.7, Math.max(1, box.w / 900)) - 1) * box.grow;
    while (z > 1) {
      const w = box.w / z;
      if (!layoutMarkerRows(markers, min, (w - 2 * PAD_X) / range, w).crowded)
        break;
      z = Math.max(1, z - 0.1);
    }
    return z;
  }, [box, markers, min, range]);
  const svgWidth = box.w / zoom;
  const pxPerUnit = (svgWidth - padL - padR) / range;

  const MAX_TICKS = 5000;
  const safeStep = Math.max(0.01, step);
  const tickValues = useMemo(() => {
    const ticks: number[] = [];
    const rawNumSteps = Math.floor(range / safeStep);

    if (rawNumSteps <= 0) {
      ticks.push(min, safeMax);
      return ticks;
    }

    const maxSteps = MAX_TICKS - 1;

    let effectiveStep = safeStep;
    let numSteps = rawNumSteps;
    if (rawNumSteps > maxSteps) {
      const stride = Math.ceil(rawNumSteps / maxSteps);
      effectiveStep = safeStep * stride;
      numSteps = Math.floor(range / effectiveStep);
    }

    for (let i = 0; i <= numSteps; i++) {
      ticks.push(min + i * effectiveStep);
    }

    const epsilon = 0.0001;
    if (ticks.length === 0 || Math.abs(ticks[0] - min) > epsilon) {
      ticks.unshift(min);
    }

    const lastTick = ticks[ticks.length - 1];
    if (Math.abs(lastTick - safeMax) > epsilon) {
      ticks.push(safeMax);
    }
    return ticks;
  }, [min, safeMax, safeStep, range, MAX_TICKS]);

  const tickLabel = (val: number): string => {
    const plain = Number(val.toFixed(4)).toString();
    if (displayMode !== 'fractions') return plain;
    const denom = Math.round(1 / safeStep);
    const rawNumerator = val * denom;
    const roundedNumerator = Math.round(rawNumerator);
    const isFractional =
      denom > 1 &&
      denom <= 100 &&
      Math.abs(rawNumerator - roundedNumerator) < 1e-9;
    return isFractional ? fractionLabel(roundedNumerator, denom) : plain;
  };

  const tickPx =
    tickValues.length > 1
      ? (svgWidth - padL - padR) / (tickValues.length - 1)
      : svgWidth;
  const widestTickLabel = tickValues.reduce(
    (w, v) => Math.max(w, textWidth(tickLabel(v), TICK_LABEL_PX)),
    0
  );
  const tickStride = niceUp(4 / tickPx);
  const labelStride =
    tickStride * niceUp((widestTickLabel + 8) / (tickPx * tickStride));
  const lastTick = tickValues.length - 1;
  const lastX = padL + ((tickValues[lastTick] ?? min) - min) * pxPerUnit;

  const markerRows = useMemo(
    () => layoutMarkerRows(markers, min, pxPerUnit, svgWidth).rows,
    [markers, min, pxPerUnit, svgWidth]
  );

  const highestLabelRow = Math.max(-1, ...markerRows.values());
  const band = visibleBand({
    height: box.h,
    fullHeight: FULL_H,
    contentTop: Math.max(
      0,
      axisY -
        Math.max(
          20,
          markers.length > 0 ? 48 : 0,
          highestLabelRow >= 0 ? 52 + highestLabelRow * 18 + LABEL_PX : 0,
          ...jumps.map((_, idx) => (40 + (idx % 3) * 15) * 1.5 + 5 + LABEL_PX)
        )
    ),
    contentBottom: axisY + 34,
  });

  const addMarker = (value: number) => {
    const cleanValue = parseFloat(value.toFixed(10));
    const newMarker: NumberLineMarker = {
      id: crypto.randomUUID(),
      value: cleanValue,
      color: WIDGET_PALETTE[markers.length % WIDGET_PALETTE.length],
    };
    updateWidget(widget.id, {
      config: { ...config, markers: [...markers, newMarker] },
    });
  };

  return (
    <WidgetLayout
      contentClassName="flex flex-col flex-1 min-h-0 overflow-visible relative group"
      content={
        <div
          ref={containerRef}
          className="h-full w-full flex flex-col relative rounded-(--window-radius,0px) overflow-hidden"
          style={{ backgroundColor: hexToRgba(cardColor, cardOpacity) }}
        >
          <div className="flex-1 min-h-0 overflow-visible">
            <svg
              width="100%"
              height="100%"
              viewBox={`0 ${band.top} ${svgWidth} ${band.height}`}
              style={{ display: 'block' }}
              role="img"
              aria-label={`Number line from ${min} to ${safeMax}`}
            >
              <defs>
                <marker
                  id={`${markerId}-arrowL`}
                  markerWidth="10"
                  markerHeight="10"
                  refX="0"
                  refY="5"
                  orient="auto"
                >
                  <path d="M10,0 L0,5 L10,10 Z" fill="#1e293b" />
                </marker>
                <marker
                  id={`${markerId}-arrowR`}
                  markerWidth="10"
                  markerHeight="10"
                  refX="10"
                  refY="5"
                  orient="auto"
                >
                  <path d="M0,0 L10,5 L0,10 Z" fill="#1e293b" />
                </marker>
                <marker
                  id={`${markerId}-jumpArrow`}
                  markerWidth="8"
                  markerHeight="8"
                  refX="8"
                  refY="4"
                  orient="auto"
                >
                  <path d="M0,0 L8,4 L0,8 Z" fill="currentColor" />
                </marker>
              </defs>

              {/* Main Axis Line */}
              <line
                x1={showArrows ? 15 : padL}
                y1={axisY}
                x2={showArrows ? svgWidth - 15 : svgWidth - padR}
                y2={axisY}
                stroke="#1e293b"
                strokeWidth={2}
                markerStart={
                  showArrows ? `url(#${markerId}-arrowL)` : undefined
                }
                markerEnd={showArrows ? `url(#${markerId}-arrowR)` : undefined}
              />

              {/* Ticks */}
              {tickValues.map((val, i) => {
                const x = padL + (val - min) * pxPerUnit;
                const isHovered = hoveredTick === i;

                const gapToEnd = lastX - x;
                const showsTick =
                  i === lastTick || (i % tickStride === 0 && gapToEnd >= 4);
                if (!showsTick) return null;
                const showsLabel =
                  i === lastTick ||
                  (i % labelStride === 0 && gapToEnd >= widestTickLabel + 8);
                const hitWidth = Math.min(24, tickPx * tickStride);

                return (
                  <g key={`tick-${i}`}>
                    <line
                      x1={x}
                      y1={axisY - 8}
                      x2={x}
                      y2={axisY + 8}
                      stroke="#1e293b"
                      strokeWidth={1.5}
                    />
                    {showsLabel && (
                      <text
                        x={x}
                        y={axisY + 24}
                        textAnchor="middle"
                        fill={fontColor}
                        className={fontClass}
                        fontWeight="bold"
                        style={{ fontSize: TICK_LABEL_PX }}
                      >
                        {tickLabel(val)}
                      </text>
                    )}

                    {/* Interaction Rect for adding markers quickly */}
                    <rect
                      x={x - hitWidth / 2}
                      y={axisY - 20}
                      width={hitWidth}
                      height={40}
                      fill="transparent"
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredTick(i)}
                      onMouseLeave={() => setHoveredTick(null)}
                      {...tourFieldAttr(
                        'number-line.add-marker',
                        widget.type,
                        String(val)
                      )}
                      onClick={() => addMarker(val)}
                    />
                    {isHovered && (
                      <circle
                        cx={x}
                        cy={axisY}
                        r={12}
                        fill="rgba(59, 130, 246, 0.2)"
                        className="pointer-events-none"
                      />
                    )}
                  </g>
                );
              })}

              {/* Markers */}
              {markers.map((marker) => {
                const x = padL + (marker.value - min) * pxPerUnit;
                if (x < padL || x > svgWidth - padR) return null;

                const row = markerRows.get(marker.id) ?? 0;
                const fit = marker.label
                  ? fitLabel(marker.label, x, 4, svgWidth - 4)
                  : null;

                return (
                  <g key={marker.id} className="pointer-events-none">
                    <line
                      x1={x}
                      y1={axisY}
                      x2={x}
                      y2={axisY - 40}
                      stroke={marker.color}
                      strokeWidth={2}
                      strokeDasharray="4 4"
                    />
                    <circle cx={x} cy={axisY - 40} r={6} fill={marker.color} />
                    {marker.label && fit && (
                      <text
                        x={fit.x}
                        y={Math.max(axisY - 52 - row * 18, LABEL_PX + 4)}
                        textAnchor="middle"
                        fill={marker.color}
                        fontWeight="bold"
                        style={{ fontSize: fit.fontSize }}
                      >
                        {marker.label}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Jumps */}
              {jumps.map((jump, idx) => {
                const startX = padL + (jump.startValue - min) * pxPerUnit;
                const endX = padL + (jump.endValue - min) * pxPerUnit;

                if (
                  Math.min(startX, endX) > svgWidth - padR ||
                  Math.max(startX, endX) < padL
                )
                  return null;

                const isForward = jump.endValue >= jump.startValue;
                const color = isForward ? '#10b981' : '#f43f5e';

                const jumpHeight = 40 + (idx % 3) * 15;
                const midX = (startX + endX) / 2;
                const controlY = axisY - jumpHeight * 2;

                const pathData = `M ${startX} ${axisY} Q ${midX} ${controlY} ${endX} ${axisY}`;

                const jumpFit = jump.label
                  ? fitLabel(jump.label, midX, 4, svgWidth - 4)
                  : null;

                return (
                  <g
                    key={jump.id}
                    className="pointer-events-none"
                    style={{ color }}
                  >
                    <path
                      d={pathData}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={3}
                      markerEnd={`url(#${markerId}-jumpArrow)`}
                    />
                    {jump.label && jumpFit && (
                      <text
                        x={jumpFit.x}
                        y={Math.max(
                          controlY + jumpHeight * 0.5 - 5,
                          jumpFit.fontSize + 6
                        )}
                        textAnchor="middle"
                        fill="currentColor"
                        fontWeight="bold"
                        stroke="white"
                        strokeWidth="4"
                        paintOrder="stroke"
                        style={{ fontSize: jumpFit.fontSize }}
                      >
                        {jump.label}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Helpful tooltip/legend */}
          <div
            className="absolute text-slate-500 pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity"
            style={{
              bottom: 'min(8px, 4cqmin)',
              left: 'min(16px, 8cqmin)',
              fontSize: 'calc(min(12px, 6cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            Click the line to add a marker.
          </div>
        </div>
      }
    />
  );
};
