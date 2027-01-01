import {
  isFixed,
  isOffCanvas,
  widgetRect,
  type PlacedRect,
  type Rect,
  type ScreenShape,
} from '../shared/boardLayout/geometry';
import {
  arrange,
  fitInOpenSpace,
  type ArrangeItem,
  type BoardEdge,
} from '../shared/boardLayout/arrange';
import type { TidyResult } from '../shared/boardLayout/tidy';
import type { LayoutWidget } from '../shared/boardLayout/geometry';

export interface NewPlace {
  main?: boolean;
  across?: BoardEdge;
}

export interface SettleInput {
  widgets: readonly LayoutWidget[];
  added: ReadonlyMap<string, NewPlace>;
  byHand: ReadonlySet<string>;
  everything: boolean;
  mainId?: string;
  screen: ScreenShape;
}

export interface Settled {
  rects: Record<string, PlacedRect>;
  small: string[];
  stretched: string[];
}

export const settle = (input: SettleInput): Settled => {
  const { widgets, added, byHand, everything, mainId, screen } = input;
  const shown = widgets.filter((w) => !isOffCanvas(w));
  const fresh = shown.filter((w) => added.has(w.id));
  const stays = shown.filter(
    (w) => !added.has(w.id) && (isFixed(w) || byHand.has(w.id))
  );
  const others = shown.filter((w) => !fresh.includes(w) && !stays.includes(w));
  const rectsOf = (list: readonly LayoutWidget[]): Rect[] =>
    list.flatMap((w) => widgetRect(w, screen) ?? []);
  const freshItem = (w: LayoutWidget): ArrangeItem => ({
    id: w.id,
    type: w.type,
    ...added.get(w.id),
  });
  const stretched = fresh
    .filter((w) => added.get(w.id)?.across)
    .map((w) => w.id);

  const plain = fresh.every((w) => {
    const place = added.get(w.id);
    return !place?.main && !place?.across;
  });
  if (!everything && plain && others.length > 0) {
    const taken = rectsOf([...stays, ...others]);
    const rects: Record<string, PlacedRect> = {};
    for (const w of fresh) {
      const spot = fitInOpenSpace(freshItem(w), taken, screen);
      if (!spot) break;
      rects[w.id] = spot;
      taken.push(spot);
    }
    if (Object.keys(rects).length === fresh.length)
      return { rects, small: [], stretched };
  }
  const result = arrange(
    [
      ...others.map((w) => ({
        id: w.id,
        type: w.type,
        from: widgetRect(w, screen),
        main: w.id === mainId,
      })),
      ...fresh.map(freshItem),
    ],
    { screen, taken: rectsOf(stays) }
  );
  return { ...result, stretched };
};

export const tidyArranged = (
  widgets: readonly LayoutWidget[],
  screen: ScreenShape
): TidyResult<LayoutWidget> & { small: string[] } => {
  const { rects, small } = settle({
    widgets,
    added: new Map(),
    byHand: new Set(),
    everything: true,
    screen,
  });
  return {
    layoutId: null,
    zones: {},
    unplaced: [],
    small,
    widgets: widgets.map((w) => ({ ...w, ...rects[w.id] })),
  };
};
