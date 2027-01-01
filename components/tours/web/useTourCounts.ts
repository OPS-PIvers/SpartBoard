export interface TourCounts {
  plays: number;
  finished: number;
  linkViews: number;
}

const count = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;

export const parseTourCounts = (data: unknown): TourCounts => {
  const d = (data ?? {}) as Record<string, unknown>;
  return {
    plays: count(d.plays),
    finished: count(d.finished),
    linkViews: count(d.linkViews),
  };
};

export const sumTourCounts = (docs: readonly unknown[]): TourCounts =>
  docs.map(parseTourCounts).reduce(
    (sum, c) => ({
      plays: sum.plays + c.plays,
      finished: sum.finished + c.finished,
      linkViews: sum.linkViews + c.linkViews,
    }),
    { plays: 0, finished: 0, linkViews: 0 }
  );

const plural = (n: number, one: string, many: string) =>
  `${n}\u00a0${n === 1 ? one : many}`.replace(/ /g, '\u00a0');

export const countsText = (c: TourCounts, linkOn: boolean): string =>
  [
    plural(c.plays, 'view', 'views'),
    `${c.finished}\u00a0finished`,
    ...(linkOn || c.linkViews > 0
      ? [plural(c.linkViews, 'link-only view', 'link-only views')]
      : []),
  ].join(' · ');
