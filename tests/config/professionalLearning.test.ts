import { describe, expect, it } from 'vitest';
import {
  newPositionId,
  parseLearningConfig,
  parsePositionsCsv,
  positionByName,
  roleEntryOf,
  staffEmailOf,
  studentWorkHomeHref,
  tabWarningsOn,
} from '@/config/professionalLearning';

const positions = [
  { id: 'teacher', name: 'Teacher' },
  { id: 'para', name: 'Para' },
  { id: 'office', name: 'Office Staff' },
];

describe('studentWorkHomeHref', () => {
  it('sends staff to Professional Learning and students to their assignments', () => {
    const folded = { plModuleId: 'staff-quiz-s1', plPartId: 'activity' };
    expect(studentWorkHomeHref({ audience: 'staff', ...folded })).toBe(
      '/learning'
    );
    expect(studentWorkHomeHref({ audience: 'staff' })).toBe('/learning');
    expect(
      studentWorkHomeHref({
        audience: 'staff',
        plModuleId: 'm1',
        plPartId: 'p1',
      })
    ).toBe('/learning?module=m1&part=p1');
    expect(studentWorkHomeHref({})).toBe('/my-assignments');
  });
});

describe('tabWarningsOn', () => {
  it('stays off in a module, and follows the setting everywhere else', () => {
    expect(tabWarningsOn({ plModuleId: 'm1', plPartId: 'p1' }, undefined)).toBe(
      false
    );
    expect(tabWarningsOn({ plModuleId: 'm1', plPartId: 'p1' }, true)).toBe(
      false
    );
    const folded = { plModuleId: 'staff-quiz-s1', plPartId: 'activity' };
    expect(tabWarningsOn(folded, undefined)).toBe(true);
    expect(tabWarningsOn(folded, false)).toBe(false);
    expect(tabWarningsOn({}, undefined)).toBe(true);
    expect(tabWarningsOn({}, false)).toBe(false);
  });
});

describe('parseLearningConfig', () => {
  it('drops malformed and duplicate positions and blank tags', () => {
    expect(
      parseLearningConfig({
        positions: [
          { id: 'para', name: ' Para ' },
          { id: 'para', name: 'Again' },
          { id: '', name: 'No id' },
          { name: 'No id either' },
          'junk',
        ],
        tags: ['SEL', ' ', 'SEL', 3],
      })
    ).toEqual({ positions: [{ id: 'para', name: 'Para' }], tags: ['SEL'] });
  });

  it('reads a missing doc as empty', () => {
    expect(parseLearningConfig(undefined)).toEqual({
      positions: [],
      tags: [],
    });
  });
});

describe('newPositionId', () => {
  it('makes a readable id that no other position has', () => {
    expect(newPositionId('Office Staff', [])).toBe('office-staff');
    expect(newPositionId('Para', ['para', 'para-2'])).toBe('para-3');
    expect(newPositionId('!!!', [])).toBe('position');
  });
});

describe('positionByName', () => {
  it('matches ignoring case and spacing', () => {
    expect(positionByName(positions, '  office   staff ')?.id).toBe('office');
    expect(positionByName(positions, 'Coach')).toBeUndefined();
  });
});

describe('staffEmailOf and roleEntryOf', () => {
  it('takes only district addresses', () => {
    expect(staffEmailOf(' JDoe@Orono.k12.mn.us ')).toBe('jdoe@orono.k12.mn.us');
    expect(staffEmailOf('jdoe@example.com')).toBeNull();
  });

  it('reads a role doc and refuses an unknown role', () => {
    expect(
      roleEntryOf('a@orono.k12.mn.us', { role: 'manager', addedAt: 5 })
    ).toEqual({
      email: 'a@orono.k12.mn.us',
      role: 'manager',
      addedBy: '',
      addedAt: 5,
    });
    expect(roleEntryOf('a@orono.k12.mn.us', { role: 'owner' })).toBeNull();
  });
});

describe('parsePositionsCsv', () => {
  it('reads email and position lines, skipping a header and bad lines', () => {
    const result = parsePositionsCsv(
      [
        'Email,Position',
        'jdoe@orono.k12.mn.us, Para',
        '"asmith@orono.k12.mn.us","office staff"',
        '',
        'nobody@example.com, Para',
        'kjones@orono.k12.mn.us, Coach',
      ].join('\n'),
      positions
    );
    expect(result.rows).toEqual([
      { email: 'jdoe@orono.k12.mn.us', positionId: 'para' },
      { email: 'asmith@orono.k12.mn.us', positionId: 'office' },
    ]);
    expect(result.skipped).toEqual([
      { line: 5, text: 'nobody@example.com, Para' },
      { line: 6, text: 'kjones@orono.k12.mn.us, Coach' },
    ]);
  });

  it('keeps the last line for a repeated email', () => {
    expect(
      parsePositionsCsv(
        'jdoe@orono.k12.mn.us,Para\njdoe@orono.k12.mn.us,Teacher',
        positions
      ).rows
    ).toEqual([{ email: 'jdoe@orono.k12.mn.us', positionId: 'teacher' }]);
  });
});

describe('parsePositionsCsv with a comma in a position name', () => {
  const named = [{ id: 'g1', name: 'Teacher, Grade 1' }];
  it.each([
    'a@orono.k12.mn.us, Teacher, Grade 1',
    'a@orono.k12.mn.us,"Teacher, Grade 1"',
    '"a@orono.k12.mn.us","Teacher, Grade 1",',
  ])('matches %s', (line) => {
    expect(parsePositionsCsv(line, named).rows).toEqual([
      { email: 'a@orono.k12.mn.us', positionId: 'g1' },
    ]);
  });
});
