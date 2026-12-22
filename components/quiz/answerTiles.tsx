import React from 'react';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import {
  ANSWER_TILE_WIDTH,
  AnswerImageZoomButton,
  AnswerLabel,
} from './AnswerImage';
import { SIDE_BANK_PANEL } from './structuredLayout';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

export const BANK_ID = '__bank__';

interface DraggableChipProps {
  id: string;
  label: string;
  image?: string;
  selected: boolean;
  disabled?: boolean;
  onTap: (byKeyboard: boolean) => void;
  ariaLabel?: string;
  light?: boolean;
  placed?: boolean;
  pictureOnly?: boolean;
  className?: string;
  anchor?: TourAnchorAttrs;
}

export const DraggableChip: React.FC<DraggableChipProps> = ({
  id,
  label,
  image,
  selected,
  disabled,
  onTap,
  ariaLabel,
  light,
  placed,
  pictureOnly = false,
  className = '',
  anchor,
}) => {
  const { attributes, listeners, setNodeRef, transform, isDragging } =
    useDraggable({ id, disabled });
  const tile = Boolean(image) && !placed;
  const style: React.CSSProperties = transform
    ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` }
    : {};
  const chip = (
    <button
      // no-tour-anchor: anchor comes from the caller
      {...anchor}
      type="button"
      ref={setNodeRef}
      data-chip={id}
      onClick={(e) => {
        e.preventDefault();
        if (!disabled) onTap(e.detail === 0);
      }}
      style={style}
      className={`min-h-[44px] rounded-xl text-sm font-bold border-2 select-none touch-none transition-colors ${tile ? `${ANSWER_TILE_WIDTH} flex flex-col p-2` : placed && image ? 'flex-1 p-2 text-left' : 'px-3 py-2'} ${
        isDragging
          ? 'opacity-40'
          : selected
            ? light
              ? 'bg-brand-blue-primary border-brand-blue-light text-white shadow-xs ring-2 ring-brand-blue-light/40'
              : 'bg-brand-blue-light border-brand-blue-lighter text-white shadow-lg ring-2 ring-brand-blue-lighter'
            : light
              ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50 hover:border-brand-blue-light/60'
              : 'bg-slate-700 border-slate-600 text-white hover:bg-slate-600 hover:border-brand-blue-lighter/60'
      } ${disabled ? 'cursor-default opacity-60' : 'cursor-grab active:cursor-grabbing'} ${className}`}
      {...listeners}
      {...attributes}
      aria-pressed={selected}
      aria-label={ariaLabel ?? label}
      title={label}
    >
      <AnswerLabel
        label={label}
        image={image}
        layout={tile ? 'tile' : 'compact'}
        pictureOnly={pictureOnly}
      />
    </button>
  );
  if (!image) return chip;
  if (placed)
    return (
      <span className="flex flex-1 items-center gap-1">
        {chip}
        <AnswerImageZoomButton
          src={image}
          label={label}
          className={isDragging ? 'invisible' : ''}
        />
      </span>
    );
  return (
    <span className="relative inline-flex">
      {chip}
      <AnswerImageZoomButton
        src={image}
        label={label}
        className={`absolute right-3 top-3 ${isDragging ? 'invisible' : ''}`}
      />
    </span>
  );
};

export const BankDropZone: React.FC<{
  children: React.ReactNode;
  light?: boolean;
  side?: boolean;
}> = ({ children, light, side }) => {
  const { isOver, setNodeRef } = useDroppable({ id: BANK_ID });
  return (
    <div
      ref={setNodeRef}
      className={`p-3 rounded-2xl border-2 border-dashed transition-colors ${side ? SIDE_BANK_PANEL : ''} ${
        isOver
          ? light
            ? 'border-brand-blue-light bg-brand-blue-lighter'
            : 'border-brand-blue-lighter bg-brand-blue-light/20'
          : light
            ? 'border-slate-300 bg-slate-50'
            : 'border-slate-700 bg-slate-900/40'
      }`}
    >
      {children}
    </div>
  );
};
