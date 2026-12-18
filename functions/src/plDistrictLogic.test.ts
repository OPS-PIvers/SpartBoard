import { describe, expect, it } from 'vitest';
import {
  districtCounts,
  schoolYearOf,
  schoolYearRange,
} from './plDistrictLogic';

describe('school years', () => {
  it('start on July 1 in Minnesota', () => {
    expect(schoolYearOf(Date.UTC(2026, 6, 1, 6))).toBe(2026);
    expect(schoolYearOf(Date.UTC(2026, 6, 1, 4))).toBe(2025);
    expect(schoolYearOf(Date.UTC(2027, 2, 1))).toBe(2026);
    const { start, end } = schoolYearRange(2026);
    expect(schoolYearOf(start)).toBe(2026);
    expect(schoolYearOf(end - 1)).toBe(2026);
    expect(schoolYearOf(end)).toBe(2027);
  });
});

describe('district counts', () => {
  const members = [
    { email: 'a@x.org', positionId: 'teacher', buildingIds: ['oms'] },
    { email: 'b@x.org', positionId: 'teacher', buildingIds: ['oms', 'ohs'] },
    { email: 'c@x.org', positionId: 'para', buildingIds: [] },
  ];
  const names: Record<string, string> = {
    oms: 'Middle',
    ohs: 'High',
    teacher: 'Teacher',
    para: 'Para',
    '': 'None',
  };
  const input = {
    schoolYear: 2026,
    members,
    records: [
      { email: 'a@x.org', hours: 1.5 },
      { email: 'a@x.org', hours: 2 },
      { email: 'b@x.org', hours: 1 },
      { email: 'gone@x.org', hours: 3 },
    ],
    required: [
      {
        id: 'm1',
        title: 'Mandated reporter',
        kind: 'module' as const,
        assigned: new Set(['a@x.org', 'b@x.org', 'c@x.org']),
        finished: new Set(['a@x.org', 'z@x.org']),
      },
    ],
    buildingName: (id: string) => names[id],
    positionName: (id: string) => names[id],
  };
  const report = districtCounts(input);

  it('sums hours by building and position, counting someone in each of their buildings', () => {
    expect(report.hours).toEqual({ total: 7.5, completions: 4, people: 3 });
    expect(report.byBuilding).toEqual([
      { id: 'ohs', name: 'High', hours: 1, completions: 1, people: 1 },
      { id: 'oms', name: 'Middle', hours: 4.5, completions: 3, people: 2 },
      { id: '', name: 'None', hours: 3, completions: 1, people: 1 },
    ]);
    expect(report.byPosition.map((r) => [r.name, r.hours])).toEqual([
      ['Teacher', 4.5],
      ['None', 3],
    ]);
  });

  it('counts required completion only among the people assigned', () => {
    const [row] = report.required;
    expect(row).toMatchObject({ assigned: 3, finished: 1 });
    expect(row.byBuilding).toEqual([
      { id: 'ohs', name: 'High', assigned: 1, finished: 0 },
      { id: 'oms', name: 'Middle', assigned: 2, finished: 1 },
      { id: '', name: 'None', assigned: 1, finished: 0 },
    ]);
    expect(row.byPosition).toEqual([
      { id: 'para', name: 'Para', assigned: 1, finished: 0 },
      { id: 'teacher', name: 'Teacher', assigned: 2, finished: 1 },
    ]);
  });

  it('limits a building admin to their own buildings, with no hours', () => {
    const own = districtCounts({ ...input, buildings: new Set(['ohs']) });
    expect(own.scope).toBe('building');
    expect(report.scope).toBe('district');
    expect(own.hours).toEqual({ total: 0, completions: 0, people: 0 });
    expect(own.byBuilding).toEqual([]);
    expect(own.required).toEqual([
      expect.objectContaining({
        assigned: 1,
        finished: 0,
        byBuilding: [{ id: 'ohs', name: 'High', assigned: 1, finished: 0 }],
        byPosition: [
          { id: 'teacher', name: 'Teacher', assigned: 1, finished: 0 },
        ],
      }),
    ]);
    expect(
      districtCounts({ ...input, buildings: new Set(['elem']) }).required
    ).toEqual([]);
  });
});
