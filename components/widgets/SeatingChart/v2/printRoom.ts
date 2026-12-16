import type { FurnitureItem, RoomFrontSide } from '@/types';
import { escapeHtml, type PrintableDocument } from '@/utils/printHtmlDocument';
import { chartBox, stretchChart, stretchFor, type RoomSize } from './roomModel';
import {
  bleedLayout,
  bleedPhoto,
  fitLine,
  SEAT_RADIUS,
  GUTTER,
  SEAT_PAD,
  occupantLayout,
  PIECE_LABEL,
  type SeatOccupant,
} from './seatText';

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
  frontSide?: RoomFrontSide;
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
  const { firstPx, lastPx, avatar, row } = occupantLayout(
    o,
    w,
    h,
    compact,
    showPhotos
  );
  const initials = `${o.first.charAt(0)}${o.last.charAt(0)}`.toUpperCase();
  const photo = !avatar
    ? ''
    : o.photoUrl
      ? `<img src="${escapeHtml(o.photoUrl)}" alt="" style="width:${avatar}px;height:${avatar}px;flex-shrink:0;border-radius:${(avatar * 0.16).toFixed(1)}px;object-fit:cover;object-position:top;border:1px solid #cbd5e1" />`
      : `<div style="width:${avatar}px;height:${avatar}px;flex-shrink:0;border-radius:${(avatar * 0.16).toFixed(1)}px;background:#f1f5f9;border:1px solid #cbd5e1;color:#64748b;font-weight:700;font-size:${(avatar * 0.38).toFixed(1)}px;display:flex;align-items:center;justify-content:center">${escapeHtml(initials)}</div>`;
  const align = row ? 'left' : 'center';
  const first = `<div style="font-weight:700;color:#0f172a;line-height:1.15;text-align:${align};max-width:100%;overflow-wrap:anywhere;font-size:${firstPx.toFixed(1)}px">${escapeHtml(o.first)}</div>`;
  const last = !lastPx
    ? ''
    : `<div style="font-weight:600;color:#475569;line-height:1.15;text-align:${align};max-width:100%;overflow-wrap:anywhere;font-size:${lastPx.toFixed(1)}px">${escapeHtml(o.last)}</div>`;
  const names = `<div style="display:flex;flex-direction:column;gap:2px;min-width:0;${row ? 'flex:1;align-items:flex-start' : 'max-width:100%;align-items:center'}">${first}${last}</div>`;
  return `<div style="width:${w}px;max-height:${h}px;display:flex;flex-direction:${row ? 'row' : 'column'};align-items:center;justify-content:center;gap:3px;overflow:hidden">${photo}${names}</div>`;
};

const bleedHtml = (o: SeatOccupant, w: number, h: number): string => {
  const { firstPx, lastPx, barPad, oneLine, barH } = bleedLayout(o, w, h);
  const photo = bleedPhoto(h, barH);
  const last = lastPx
    ? `<div style="font-weight:600;color:#334155;line-height:1.15;overflow-wrap:anywhere;font-size:${lastPx.toFixed(1)}px">${escapeHtml(o.last)}</div>`
    : '';
  return `<div style="position:relative;width:${w}px;height:${h}px;overflow:hidden;border-radius:${SEAT_RADIUS}px;border:1.5px solid #475569;box-sizing:border-box;background:#fff"><img src="${escapeHtml(o.photoUrl ?? '')}" alt="" style="position:absolute;left:0;top:0;width:100%;height:${photo.height.toFixed(1)}px;object-fit:cover;object-position:50% 20%" /><div style="position:absolute;left:0;right:0;top:${photo.fadeTop.toFixed(1)}px;height:${(photo.fade + 1).toFixed(1)}px;background:linear-gradient(to bottom, rgba(255,255,255,0), #fff)"></div><div style="position:absolute;left:0;right:0;bottom:0;text-align:center;padding:${barPad}px ${barPad + 1}px;display:flex;${oneLine ? 'flex-direction:row;flex-wrap:wrap;justify-content:center;align-items:baseline;column-gap:0.3em' : 'flex-direction:column;align-items:center;row-gap:1px'}"><div style="font-weight:700;color:#0f172a;line-height:1.15;overflow-wrap:anywhere;font-size:${firstPx.toFixed(1)}px">${escapeHtml(o.first)}</div>${last}</div></div>`;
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
  const pad = SEAT_PAD * 2;
  let inner = '';
  const bleed =
    occupants.length === 1 &&
    showPhotos &&
    !!occupants[0].photoUrl &&
    (f.type === 'desk' || f.type === 'table-rect');
  if (bleed) {
    inner = bleedHtml(occupants[0], iw - GUTTER * 2, ih - GUTTER * 2);
  } else if (occupants.length === 1) {
    inner = occupantHtml(occupants[0], iw - pad, ih - pad, showPhotos, false);
  } else if (occupants.length > 1) {
    const cols = Math.ceil(Math.sqrt(occupants.length));
    const rows = Math.ceil(occupants.length / cols);
    inner = `<div style="display:flex;flex-wrap:wrap;align-content:center;justify-content:center;gap:4px;width:100%;height:100%">${occupants
      .map((o) =>
        occupantHtml(
          o,
          (iw - pad) / cols - 4,
          (ih - pad) / rows - 4,
          showPhotos,
          true
        )
      )
      .join('')}</div>`;
  } else if (label) {
    inner = `<div style="font-weight:700;color:#475569;font-size:${fitLine(label, iw - pad, 15).toFixed(1)}px">${escapeHtml(label)}</div>`;
  }
  const rot = f.rotation ? `transform:rotate(${f.rotation}deg);` : '';
  const unrot = f.rotation ? `transform:rotate(${-f.rotation}deg);` : '';
  return `<div style="position:absolute;left:${f.x}px;top:${f.y}px;width:${f.width}px;height:${f.height}px;${rot}"><div style="position:absolute;inset:${GUTTER}px;${surface[f.type]}box-sizing:border-box"></div><div style="position:absolute;left:${(f.width - iw) / 2}px;top:${(f.height - ih) / 2}px;width:${iw}px;height:${ih}px;${unrot}display:flex;align-items:center;justify-content:center;padding:${bleed ? GUTTER : SEAT_PAD}px;box-sizing:border-box;overflow:hidden">${inner}</div></div>`;
};

