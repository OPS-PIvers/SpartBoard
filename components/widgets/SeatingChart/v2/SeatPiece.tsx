import React from 'react';
import type { FurnitureItem } from '@/types';
import { seatCapacity } from './roomModel';
import {
  bleedLayout,
  bleedPhoto,
  GUTTER,
  SEAT_RADIUS,
  SEAT_PAD,
  labelPx,
  pieceLabel,
  piecePad,
  textSpace,
  occupantLayout,
  type SeatOccupant,
} from './seatText';

const PAD = SEAT_PAD * 2;

const initials = (o: SeatOccupant) =>
  `${o.first.charAt(0)}${o.last.charAt(0)}`.toUpperCase() || '?';

const surface = (type: FurnitureItem['type']): string => {
  switch (type) {
    case 'table-rect':
      return 'bg-white border border-slate-300 rounded-xl shadow-sm';
    case 'table-round':
    case 'beanbag':
      return 'bg-white border border-slate-300 rounded-full shadow-sm';
    case 'table-kidney':
    case 'table-trapezoid':
      return '';
    case 'couch':
      return 'bg-white border border-slate-300 border-t-[12px] border-t-slate-300 rounded-xl shadow-sm';
    case 'computer':
      return 'bg-slate-50 border border-slate-300 rounded-md shadow-sm';
    case 'rug':
      return 'bg-slate-100/70 border-2 border-dashed border-slate-300 rounded-2xl';
    case 'teacher-desk':
      return 'bg-slate-200 border border-slate-400 rounded-lg shadow-sm';
    case 'bookshelf':
    case 'cubbies':
    case 'cabinet':
    case 'counter':
      return 'bg-slate-200 border border-slate-400 rounded-md';
    case 'sink':
      return 'bg-sky-50 border border-sky-300 rounded-lg';
    case 'board':
      return 'bg-slate-700 border border-slate-800 rounded-sm';
    case 'door':
      return 'bg-amber-50 border border-amber-400 rounded-sm';
    case 'window':
      return 'bg-sky-100 border border-sky-300 rounded-sm';
    default:
      return 'bg-white border border-slate-300 rounded-lg shadow-sm';
  }
};

/** A kidney table: a bean with the hollow on its front edge, where the teacher sits. */
export const KIDNEY_PATH =
  'M30 8C62 0 76 30 100 30S138 0 170 8C202 18 202 100 160 105C120 110 80 110 40 105C-2 100-2 18 30 8Z';

/** A trapezoid table: the long edge at the bottom, the short edge at the top. */
export const TRAPEZOID_PATH = 'M3 87L197 87L148 3L52 3Z';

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
  /** At a shared seat: the one student Pick random landed on. */
  pickedStudentId?: string | null;
  onOccupantPointerDown?: (e: React.PointerEvent, studentId: string) => void;
  onOccupantDragStart?: (e: React.DragEvent, studentId: string) => void;
  onPiecePointerDown?: (e: React.PointerEvent) => void;
  className?: string;
  /** One name size for every name-only seat in the chart. */
  nameCap?: { single: number; shared: number; photo: number };
}

