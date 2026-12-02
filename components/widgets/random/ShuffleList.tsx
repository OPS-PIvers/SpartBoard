import React, { useCallback, useRef, useState } from 'react';
import { useDroppable } from '@dnd-kit/core';
import { Layers } from 'lucide-react';
import { StudentChip } from './StudentChip';
import { hexToRgba } from '@/utils/styles';
import {
  SHUFFLE_INDEX_EM,
  SHUFFLE_INDEX_GAP_EM,
  chipMeasurer,
  pickShuffleLayout,
} from './groupChipFit';

const SHUFFLE_LIST_ZONE_ID = 'shuffle-list';

interface ShuffleRowProps {
  name: string;
  index: number;
  locked: boolean;
  onToggleLock: (name: string) => void;
  done: boolean;
  onToggleDone: (name: string) => void;
  fontSize: string;
  /** Position number column width, in em of the number. */
  indexEm: number;
  lines: boolean;
  firstInColumn: boolean;
  cardBackground?: string;
  textColor?: string;
  current?: boolean;
  label?: string;
}

const ShuffleRow: React.FC<ShuffleRowProps> = ({
  name,
  index,
  locked,
  onToggleLock,
  done,
  onToggleDone,
  fontSize,
  indexEm,
  lines,
  firstInColumn,
  cardBackground,
  textColor,
  current = false,
  label,
}) => {
  // Each row is a droppable insertion point. Drop on row N → insert before N.
  const dropId = `shuffle-row:${index}`;
  const { isOver, setNodeRef } = useDroppable({ id: dropId });

  return (
    <div
      ref={setNodeRef}
      aria-current={current ? 'step' : undefined}
      className={`flex items-stretch overflow-hidden min-w-0 min-h-0 transition-colors ${
        isOver
          ? 'rounded-lg ring-2 ring-brand-blue-primary/40'
          : current
            ? 'rounded-lg ring-[3px] ring-brand-red-primary'
            : ''
      }`}
      style={{
        fontSize,
        gap: `${SHUFFLE_INDEX_GAP_EM}em`,
        ...(lines && !firstInColumn
          ? {
              borderTop: `1px solid color-mix(in srgb, ${textColor ?? '#1e293b'} 14%, transparent)`,
            }
          : {}),
      }}
    >
      <span
        className={`font-mono font-black shrink-0 tabular-nums flex items-center justify-end ${lines && textColor ? '' : 'text-slate-400'}`}
        style={{
          fontSize: `max(${SHUFFLE_INDEX_EM}em, 10px)`,
          minWidth: `${indexEm}em`,
          // In Cards the number sits on the window, not the card, so it keeps slate.
          ...(lines && textColor
            ? { color: `color-mix(in srgb, ${textColor} 55%, transparent)` }
            : {}),
        }}
      >
        {index + 1}
      </span>
      <div className="flex-1 min-w-0">
        <StudentChip
          name={name}
          dragId={`chip:${SHUFFLE_LIST_ZONE_ID}:${name}`}
          sourceZoneId={SHUFFLE_LIST_ZONE_ID}
          locked={locked}
          onToggleLock={onToggleLock}
          done={done}
          onToggleDone={onToggleDone}
          variant="row"
          fontSize={fontSize}
          lines={lines}
          cardBackground={cardBackground}
          textColor={textColor}
          label={label}
          centered
          spacer={false}
          alignStart
        />
      </div>
    </div>
  );
};

interface ShuffleListProps {
  names: string[];
  lockedNames: string[];
  onToggleLock: (name: string) => void;
  doneNames: string[];
  onToggleDone: (name: string) => void;
  rowStyle?: 'cards' | 'lines';
  cardColor?: string;
  cardOpacity?: number;
  fontColor?: string;
  /** Window text size multiplier (resolveBaseTextScale). */
  textScale?: number;
  /** The Current name to highlight, when the list is part of a Connection Sequence. */
  currentName?: string | null;
  /** The Display name setting, applied to each chip's text. */
  formatName?: (name: string) => string;
}