/** One letter page per class: the room scaled to fit, with photos, names and labels. */
export const buildRoomPrint = (job: RoomPrintJob): PrintableDocument => {
  // Only the furniture and a small margin are printed, so seats come out as big as they can.
  const side = job.frontSide ?? 'top';
  const cropped = chartBox(job.furniture, job.room, side);
  const landscape = cropped.w >= cropped.h;
  const area = landscape ? AREA_MM.landscape : AREA_MM.portrait;
  // A side marker takes width instead of height.
  const fill =
    side === 'left' || side === 'right'
      ? { w: area.w - 8, h: area.h + 6 }
      : area;
  const { ax, ay } = stretchFor(cropped, fill);
  const { furniture, box } = stretchChart(job.furniture, cropped, ax, ay);
  const scaleMm = Math.min(fill.w / box.w, fill.h / box.h);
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
        .join(' · ');
      const pieces = furniture
        .map((f) =>
          pieceHtml(f, page.occupantsBySeat.get(f.id) ?? [], job.showPhotos)
        )
        .join('');
      return `<section class="sheet">
        <header>
          <div class="titles"><h1>${escapeHtml(details || job.title)}</h1>${details ? `<div class="sub">${escapeHtml(job.title)}</div>` : ''}</div>
          <div class="date">${escapeHtml(date)}</div>
        </header>
        <div class="chart front-${side}">
          <div class="front">Front of room</div>
          <div class="frame" style="width:${(box.w * k).toFixed(2)}px;height:${(box.h * k).toFixed(2)}px">
            <div class="room" style="transform:scale(${k.toFixed(5)}) translate(${-box.x}px,${-box.y}px)">${pieces}</div>
          </div>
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
    .chart { display: flex; align-items: center; justify-content: center; gap: 2mm; margin-top: 2.5mm; }
    .front-top { flex-direction: column; }
    .front-bottom { flex-direction: column-reverse; }
    .front-left { flex-direction: row; }
    .front-right { flex-direction: row-reverse; }
    .front { font-size: 8pt; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: #475569; text-align: center; border-color: #94a3b8; border-style: solid; border-width: 0; }
    .front-top .front { width: 60mm; border-bottom-width: 1mm; padding-bottom: 0.8mm; }
    .front-bottom .front { width: 60mm; border-top-width: 1mm; padding-top: 0.8mm; }
    .front-left .front, .front-right .front { writing-mode: vertical-rl; height: 60mm; }
    .front-left .front { transform: rotate(180deg); border-left-width: 1mm; padding-left: 0.8mm; }
    .front-right .front { border-left-width: 1mm; padding-left: 0.8mm; }
    .frame { position: relative; flex-shrink: 0; overflow: hidden; border: 0.3mm solid #cbd5e1; border-radius: 2mm; }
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