/** One piece of furniture with its students, drawn in room units. */
export const SeatPiece: React.FC<SeatPieceProps> = ({
  item,
  occupants,
  showPhotos,
  tone,
  activeStudentId,
  pickedStudentId,
  onOccupantPointerDown,
  onOccupantDragStart,
  onPiecePointerDown,
  className = '',
  nameCap,
}) => {
  const { w: innerW, h: innerH, turn } = textSpace(item);
  const ring =
    tone === 'selected'
      ? 'ring-2 ring-brand-blue-primary ring-offset-2'
      : tone === 'target'
        ? 'ring-2 ring-brand-blue-light ring-offset-2'
        : tone === 'highlight'
          ? 'ring-4 ring-amber-400 ring-offset-2'
          : '';
  const label = pieceLabel(item);
  const pad = piecePad(item);
  const single = occupants.length === 1;
  // One student with a photo at a one-person desk: the photo fills the seat and the name sits on a bar.
  const bleed =
    single &&
    showPhotos &&
    !!occupants[0].photoUrl &&
    (item.type === 'desk' || item.type === 'computer');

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
      >
        {item.type === 'table-kidney' && (
          <svg
            className="absolute inset-0 w-full h-full overflow-visible drop-shadow-sm"
            viewBox="0 0 200 110"
            preserveAspectRatio="none"
          >
            <path
              d={KIDNEY_PATH}
              fill="white"
              stroke="rgb(203 213 225)"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        )}
        {item.type === 'table-trapezoid' && (
          <svg
            className="absolute inset-0 w-full h-full overflow-visible drop-shadow-sm"
            viewBox="0 0 200 90"
            preserveAspectRatio="none"
          >
            <path
              d={TRAPEZOID_PATH}
              fill="white"
              stroke="rgb(203 213 225)"
              strokeWidth={1}
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        )}
      </div>
      <div
        className="absolute flex items-center justify-center overflow-hidden"
        style={{
          width: innerW,
          height: innerH,
          left: (item.width - innerW) / 2,
          top: (item.height - innerH) / 2,
          transform: turn ? `rotate(${turn}deg)` : undefined,
          padding: bleed ? GUTTER : pad,
        }}
      >
        {bleed ? (
          <BleedOccupant
            occupant={occupants[0]}
            w={innerW - GUTTER * 2}
            h={innerH - GUTTER * 2}
            cap={nameCap?.photo}
            active={activeStudentId === occupants[0].id}
            onPointerDown={onOccupantPointerDown}
            onDragStart={onOccupantDragStart}
          />
        ) : occupants.length === 0 ? (
          label ? (
            <span
              className={`font-bold text-center leading-tight ${item.type === 'board' ? 'text-white' : 'text-slate-500'}`}
              style={{
                fontSize: labelPx(label, innerW - pad * 2, innerH - pad * 2),
              }}
            >
              {label}
            </span>
          ) : (
            <ChairMarks
              count={seatCapacity(item)}
              w={innerW - pad * 2}
              h={innerH - pad * 2}
            />
          )
        ) : single ? (
          <OccupantBlock
            occupant={occupants[0]}
            w={innerW - PAD}
            h={innerH - PAD}
            showPhotos={showPhotos}
            cap={nameCap?.single}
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
                  cap={nameCap?.shared}
                  active={activeStudentId === o.id}
                  picked={pickedStudentId === o.id}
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

/** Faint chair marks on an empty shared seat, so the room shows how many sit there. */
const ChairMarks: React.FC<{ count: number; w: number; h: number }> = ({
  count,
  w,
  h,
}) => {
  if (count < 2) return null;
  const cols = Math.min(count, Math.max(1, Math.ceil(count / 2)));
  const rows = Math.ceil(count / cols);
  const size = Math.max(
    6,
    Math.min(22, (w - (cols - 1) * 6) / cols, (h - (rows - 1) * 6) / rows)
  );
  return (
    <div
      aria-hidden="true"
      className="flex flex-wrap items-center justify-center content-center"
      style={{ gap: 6, maxWidth: cols * (size + 6) }}
    >
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          className="rounded-[30%] border-2 border-slate-300 bg-slate-50"
          style={{ width: size, height: size }}
        />
      ))}
    </div>
  );
};

const BleedOccupant: React.FC<{
  occupant: SeatOccupant;
  w: number;
  h: number;
  cap?: number;
  active: boolean;
  onPointerDown?: (e: React.PointerEvent, studentId: string) => void;
  onDragStart?: (e: React.DragEvent, studentId: string) => void;
}> = ({ occupant, w, h, cap, active, onPointerDown, onDragStart }) => {
  const { firstPx, lastPx, barPad, oneLine, barH } = bleedLayout(
    occupant,
    w,
    h,
    cap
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
  cap?: number;
  active: boolean;
  picked?: boolean;
  onPointerDown?: (e: React.PointerEvent, studentId: string) => void;
  onDragStart?: (e: React.DragEvent, studentId: string) => void;
}> = ({
  occupant,
  w,
  h,
  showPhotos,
  compact,
  cap,
  active,
  picked,
  onPointerDown,
  onDragStart,
}) => {
  const { firstPx, lastPx, avatar, row } = occupantLayout(
    occupant,
    w,
    h,
    !!compact,
    showPhotos,
    cap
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
        picked
          ? 'relative z-10 bg-amber-100 ring-4 ring-amber-400'
          : active
            ? 'bg-brand-blue-lighter ring-2 ring-brand-blue-primary'
            : ''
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
