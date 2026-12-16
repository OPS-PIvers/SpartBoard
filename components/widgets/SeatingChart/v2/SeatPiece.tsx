import React from 'react';
import type { FurnitureItem } from '@/types';
import {
  bleedLayout,
  bleedPhoto,
  GUTTER,
  SEAT_RADIUS,
  PIECE_LABEL,
  SEAT_PAD,
  fitLine,
  occupantLayout,
  type SeatOccupant,
} from './seatText';

const PAD = SEAT_PAD * 2;

const initials = (o: SeatOccupant) =>
  `${o.first.charAt(0)}${o.last.charAt(0)}`.toUpperCase() || '?';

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
      className="object-cover object-top shrink-0 bg-slate-100 ring-1 ring-slate-200"
      style={{ width: size, height: size, borderRadius: size * 0.16 }}
    />
  ) : (
    <span
      aria-hidden="true"
      className="shrink-0 bg-slate-100 text-slate-500 font-bold flex items-center justify-center ring-1 ring-slate-200"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.38,
        borderRadius: size * 0.16,
      }}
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
  // One student with a photo on a straight-edged piece: the photo fills the seat and the name sits on a bar.
  const bleed =
    single &&
    showPhotos &&
    !!occupants[0].photoUrl &&
    (item.type === 'desk' || item.type === 'table-rect');

  return (
    <div
      data-seat-id={item.id}
      onPointerDown={onPiecePointerDown}
      className={`absolute ${tone ? 'z-10' : ''} ${className}`}
      style={{
        left: item.x,
        top: item.y,
        width: item.width,
        height: item.height,
        transform: item.rotation ? `rotate(${item.rotation}deg)` : undefined,
      }}
    >
      <div
        aria-hidden="true"
        className={`absolute ${surface(item.type)} ${ring} transition-shadow duration-150`}
        style={{ inset: GUTTER }}
      />
      <div
        className="absolute flex items-center justify-center overflow-hidden"
        style={{
          width: innerW,
          height: innerH,
          left: (item.width - innerW) / 2,
          top: (item.height - innerH) / 2,
          transform: item.rotation ? `rotate(${-item.rotation}deg)` : undefined,
          padding: bleed ? GUTTER : SEAT_PAD,
        }}
      >
        {bleed ? (
          <BleedOccupant
            occupant={occupants[0]}
            w={innerW - GUTTER * 2}
            h={innerH - GUTTER * 2}
            active={activeStudentId === occupants[0].id}
            onPointerDown={onOccupantPointerDown}
            onDragStart={onOccupantDragStart}
          />
        ) : occupants.length === 0 ? (
          label ? (
            <span
              className="font-bold text-slate-500 text-center leading-tight"
              style={{ fontSize: fitLine(label, innerW - PAD, 15) }}
            >
              {label}
            </span>
          ) : null
        ) : single ? (
          <OccupantBlock
            occupant={occupants[0]}
            w={innerW - PAD}
            h={innerH - PAD}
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
                  w={(innerW - PAD) / cols - 4}
                  h={(innerH - PAD) / rows - 4}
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

const BleedOccupant: React.FC<{
  occupant: SeatOccupant;
  w: number;
  h: number;
  active: boolean;
  onPointerDown?: (e: React.PointerEvent, studentId: string) => void;
  onDragStart?: (e: React.DragEvent, studentId: string) => void;
}> = ({ occupant, w, h, active, onPointerDown, onDragStart }) => {
  const { firstPx, lastPx, barPad, oneLine, barH } = bleedLayout(
    occupant,
    w,
    h
  );
  const photo = bleedPhoto(h, barH);
  return (
    <div
      data-seat-student={occupant.id}
      draggable={!!onDragStart}
      onDragStart={onDragStart ? (e) => onDragStart(e, occupant.id) : undefined}
      onPointerDown={
        onPointerDown ? (e) => onPointerDown(e, occupant.id) : undefined
      }
      className={`relative overflow-hidden bg-white ${
        active ? 'ring-2 ring-brand-blue-primary' : 'ring-1 ring-slate-300'
      } ${onPointerDown ? 'cursor-pointer' : ''}`}
      style={{ width: w, height: h, borderRadius: SEAT_RADIUS }}
    >
      <img
        src={occupant.photoUrl}
        alt=""
        draggable={false}
        className="absolute left-0 right-0 top-0 w-full object-cover"
        style={{
          height: photo.height,
          objectPosition: '50% 20%',
        }}
      />
      <div
        aria-hidden="true"
        className="absolute left-0 right-0 bg-linear-to-b from-white/0 to-white"
        style={{ top: photo.fadeTop, height: photo.fade + 1 }}
      />
      <div
        className={`absolute left-0 right-0 bottom-0 flex ${oneLine ? 'flex-row flex-wrap justify-center items-baseline' : 'flex-col items-center'} text-center`}
        style={{
          padding: `${barPad}px ${barPad + 1}px`,
          columnGap: '0.3em',
          rowGap: 1,
        }}
      >
        <span
          className="font-bold text-slate-900 leading-[1.15] max-w-full [overflow-wrap:anywhere]"
          style={{ fontSize: firstPx }}
        >
          {occupant.first}
        </span>
        {lastPx > 0 && (
          <span
            className="font-semibold text-slate-700 leading-[1.15] max-w-full [overflow-wrap:anywhere]"
            style={{ fontSize: lastPx }}
          >
            {occupant.last}
          </span>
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
}> = ({
  occupant,
  w,
  h,
  showPhotos,
  compact,
  active,
  onPointerDown,
  onDragStart,
}) => {
  const { firstPx, lastPx, avatar, row } = occupantLayout(
    occupant,
    w,
    h,
    !!compact,
    showPhotos
  );
  return (
    <div
      data-seat-student={occupant.id}
      draggable={!!onDragStart}
      onDragStart={onDragStart ? (e) => onDragStart(e, occupant.id) : undefined}
      onPointerDown={
        onPointerDown ? (e) => onPointerDown(e, occupant.id) : undefined
      }
      className={`flex ${row ? 'flex-row' : 'flex-col'} items-center justify-center min-w-0 rounded-md ${
        active ? 'bg-brand-blue-lighter ring-2 ring-brand-blue-primary' : ''
      } ${onPointerDown ? 'cursor-pointer' : ''}`}
      style={{ width: w, maxHeight: h, gap: 3, overflow: 'hidden' }}
    >
      {avatar > 0 && <Avatar occupant={occupant} size={avatar} />}
      <div
        className={`flex flex-col min-w-0 ${row ? 'flex-1 items-start text-left' : 'items-center text-center max-w-full'}`}
        style={{ gap: 2 }}
      >
        <span
          className="font-bold text-slate-900 leading-[1.15] max-w-full [overflow-wrap:anywhere]"
          style={{ fontSize: firstPx }}
        >
          {occupant.first}
        </span>
        {lastPx > 0 && (
          <span
            className="font-semibold text-slate-600 leading-[1.15] max-w-full [overflow-wrap:anywhere]"
            style={{ fontSize: lastPx }}
          >
            {occupant.last}
          </span>
        )}
      </div>
    </div>
  );
};