export const ShuffleList: React.FC<ShuffleListProps> = ({
  names,
  lockedNames,
  onToggleLock,
  doneNames,
  onToggleDone,
  rowStyle,
  cardColor,
  cardOpacity,
  fontColor,
  textScale = 1,
  currentName = null,
  formatName,
}) => {
  const lines = rowStyle === 'lines';
  const cardBackground =
    cardColor || cardOpacity !== undefined
      ? hexToRgba(cardColor ?? '#ffffff', cardOpacity ?? 1)
      : undefined;
  const lockedSet = React.useMemo(() => new Set(lockedNames), [lockedNames]);
  const doneSet = React.useMemo(() => new Set(doneNames), [doneNames]);
  const { isOver, setNodeRef } = useDroppable({ id: SHUFFLE_LIST_ZONE_ID });

  const observerRef = useRef<ResizeObserver | null>(null);
  const [dims, setDims] = useState({ w: 0, h: 0 });
  const [fontFamily, setFontFamily] = useState('Lexend, sans-serif');

  // Callback ref that wires up the ResizeObserver when the grid element
  // mounts and tears it down when it unmounts. The previous useEffect-with-
  // empty-deps approach only ran ONCE on first mount — and on first mount
  // the empty-state branch returned a different element with no ref, so the
  // observer attached to `null` and never fired. A callback ref handles the
  // node's mount/unmount lifecycle correctly, so dims always update when
  // the grid actually appears (or is resized).
  const setGridRef = useCallback(
    (node: HTMLDivElement | null) => {
      setNodeRef(node);
      if (observerRef.current) {
        observerRef.current.disconnect();
        observerRef.current = null;
      }
      if (node) {
        const obs = new ResizeObserver((entries) => {
          for (const e of entries) {
            const { width, height } = e.contentRect;
            setDims({ w: width, h: height });
          }
          setFontFamily(
            getComputedStyle(node).fontFamily || 'Lexend, sans-serif'
          );
        });
        obs.observe(node);
        observerRef.current = obs;
      }
    },
    [setNodeRef]
  );

  if (names.length === 0) {
    return (
      <div
        ref={setNodeRef}
        className={`flex-1 flex flex-col items-center justify-center italic rounded-xl border border-dashed transition-colors ${
          isOver
            ? 'bg-brand-blue-light/10 border-brand-blue-primary/60 text-brand-blue-dark'
            : 'text-slate-300 border-slate-200/60'
        }`}
        style={{
          padding: 'min(40px, 8cqmin) 0',
          gap: 'min(8px, 2cqmin)',
        }}
      >
        <Layers
          className="opacity-30"
          style={{
            width: 'min(32px, 8cqmin)',
            height: 'min(32px, 8cqmin)',
          }}
        />
        <span
          className="font-bold text-center"
          style={{
            fontSize: 'calc(min(14px, 3.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          Drag students here, or click Randomize
        </span>
      </div>
    );
  }

  // The same name fit as Groups, and the column count that makes names largest.
  const layout = pickShuffleLayout({
    count: names.length,
    width: dims.w,
    height: dims.h,
    names: formatName ? names.map(formatName) : names,
    measure: chipMeasurer(fontFamily),
    lines,
    textScale,
  });
  const { cols, rows } = layout;
  const fontSize = `${layout.fontPx}px`;

  return (
    <div
      ref={setGridRef}
      className={`flex-1 w-full grid overflow-hidden rounded-xl transition-colors ${
        isOver ? 'bg-brand-blue-light/5' : ''
      }`}
      style={{
        gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
        // Rows share the height but stop at a snug size, so capped names don't float in empty cards.
        gridTemplateRows: Number.isFinite(layout.maxRowPx)
          ? `repeat(${rows}, minmax(0, ${layout.maxRowPx}px))`
          : `repeat(${rows}, minmax(0, 1fr))`,
        alignContent: 'start',
        // Column-major flow: 1..rows fill the first column top-to-bottom,
        // then the next column starts at the top. Matches how teachers
        // read a numbered list when scanning a wide widget.
        gridAutoFlow: 'column',
        columnGap: layout.columnGap,
        rowGap: layout.rowGap,
        // At least 3px on every edge so the grid's overflow clip keeps a row's whole ring.
        padding: lines
          ? '3px max(3px, min(8px, 2cqmin))'
          : 'clamp(3px, 1cqmin, 6px) 3px',
        ...(lines ? { backgroundColor: cardBackground ?? '#ffffff' } : {}),
      }}
    >
      {names.map((name, i) => (
        <ShuffleRow
          key={`${name}-${i}`}
          name={name}
          index={i}
          locked={lockedSet.has(name)}
          onToggleLock={onToggleLock}
          done={doneSet.has(name)}
          onToggleDone={onToggleDone}
          fontSize={fontSize}
          indexEm={layout.indexEm}
          lines={lines}
          firstInColumn={i % rows === 0}
          cardBackground={cardBackground}
          textColor={fontColor}
          current={name === currentName}
          label={formatName ? formatName(name) : undefined}
        />
      ))}
    </div>
  );
};
