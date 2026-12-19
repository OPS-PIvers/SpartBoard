import { MARKER_CELL_COUNT } from './paperSheetLayout';

const MAGIC = 0xb2;

const MAGIC_BITS = 8;
const BATCH_TAG_BITS = 20;
const SEAT_BITS = 10;
const PAGE_BITS = 6;
const FLAG_BITS = 2;
const RESERVED_BITS = 6;
const CRC_BITS = 8;

const DATA_BITS =
  MAGIC_BITS +
  BATCH_TAG_BITS +
  SEAT_BITS +
  PAGE_BITS +
  FLAG_BITS +
  RESERVED_BITS;

const TOTAL_BITS = DATA_BITS + CRC_BITS;

export const MAX_SEAT = (1 << SEAT_BITS) - 1;
export const MAX_PAGE = (1 << PAGE_BITS) - 1;
export const RESOURCE_PAGE = MAX_PAGE;
export const MAX_SHEET_PAGE = MAX_PAGE - 1;
export const BATCH_TAG_MASK = (1 << BATCH_TAG_BITS) - 1;

const FLAG_KEY_SHEET = 0b01;
const FLAG_PAGE_MAP = 0b10;

export interface PaperMarkerPayload {
  batchTag: number;
  seat: number;
  page: number;
  isKeySheet: boolean;
  readByMap?: true;
}

export function paperBatchTag(batchId: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < batchId.length; i += 1) {
    hash ^= batchId.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return ((hash >>> BATCH_TAG_BITS) ^ hash) & BATCH_TAG_MASK;
}

function pushBits(bits: boolean[], value: number, width: number): void {
  for (let i = width - 1; i >= 0; i -= 1) {
    bits.push(((value >>> i) & 1) === 1);
  }
}

function readBits(bits: readonly boolean[], at: number, width: number): number {
  let value = 0;
  for (let i = 0; i < width; i += 1) {
    value = (value << 1) | (bits[at + i] ? 1 : 0);
  }
  return value >>> 0;
}

function crc8(bits: readonly boolean[]): number {
  let crc = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let b = 0; b < 8; b += 1) {
      byte = (byte << 1) | (i + b < bits.length && bits[i + b] ? 1 : 0);
    }
    crc ^= byte;
    for (let b = 0; b < 8; b += 1) {
      crc = crc & 0x80 ? ((crc << 1) ^ 0x07) & 0xff : (crc << 1) & 0xff;
    }
  }
  return crc;
}

export function encodePaperMarker(payload: PaperMarkerPayload): boolean[] {
  if (
    !Number.isInteger(payload.seat) ||
    payload.seat < 1 ||
    payload.seat > MAX_SEAT
  ) {
    throw new RangeError(`seat ${payload.seat} out of range`);
  }
  if (
    !Number.isInteger(payload.page) ||
    payload.page < 1 ||
    payload.page > MAX_PAGE
  ) {
    throw new RangeError(`page ${payload.page} out of range`);
  }
  const bits: boolean[] = [];
  pushBits(bits, MAGIC, MAGIC_BITS);
  pushBits(bits, payload.batchTag & BATCH_TAG_MASK, BATCH_TAG_BITS);
  pushBits(bits, payload.seat, SEAT_BITS);
  pushBits(bits, payload.page, PAGE_BITS);
  pushBits(
    bits,
    (payload.isKeySheet ? FLAG_KEY_SHEET : 0) |
      (payload.readByMap ? FLAG_PAGE_MAP : 0),
    FLAG_BITS
  );
  pushBits(bits, 0, RESERVED_BITS);
  pushBits(bits, crc8(bits), CRC_BITS);
  return bits;
}

function decodeOriented(bits: readonly boolean[]): PaperMarkerPayload | null {
  if (readBits(bits, 0, MAGIC_BITS) !== MAGIC) return null;
  const expected = crc8(bits.slice(0, DATA_BITS));
  if (readBits(bits, DATA_BITS, CRC_BITS) !== expected) return null;
  let at = MAGIC_BITS;
  const batchTag = readBits(bits, at, BATCH_TAG_BITS);
  at += BATCH_TAG_BITS;
  const seat = readBits(bits, at, SEAT_BITS);
  at += SEAT_BITS;
  const page = readBits(bits, at, PAGE_BITS);
  at += PAGE_BITS;
  const flags = readBits(bits, at, FLAG_BITS);
  if (seat < 1 || page < 1) return null;
  return {
    batchTag,
    seat,
    page,
    isKeySheet: (flags & FLAG_KEY_SHEET) !== 0,
    ...((flags & FLAG_PAGE_MAP) !== 0 ? { readByMap: true as const } : {}),
  };
}

export function decodePaperMarker(
  cells: readonly boolean[]
): PaperMarkerPayload | null {
  if (cells.length !== MARKER_CELL_COUNT) return null;
  return decodeOriented(cells) ?? decodeOriented([...cells].reverse());
}

export function markerFitsGrid(): boolean {
  return TOTAL_BITS === MARKER_CELL_COUNT;
}
