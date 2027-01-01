import {
  contentArea,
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
  openSpaces,
  type ArrangeItem,
  type BoardEdge,
} from '../shared/boardLayout/arrange';
import { tidy, type TidyResult } from '../shared/boardLayout/tidy';
import type { LayoutWidget } from '../shared/boardLayout/geometry';

export const MOST_ARRANGED = 20;

export const isDecoration = (widget: { type?: string }): boolean =>
  widget.type === 'sticker';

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
  noRoom: boolean;
}

export const settle = (input: SettleInput): Settled => {
  const { widgets, added, byHand, everything, mainId, screen } = input;
  const shown = widgets.filter((w) => !isOffCanvas(w) && !isDecoration(w));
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
      return { rects, small: [], stretched, noRoom: false };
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
  if (!result.noRoom) return { ...result, stretched };
  return {
    noRoom: true,
    stretched,
    small: fresh.map((w) => w.id),
    rects: Object.fromEntries(fresh.map((w) => [w.id, result.rects[w.id]])),
  };
};

const hasRoomAround = (
  widgets: readonly LayoutWidget[],
  screen: ScreenShape
): boolean => {
  const fixed = widgets.filter(
    (w) => isFixed(w) && !isOffCanvas(w) && !isDecoration(w)
  );
  return (
    openSpaces(
      fixed.flatMap((w) => widgetRect(w, screen) ?? []),
      contentArea(screen)
    ).length > 0
  );
};

export const tidyArranged = (
  widgets: readonly LayoutWidget[],
  screen: ScreenShape
): TidyResult<LayoutWidget> & { small: string[] } => {
  if (widgets.length > MOST_ARRANGED || !hasRoomAround(widgets, screen)) {
    const plain = tidy(
      widgets.filter((w) => !isDecoration(w)),
      screen
    );
    const moved: Record<string, PlacedRect> = Object.fromEntries(
      plain.widgets.map((w) => [w.id, w])
    );
    return {
      ...plain,
      small: [],
      widgets: widgets.map((w) => ({ ...w, ...moved[w.id] })),
    };
  }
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
