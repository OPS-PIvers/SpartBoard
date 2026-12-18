// Professional Learning district report (docs/plans/PROFESSIONAL_LEARNING.md L28, L36): hours and required-training completion as counts, by building and position.
import type { PlMember } from './plProgressLogic';
import type { PlTopicCounts } from './plLicensureLogic';

/** The first school year with Professional Learning records. */
export const FIRST_SCHOOL_YEAR = 2026;
/** Minnesota is UTC-5 on July 1. */
const JULY_FIRST_OFFSET_MS = 5 * 3600_000;

/** The school year (by its starting calendar year) a moment falls in; years start July 1. */
export function schoolYearOf(ms: number): number {
  const d = new Date(ms - JULY_FIRST_OFFSET_MS);
  return d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
}

/** When a school year starts and ends, in ms. */
export function schoolYearRange(year: number): { start: number; end: number } {
  return {
    start: Date.UTC(year, 6, 1) + JULY_FIRST_OFFSET_MS,
    end: Date.UTC(year + 1, 6, 1) + JULY_FIRST_OFFSET_MS,
  };
}

export interface PlNamed {
  id: string;
  name: string;
}

export interface PlHoursRow extends PlNamed {
  hours: number;
  completions: number;
  people: number;
}

export interface PlRequiredGroup extends PlNamed {
  assigned: number;
  finished: number;
}

export interface PlRequiredRow {
  id: string;
  title: string;
  kind: 'module' | 'path';
  assigned: number;
  finished: number;
  byBuilding: PlRequiredGroup[];
  byPosition: PlRequiredGroup[];
}

export interface PlDistrictReport {
  schoolYear: number;
  /** A building admin's report covers their own buildings' required training only. */
  scope: 'district' | 'building';
  hours: { total: number; completions: number; people: number };
  byBuilding: PlHoursRow[];
  byPosition: PlHoursRow[];
  required: PlRequiredRow[];
  /** How many staff still need each mandatory topic (L19); the district report only. */
  topics: PlTopicCounts | null;
}

export interface PlRecordFact {
  email: string;
  hours: number;
}

export interface PlRequiredItem {
  id: string;
  title: string;
  kind: 'module' | 'path';
  assigned: ReadonlySet<string>;
  finished: ReadonlySet<string>;
}

/** The empty id groups people with no building or no position. */
export const NONE = '';

const round = (n: number) => Math.round(n * 100) / 100;

/** Sorts named groups, with the no-building or no-position group last. */
const byName = <T extends PlNamed>(rows: T[]) =>
  rows.sort((a, b) =>
    a.id === NONE ? 1 : b.id === NONE ? -1 : a.name.localeCompare(b.name)
  );

/** Hours and required-training completion for one school year, never naming anyone. */
export function districtCounts(input: {
  schoolYear: number;
  members: readonly PlMember[];
  records: readonly PlRecordFact[];
  required: readonly PlRequiredItem[];
  buildingName: (id: string) => string;
  positionName: (id: string) => string;
  /** A building admin's buildings; only their staff and required training count, and no hours. */
  buildings?: ReadonlySet<string>;
}): Omit<PlDistrictReport, 'topics'> {
  const scope = input.buildings;
  const member = new Map(input.members.map((m) => [m.email, m]));
  const buildingsOf = (email: string) => {
    const ids = member.get(email)?.buildingIds ?? [];
    const all = ids.length ? [...new Set(ids)] : [NONE];
    return scope ? all.filter((id) => scope.has(id)) : all;
  };
  const records = scope ? [] : input.records;
  const positionOf = (email: string) => member.get(email)?.positionId || NONE;

  type Tally = { hours: number; completions: number; people: Set<string> };
  const tally = (map: Map<string, Tally>, id: string, r: PlRecordFact) => {
    const t = map.get(id) ?? { hours: 0, completions: 0, people: new Set() };
    t.hours += r.hours;
    t.completions += 1;
    t.people.add(r.email);
    map.set(id, t);
  };
  const buildings = new Map<string, Tally>();
  const positions = new Map<string, Tally>();
  let total = 0;
  const people = new Set<string>();
  for (const r of records) {
    total += r.hours;
    people.add(r.email);
    for (const b of buildingsOf(r.email)) tally(buildings, b, r);
    tally(positions, positionOf(r.email), r);
  }
  const hoursRows = (map: Map<string, Tally>, name: (id: string) => string) =>
    byName(
      [...map].map(([id, t]) => ({
        id,
        name: name(id),
        hours: round(t.hours),
        completions: t.completions,
        people: t.people.size,
      }))
    );

  const required = input.required.flatMap((item): PlRequiredRow[] => {
    const b = new Map<string, PlRequiredGroup>();
    const p = new Map<string, PlRequiredGroup>();
    const add = (
      map: Map<string, PlRequiredGroup>,
      id: string,
      name: (id: string) => string,
      done: boolean
    ) => {
      const g = map.get(id) ?? { id, name: name(id), assigned: 0, finished: 0 };
      g.assigned += 1;
      if (done) g.finished += 1;
      map.set(id, g);
    };
    let finished = 0;
    let assigned = 0;
    for (const email of item.assigned) {
      const inBuildings = buildingsOf(email);
      if (!inBuildings.length) continue;
      assigned += 1;
      const done = item.finished.has(email);
      if (done) finished += 1;
      for (const id of inBuildings) {
        add(b, id, input.buildingName, done);
      }
      add(p, positionOf(email), input.positionName, done);
    }
    if (scope && assigned === 0) return [];
    return [
      {
        id: item.id,
        title: item.title,
        kind: item.kind,
        assigned,
        finished,
        byBuilding: byName([...b.values()]),
        byPosition: byName([...p.values()]),
      },
    ];
  });

  return {
    schoolYear: input.schoolYear,
    scope: scope ? 'building' : 'district',
    hours: {
      total: round(total),
      completions: records.length,
      people: people.size,
    },
    byBuilding: hoursRows(buildings, input.buildingName),
    byPosition: hoursRows(positions, input.positionName),
    required: required.sort((a, b) => a.title.localeCompare(b.title)),
  };
}
