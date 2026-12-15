import type { FurnitureItem } from '@/types';
import { escapeHtml, type PrintableDocument } from '@/utils/printHtmlDocument';
import type { RoomSize } from './roomModel';
import { fitLine, PIECE_LABEL, type SeatOccupant } from './seatText';

const PX_PER_MM = 96 / 25.4;
const MARGIN_MM = { vertical: 9, horizontal: 10 };
// Letter less margins, the header and the front marker, with a little to spare so it never spills.
const AREA_MM = {
  landscape: { w: 256, h: 168 },
  portrait: { w: 192, h: 222 },
};

export interface RoomPrintPage {
  /** The class period, or the custom list's name. */
  className?: string;
  planName?: string;
  occupantsBySeat: Map<string, SeatOccupant[]>;
}

export interface RoomPrintJob {
  title: string;
  date: Date;
  room: RoomSize;
  furniture: FurnitureItem[];
  showPhotos: boolean;
  pages: RoomPrintPage[];
}

const surface: Record<FurnitureItem['type'], string> = {
  desk: 'background:#fff;border:1.5px solid #475569;border-radius:8px;',
  'table-rect':
    'background:#fff;border:1.5px solid #475569;border-radius:12px;',
  'table-round':
    'background:#fff;border:1.5px solid #475569;border-radius:50%;',
  rug: 'background:#f8fafc;border:2px dashed #94a3b8;border-radius:16px;',
  'teacher-desk':
    'background:#e2e8f0;border:1.5px solid #475569;border-radius:8px;',
};

const occupantHtml = (
  o: SeatOccupant,
  w: number,
  h: number,
  showPhotos: boolean,
  compact: boolean
): string => {
  const lines = compact ? 1 : 2;
  const avatar = showPhotos
    ? Math.max(12, Math.min(w * 0.62, h - lines * 15 - 4))
    : 0;
  const initials = `${o.first.charAt(0)}${o.last.charAt(0)}`.toUpperCase();
  const photo = !showPhotos
    ? ''
    : o.photoUrl
      ? `<img src="${escapeHtml(o.photoUrl)}" alt="" style="width:${avatar}px;height:${avatar}px;border-radius:50%;object-fit:cover;border:1px solid #cbd5e1" />`
      : `<div style="width:${avatar}px;height:${avatar}px;border-radius:50%;background:#f1f5f9;border:1px solid #cbd5e1;color:#64748b;font-weight:700;font-size:${(avatar * 0.38).toFixed(1)}px;display:flex;align-items:center;justify-content:center">${escapeHtml(initials)}</div>`;
  const first = `<div style="font-weight:700;color:#0f172a;line-height:1;text-align:center;max-width:100%;overflow-wrap:anywhere;font-size:${fitLine(o.first, w, compact ? 12 : 16).toFixed(1)}px">${escapeHtml(o.first)}</div>`;
  const last =
    compact || !o.last
      ? ''
      : `<div style="font-weight:500;color:#475569;line-height:1;text-align:center;max-width:100%;overflow-wrap:anywhere;font-size:${fitLine(o.last, w, 12).toFixed(1)}px">${escapeHtml(o.last)}</div>`;
  return `<div style="width:${w}px;max-height:${h}px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px">${photo}${first}${last}</div>`;
};

