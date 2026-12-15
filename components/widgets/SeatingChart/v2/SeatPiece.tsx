import React from 'react';
import type { FurnitureItem } from '@/types';

export interface SeatOccupant {
  id: string;
  first: string;
  last: string;
  photoKey: string;
  photoUrl?: string;
}

/** Font size in room units that keeps one line of text inside `width`. */
export const fitLine = (text: string, width: number, max: number, min = 6) => {
  const whole = width / (Math.max(1, text.length) * 0.6);
  if (whole >= min) return Math.min(max, whole);
  // Too long for one line: size for the longest part and let it wrap at spaces and hyphens.
  const part = Math.max(1, ...text.split(/[\s-]+/).map((p) => p.length + 1));
  return Math.max(min, Math.min(max, width / (part * 0.6)));
};

const initials = (o: SeatOccupant) =>
  `${o.first.charAt(0)}${o.last.charAt(0)}`.toUpperCase() || '?';

export const PIECE_LABEL: Record<FurnitureItem['type'], string> = {
  desk: '',
  'table-rect': '',
  'table-round': '',
  rug: 'Rug',
  'teacher-desk': 'Teacher',
};

const surface = (type: FurnitureItem['type']): string => {
  switch (type) {
    case 'desk':
      return 'bg-white border border-slate-300 rounded-lg shadow-sm';
    case 'table-rect':
      return 'bg-white border border-slate-300 rounded-xl shadow-sm';
    case 'table-round':
      return 'bg-white border border-slate-300 rounded-full shadow-sm';
    case 'rug':
      return 'bg-slate-100/70 border-2 border-dashed border-slate-300 rounded-2xl';
    case 'teacher-desk':
      return 'bg-slate-200 border border-slate-400 rounded-lg shadow-sm';
  }
};

export const Avatar: React.FC<{
  occupant: SeatOccupant;
  size: number;
}> = ({ occupant, size }) =>
  occupant.photoUrl ? (
    <img
      src={occupant.photoUrl}
      alt=""
      draggable={false}
      className="rounded-full object-cover shrink-0 bg-slate-100 ring-1 ring-slate-200"
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      aria-hidden="true"
      className="rounded-full shrink-0 bg-slate-100 text-slate-500 font-bold flex items-center justify-center ring-1 ring-slate-200"
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      {initials(occupant)}
    </span>
  );

interface SeatPieceProps {
  item: FurnitureItem;
  occupants: SeatOccupant[];
  showPhotos: boolean;
  /** Ring for a selected piece or the picked student's seat. */
  tone?: 'selected' | 'target' | 'highlight' | null;
  activeStudentId?: string | null;
  onOccupantPointerDown?: (e: React.PointerEvent, studentId: string) => void;
  onOccupantDragStart?: (e: React.DragEvent, studentId: string) => void;
  onPiecePointerDown?: (e: React.PointerEvent) => void;
  className?: string;
}

