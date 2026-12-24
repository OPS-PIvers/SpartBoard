import React from 'react';
import { Check, Lock } from 'lucide-react';
import { useDraggable } from '@dnd-kit/core';
import { chipViewTransitionName } from '@/utils/viewTransition';
import { tourTypeAttr } from '@/config/tourAnchors';

interface StudentChipProps {
  name: string;
  dragId: string;
  sourceZoneId: string;
  locked: boolean;
  onToggleLock: (name: string) => void;
  done?: boolean;
  onToggleDone?: (name: string) => void;
  variant?: 'row' | 'pill';
  fontSize?: string;
  isDragOverlay?: boolean;
  lines?: boolean;
  cardBackground?: string;
  textColor?: string;
  label?: string;
  centered?: boolean;
  spacer?: boolean;
  alignStart?: boolean;
}

export const StudentChip: React.FC<StudentChipProps> = ({
  name,
  dragId,
  sourceZoneId,
  locked,
  onToggleLock,
  done = false,
  onToggleDone,
  variant = 'row',
  fontSize,
  isDragOverlay,
  lines = false,
  cardBackground,
  textColor,
  label,
  centered = false,
  spacer = true,
  alignStart = false,
}) => {
  const shown = label ?? name;
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    isDragging,
  } = useDraggable({
    id: dragId,
    data: { name, sourceZoneId },
  });
  const setRefs = (node: HTMLDivElement | null) => {
    setNodeRef(node);
    setActivatorNodeRef(node);
  };

  const isRow = variant === 'row';

  const style: React.CSSProperties = {
    fontSize:
      fontSize ??
      (isRow
        ? 'calc(clamp(11px, 5cqmin, 20px) * var(--widget-text-scale, 1))'
        : 'calc(min(13px, 3.2cqmin) * var(--widget-text-scale, 1))'),
    gap: centered ? '0.3em' : isRow ? '0.5em' : 'min(5px, 1.2cqmin)',
    padding: centered
      ? '0.3em 0.4em'
      : isRow
        ? '0.3em 0.75em'
        : 'min(4px, 1cqmin) min(10px, 2cqmin)',
    transform: transform
      ? `translate3d(${transform.x}px, ${transform.y}px, 0)`
      : undefined,
    touchAction: 'none',
    viewTransitionName: chipViewTransitionName(name),
    ...(textColor && (!locked || (isRow && lines)) ? { color: textColor } : {}),
    ...(cardBackground && !locked && !lines
      ? { backgroundColor: cardBackground }
      : {}),
  };

  const flat = isRow && lines;
  const baseClasses = locked
    ? flat
      ? 'bg-brand-blue-light/20 text-brand-blue-dark'
      : 'bg-brand-blue-light/20 border border-brand-blue-primary/40 text-brand-blue-dark'
    : flat
      ? 'text-slate-800'
      : 'bg-white border border-slate-200 text-slate-800';

  const dragClasses = isDragging
    ? 'opacity-40 grayscale cursor-grabbing'
    : 'cursor-grab';

  const layoutClasses = isRow
    ? 'flex w-full h-full items-center justify-between'
    : 'inline-flex items-center';

  return (
    <div
      ref={setRefs}
      style={style}
      className={`group/chip ${layoutClasses} rounded-lg ${flat ? '' : 'shadow-xs'} font-semibold leading-snug overflow-hidden min-w-0 transition-colors ${baseClasses} ${
        isDragOverlay ? 'shadow-lg ring-2 ring-brand-blue-primary/40' : ''
      } ${dragClasses}`}
      {...listeners}
      {...attributes}
    >
      {isRow && centered && spacer && (
        <span
          aria-hidden="true"
          className="shrink-0"
          style={{ width: '1.2em' }}
        />
      )}
      <span
        className={`${
          isRow && centered
            ? `min-w-0 flex-1 ${alignStart ? 'text-left' : 'text-center'} line-clamp-2 [overflow-wrap:anywhere]`
            : isRow
              ? 'truncate min-w-0 flex-1'
              : 'truncate min-w-0'
        } ${done ? 'line-through opacity-60' : ''}`}
        style={isRow && centered ? { lineHeight: 1.15 } : undefined}
      >
        {shown}
      </span>
      {/* Lock toggle. Always visible (touch + projector friendly). When
          unlocked it's a faint outline; when locked it's brand-blue and
          obvious from across the room. No hover-revealed actions. */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onToggleLock(name);
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
        }}
        className={`shrink-0 rounded-full transition-colors flex items-center justify-center ${
          locked
            ? 'text-brand-blue-primary opacity-100'
            : `${textColor ? '' : 'text-slate-400'} opacity-60 hover:opacity-100`
        }`}
        style={{
          padding: centered ? '0.1em' : '0.15em',
        }}
        {...tourTypeAttr('random.chip-lock', 'random')}
        aria-label={locked ? `Unlock ${shown}` : `Lock ${shown}`}
        title={
          locked
            ? `Unlock ${shown} (will move on Randomize)`
            : `Lock ${shown} in place`
        }
      >
        <Lock
          style={{
            width: isRow ? '1em' : 'min(13px, 3.2cqmin)',
            height: isRow ? '1em' : 'min(13px, 3.2cqmin)',
          }}
        />
      </button>
      {/* Done toggle — only rendered when the parent wires onToggleDone
          (currently just Shuffle mode). When done, the chip's name is
          struck through and the button fills emerald to make the state
          glanceable from across the classroom. */}
      {onToggleDone && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleDone(name);
          }}
          onPointerDown={(e) => e.stopPropagation()}
          className={`shrink-0 rounded-full transition-colors flex items-center justify-center ${
            done
              ? 'bg-emerald-700 text-white opacity-100'
              : `${textColor ? '' : 'text-slate-400'} opacity-60 hover:opacity-100`
          }`}
          style={{
            padding: centered ? '0.1em' : '0.15em',
          }}
          {...tourTypeAttr('random.chip-done', 'random')}
          aria-label={
            done ? `Mark ${shown} as not done` : `Mark ${shown} as done`
          }
          title={
            done
              ? `${shown} is done — tap to undo`
              : `Mark ${shown} as done (strikes their name through)`
          }
        >
          <Check
            style={{
              width: isRow ? '1em' : 'min(13px, 3.2cqmin)',
              height: isRow ? '1em' : 'min(13px, 3.2cqmin)',
            }}
          />
        </button>
      )}
    </div>
  );
};
