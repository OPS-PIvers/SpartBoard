import { seededPermutation } from '@/utils/quizShuffle';

export function orderFromSaved(
  items: readonly string[],
  saved: string | null
): number[] | null {
  if (!saved) return null;
  const parts = saved.split('|');
  if (parts.length !== items.length) return null;
  const used = new Set<number>();
  const order: number[] = [];
  for (const part of parts) {
    const idx = items.findIndex((item, j) => item === part && !used.has(j));
    if (idx < 0) return null;
    used.add(idx);
    order.push(idx);
  }
  return order;
}

export function startingOrder(
  items: readonly string[],
  saved: string | null,
  seed: string
): number[] {
  const fromSaved = orderFromSaved(items, saved);
  if (fromSaved) return fromSaved;
  const order = seededPermutation(items.length, `${seed}:list`);
  const solved = order.every((v, i) => items[v] === items[i]);
  return solved && order.length > 1 ? [...order.slice(1), order[0]] : order;
}
