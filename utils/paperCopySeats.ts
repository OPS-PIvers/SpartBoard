import type { PaperBatch } from '@/types';

export const paperSeatKey = (rosterId: string, studentId: string): string =>
  `${rosterId}:${studentId}`;

export function paperCopySeatKeys(
  batches: readonly Pick<PaperBatch, 'seats'>[]
): Set<string> {
  const keys = new Set<string>();
  for (const b of batches)
    for (const seat of Object.values(b.seats ?? {}))
      if (seat?.rosterId && seat.studentId)
        keys.add(paperSeatKey(seat.rosterId, seat.studentId));
  return keys;
}