const pieceHtml = (
  f: FurnitureItem,
  occupants: SeatOccupant[],
  showPhotos: boolean
): string => {
  const quarter = Math.round(((f.rotation % 180) + 180) % 180) === 90;
  const iw = quarter ? f.height : f.width;
  const ih = quarter ? f.width : f.height;
  const label = f.label ?? PIECE_LABEL[f.type];
  let inner = '';
  if (occupants.length === 1) {
    inner = occupantHtml(occupants[0], iw - 8, ih - 8, showPhotos, false);
  } else if (occupants.length > 1) {
    const cols = Math.ceil(Math.sqrt(occupants.length));
    const rows = Math.ceil(occupants.length / cols);
    inner = `<div style="display:flex;flex-wrap:wrap;align-content:center;justify-content:center;gap:4px;width:100%;height:100%">${occupants
      .map((o) =>
        occupantHtml(
          o,
          (iw - 8) / cols - 4,
          (ih - 8) / rows - 4,
          showPhotos,
          true
        )
      )
      .join('')}</div>`;
  } else if (label) {
    inner = `<div style="font-weight:700;color:#475569;font-size:${fitLine(label, iw - 8, 15).toFixed(1)}px">${escapeHtml(label)}</div>`;
  }
  const rot = f.rotation ? `transform:rotate(${f.rotation}deg);` : '';
  const unrot = f.rotation ? `transform:rotate(${-f.rotation}deg);` : '';
  return `<div style="position:absolute;left:${f.x}px;top:${f.y}px;width:${f.width}px;height:${f.height}px;${surface[f.type]}${rot}box-sizing:border-box"><div style="position:absolute;left:${(f.width - iw) / 2}px;top:${(f.height - ih) / 2}px;width:${iw}px;height:${ih}px;${unrot}display:flex;align-items:center;justify-content:center;padding:4px;box-sizing:border-box;overflow:hidden">${inner}</div></div>`;
};

/** One letter page per class: the room scaled to fit, with photos, names and labels. */
export const buildRoomPrint = (job: RoomPrintJob): PrintableDocument => {
  const landscape = job.room.w >= job.room.h;
  const area = landscape ? AREA_MM.landscape : AREA_MM.portrait;
  const scaleMm = Math.min(area.w / job.room.w, area.h / job.room.h);
  const k = scaleMm * PX_PER_MM;
  const date = job.date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const sheets = job.pages
    .map((page) => {
      const details = [page.className, page.planName]
        .filter((v): v is string => !!v)
        .map(escapeHtml)
        .join(' &middot; ');
      const pieces = job.furniture
        .map((f) =>
          pieceHtml(f, page.occupantsBySeat.get(f.id) ?? [], job.showPhotos)
        )
        .join('');
      return `<section class="sheet">
        <header>
          <div class="titles"><h1>${escapeHtml(details || job.title)}</h1>${details ? `<div class="sub">${escapeHtml(job.title)}</div>` : ''}</div>
          <div class="date">${escapeHtml(date)}</div>
        </header>
        <div class="front">Front of room</div>
        <div class="frame" style="width:${(job.room.w * k).toFixed(2)}px;height:${(job.room.h * k).toFixed(2)}px">
          <div class="room" style="width:${job.room.w}px;height:${job.room.h}px;transform:scale(${k.toFixed(5)})">${pieces}</div>
        </div>
      </section>`;
    })
    .join('');

  const styles = `
    @page { size: letter ${landscape ? 'landscape' : 'portrait'}; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Lexend, Roboto, Arial, sans-serif; color: #0f172a; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .sheet { break-after: page; page-break-after: always; break-inside: avoid; }
    .sheet:last-child { break-after: auto; page-break-after: auto; }
    header { display: flex; justify-content: space-between; align-items: flex-end; gap: 6mm; border-bottom: 0.3mm solid #cbd5e1; padding-bottom: 2mm; }
    .titles { min-width: 0; }
    h1 { font-size: 15pt; margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sub { font-size: 9.5pt; color: #475569; margin-top: 0.5mm; }
    .date { font-size: 9.5pt; color: #475569; white-space: nowrap; }
    .front { margin: 2.5mm auto 2mm; width: 60mm; text-align: center; font-size: 8pt; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: #475569; border-bottom: 1mm solid #94a3b8; padding-bottom: 0.8mm; }
    .frame { position: relative; margin: 0 auto; overflow: hidden; border: 0.3mm solid #cbd5e1; border-radius: 2mm; }
    .room { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
  `;

  return {
    title: job.title,
    styles,
    body: sheets,
    awaitImages: true,
    marginMm: MARGIN_MM,
  };
};
