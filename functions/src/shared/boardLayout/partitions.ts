export type Partition =
  | { kind: 'leaf'; index: number }
  | { kind: 'row' | 'column'; parts: Partition[] };

type Direction = 'row' | 'column';

const other = (kind: Direction): Direction =>
  kind === 'row' ? 'column' : 'row';

const everySplit = new Map<string, Partition[]>();

const nested = (from: number, to: number, kind: Direction): Partition[] => {
  if (to - from === 1) return [{ kind: 'leaf', index: from }];
  const key = `${from}-${to}-${kind}`;
  const known = everySplit.get(key);
  if (known) return known;
  const tails = (start: number): Partition[][] =>
    start === to
      ? [[]]
      : Array.from({ length: to - start }, (_, i) => start + i + 1).flatMap(
          (end) =>
            start === from && end === to
              ? []
              : nested(start, end, other(kind)).flatMap((head) =>
                  tails(end).map((rest) => [head, ...rest])
                )
        );
  const all = tails(from).map((parts): Partition => ({ kind, parts }));
  everySplit.set(key, all);
  return all;
};

const evenGroups = (
  from: number,
  to: number,
  groups: number,
  kind: Direction
): Partition => {
  const count = to - from;
  const line = (start: number, end: number): Partition =>
    end - start === 1
      ? { kind: 'leaf', index: start }
      : {
          kind: other(kind),
          parts: Array.from({ length: end - start }, (_, i) => ({
            kind: 'leaf',
            index: start + i,
          })),
        };
  const edges = Array.from(
    { length: groups + 1 },
    (_, g) => from + Math.round((g * count) / groups)
  );
  const parts = edges.slice(1).map((end, g) => line(edges[g], end));
  return parts.length === 1 ? parts[0] : { kind, parts };
};

const grids = (from: number, to: number): Partition[] =>
  Array.from({ length: to - from }, (_, i) => i + 1).flatMap((groups) => [
    evenGroups(from, to, groups, 'row'),
    evenGroups(from, to, groups, 'column'),
  ]);

const MOST_NESTED = 6;

const bigGrids = (n: number): Partition[] => {
  const first: Partition = { kind: 'leaf', index: 0 };
  const beside = grids(1, n).flatMap((rest): Partition[] => [
    { kind: 'row', parts: [first, rest] },
    { kind: 'column', parts: [first, rest] },
  ]);
  return [...grids(0, n), ...beside];
};

export const partitions = (n: number): Partition[] => {
  if (n <= 1) return nested(0, 1, 'row');
  if (n > MOST_NESTED) return bigGrids(n);
  return [...nested(0, n, 'row'), ...nested(0, n, 'column')];
};

const MOST_SHUFFLED = 5;

export const orderings = (
  n: number,
  starts: readonly (readonly number[])[]
): number[][] => {
  if (n > MOST_SHUFFLED) {
    const seen = new Map<string, number[]>();
    for (const start of starts)
      for (const order of [start, [...start].reverse()])
        for (let first = 0; first < n; first++) {
          const lead = [
            order[first],
            ...order.slice(0, first),
            ...order.slice(first + 1),
          ];
          seen.set(lead.join(), lead);
          const last = [...lead.slice(1), lead[0]];
          seen.set(last.join(), last);
        }
    return [...seen.values()];
  }
  const grow = (rest: number[]): number[][] =>
    rest.length === 0
      ? [[]]
      : rest.flatMap((pick) =>
          grow(rest.filter((i) => i !== pick)).map((tail) => [pick, ...tail])
        );
  return grow(Array.from({ length: n }, (_, i) => i));
};