/** One piece of furniture with its students, drawn in room units. */
export const SeatPiece: React.FC<SeatPieceProps> = ({
  item,
  occupants,
  showPhotos,
  tone,
  activeStudentId,
  onOccupantPointerDown,
  onOccupantDragStart,
  onPiecePointerDown,
  className = '',
}) => {
  const quarter = Math.round(((item.rotation % 180) + 180) % 180) === 90;
  // Text stays upright, so a quarter-turned piece swaps the space it has.
  const innerW = quarter ? item.height : item.width;
  const innerH = quarter ? item.width : item.height;
  const ring =
    tone === 'selected'
      ? 'ring-2 ring-brand-blue-primary ring-offset-2'
      : tone === 'target'
        ? 'ring-2 ring-brand-blue-light ring-offset-2'
        : tone === 'highlight'
          ? 'ring-4 ring-amber-400 ring-offset-2'
          : '';
  const label = item.label ?? PIECE_LABEL[item.type];
  const single = occupants.length === 1;

  return (
    <div
      data-seat-id={item.id}
      onPointerDown={onPiecePointerDown}
      className={`absolute ${surface(item.type)} ${ring} transition-shadow duration-150 ${className}`}
      style={{
        left: item.x,
        top: item.y,
        width: item.width,
        height: item.height,
        transform: item.rotation ? `rotate(${item.rotation}deg)` : undefined,
      }}
    >
      <div
        className="absolute flex items-center justify-center overflow-hidden"
        style={{
          width: innerW,
          height: innerH,
          left: (item.width - innerW) / 2,
          top: (item.height - innerH) / 2,
          transform: item.rotation ? `rotate(${-item.rotation}deg)` : undefined,
          padding: 4,
        }}
      >
        {occupants.length === 0 ? (
          label ? (
            <span
              className="font-bold text-slate-500 text-center leading-tight"
              style={{ fontSize: fitLine(label, innerW - 8, 15) }}
            >
              {label}
            </span>
          ) : null
        ) : single ? (
          <OccupantBlock
            occupant={occupants[0]}
            w={innerW - 8}
            h={innerH - 8}
            showPhotos={showPhotos}
            active={activeStudentId === occupants[0].id}
            onPointerDown={onOccupantPointerDown}
            onDragStart={onOccupantDragStart}
          />
        ) : (
          <div className="flex flex-wrap items-center justify-center content-center gap-1 w-full h-full">
            {occupants.map((o) => {
              const cols = Math.ceil(Math.sqrt(occupants.length));
              const rows = Math.ceil(occupants.length / cols);
              return (
                <OccupantBlock
                  key={o.id}
                  occupant={o}
                  w={(innerW - 8) / cols - 4}
                  h={(innerH - 8) / rows - 4}
                  showPhotos={showPhotos}
                  compact
                  active={activeStudentId === o.id}
                  onPointerDown={onOccupantPointerDown}
                  onDragStart={onOccupantDragStart}
                />
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

const OccupantBlock: React.FC<{
  occupant: SeatOccupant;
  w: number;
  h: number;
  showPhotos: boolean;
  compact?: boolean;
  active: boolean;
  onPointerDown?: (e: React.PointerEvent, studentId: string) => void;
  onDragStart?: (e: React.DragEvent, studentId: string) => void;
}> = ({ occupant, w, h, showPhotos, compact, active, onPointerDown, onDragStart }) => {
  const nameLines = compact ? 1 : 2;
  const avatar = showPhotos
    ? Math.max(12, Math.min(w * 0.62, h - nameLines * 15 - 4))
    : 0;
  const firstPx = fitLine(occupant.first, w, compact ? 12 : 16);
  const lastPx = fitLine(occupant.last, w, 12);
  return (
    <div
      data-seat-student={occupant.id}
      draggable={!!onDragStart}
      onDragStart={onDragStart ? (e) => onDragStart(e, occupant.id) : undefined}
      onPointerDown={onPointerDown ? (e) => onPointerDown(e, occupant.id) : undefined}
      className={`flex flex-col items-center justify-center min-w-0 rounded-md ${
        active ? 'bg-brand-blue-lighter ring-2 ring-brand-blue-primary' : ''
      } ${onPointerDown ? 'cursor-pointer' : ''}`}
      style={{ width: w, maxHeight: h, gap: 2, padding: 1 }}
    >
      {showPhotos && <Avatar occupant={occupant} size={avatar} />}
      <span
        className="font-bold text-slate-800 leading-none text-center max-w-full [overflow-wrap:anywhere]"
        style={{ fontSize: firstPx }}
      >
        {occupant.first}
      </span>
      {!compact && occupant.last && (
        <span
          className="font-medium text-slate-500 leading-none text-center max-w-full [overflow-wrap:anywhere]"
          style={{ fontSize: lastPx }}
        >
          {occupant.last}
        </span>
      )}
    </div>
  );
};
