import type { TeamCardId } from '@/types';
import type {
  TeamCardRegistry,
  TeamCardSpan,
} from '@/components/plc/teams/types';

export const SPAN_COLUMNS: Record<TeamCardSpan, number> = {
  full: 6,
  twoThirds: 4,
  half: 3,
  third: 2,
};

export function landingCardIds(cards: readonly TeamCardId[]): TeamCardId[] {
  return cards.includes('hero') ? [...cards] : ['hero', ...cards];
}

export function packCardRows<T>(
  ids: readonly T[],
  columns: (id: T) => number
): T[][] {
  const rows: T[][] = [];
  let row: T[] = [];
  let used = 0;
  for (const id of ids) {
    const cols = columns(id);
    if (row.length && used + cols > 6) {
      rows.push(row);
      row = [];
      used = 0;
    }
    row.push(id);
    used += cols;
  }
  if (row.length) rows.push(row);
  return rows;
}

export function packLandingRows(
  cards: readonly TeamCardId[],
  registry: TeamCardRegistry
): TeamCardId[][] {
  return packCardRows(landingCardIds(cards), (id) =>
    id === 'hero' ? 6 : SPAN_COLUMNS[registry[id].span]
  );
}
