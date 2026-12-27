import type { ClassRoster, StudentTargetRef } from '@/types';

const student = (id: string, firstName: string) => ({
  id,
  firstName,
  lastName: 'Test',
  pin: '01',
  classLinkSourcedId: id,
});

export const skippedRosters = [
  {
    id: 'p3',
    name: 'Period 3',
    students: [student('ada', 'Ada'), student('ben', 'Ben')],
  },
  { id: 'p4', name: 'Period 4', students: [student('cy', 'Cy')] },
  {
    id: 'mock',
    name: 'Mock class',
    testClassId: 'mock',
    students: [
      {
        id: 'dee',
        firstName: 'Dee',
        lastName: 'Test',
        pin: '02',
        email: 'Dee@example.com',
      },
    ],
  },
] as unknown as ClassRoster[];

export const skippedRefs = {
  ada: { kind: 'classlink', sourcedId: 'ada' },
  ben: { kind: 'classlink', sourcedId: 'ben' },
  cy: { kind: 'classlink', sourcedId: 'cy' },
  dee: { kind: 'test', email: 'dee@example.com' },
} satisfies Record<string, StudentTargetRef>;
