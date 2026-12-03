interface Ordered {
  id: string;
  order?: number;
}

/** Order for a new item: past every existing one, so a deletion never leaves two items tied. */
export const nextLibraryOrder = (items: readonly Ordered[]): number =>
  items.reduce((max, item, i) => Math.max(max, item.order ?? i), -1) + 1;

/** Order writes that move items[index] above its neighbour; any tie renumbers the whole list so the swap sticks. */
export const moveUpPatches = (
  items: readonly Ordered[],
  index: number
): { id: string; order: number }[] => {
  const moving = items[index];
  const above = items[index - 1];
  if (!moving || !above) return [];
  const movingOrder = moving.order ?? index;
  const aboveOrder = above.order ?? index - 1;
  const orders = items.map((item, i) => item.order ?? i);
  if (new Set(orders).size === orders.length)
    return [
      { id: moving.id, order: aboveOrder },
      { id: above.id, order: movingOrder },
    ];
  const next = [...items];
  next[index - 1] = moving;
  next[index] = above;
  return next.map((item, i) => ({ id: item.id, order: i }));
};
