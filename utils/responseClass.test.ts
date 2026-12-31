import { describe, expect, it } from 'vitest';
import {
  classesInPeriod,
  ownSessionClasses,
  pickResponseClass,
  sessionClassLabel,
} from '@/utils/responseClass';

const session = {
  classIds: ['A', 'B', 'C'],
  classPeriodByClassId: { A: 'P1', B: 'P3' },
};

describe('pickResponseClass', () => {
  it('takes the one class the student shares with the session', () => {
    expect(pickResponseClass(session, ['X', 'B'])).toBe('B');
  });

  it('keeps the session order for a student in two classes, whatever order the claim is in', () => {
    expect(pickResponseClass(session, ['B', 'A'])).toBe('A');
    expect(pickResponseClass(session, ['A', 'B'])).toBe('A');
  });

  it('takes the picked class period, then the preferred class', () => {
    expect(
      pickResponseClass(session, ['A', 'B'], {
        classPeriod: 'P3',
        preferred: ['A'],
      })
    ).toBe('B');
    expect(pickResponseClass(session, ['A', 'B'], { preferred: ['B'] })).toBe(
      'B'
    );
  });

  it('ignores a picked period or preferred class the student is not in', () => {
    expect(
      pickResponseClass(session, ['A'], {
        classPeriod: 'P3',
        preferred: ['B', 'Z', '', null, undefined],
      })
    ).toBe('A');
  });

  it('takes a roster class before a linked section', () => {
    const linked = { classIds: ['schoology:1', 'classroom:2', 'A'] };
    expect(pickResponseClass(linked, ['A', 'classroom:2', 'schoology:1'])).toBe(
      'A'
    );
    expect(pickResponseClass(linked, ['schoology:1'])).toBe('schoology:1');
    expect(
      pickResponseClass(linked, ['A', 'schoology:1'], {
        preferred: ['schoology:1'],
      })
    ).toBe('schoology:1');
  });

  it.each([
    ['no shared class', session, ['Z']],
    ['an empty claim', session, []],
    ['no claim', session, undefined],
    ['a claim that is not a list', session, 'A'],
    ['empty strings', { classIds: [''], classId: '' }, ['']],
    ['a session with no classes', {}, ['A']],
  ])('sends nothing for %s', (_label, target, claim) => {
    expect(pickResponseClass(target, claim)).toBeUndefined();
  });

  it('reads an older session that holds one class', () => {
    expect(pickResponseClass({ classId: 'A' }, ['A'])).toBe('A');
  });

  it('matches a picked period by position when the session has no class labels', () => {
    const unlabeled = {
      classIds: ['A', 'B', 'schoology:1'],
      periodNames: ['P1', 'P3'],
    };
    expect(
      pickResponseClass(unlabeled, ['A', 'B'], { classPeriod: 'P3' })
    ).toBe('B');
    expect(
      pickResponseClass({ ...unlabeled, periodNames: ['P3'] }, ['A', 'B'], {
        classPeriod: 'P3',
      })
    ).toBe('A');
  });
});

describe('class labels', () => {
  it('never guesses a stored label from the period names', () => {
    expect(
      sessionClassLabel({ classIds: ['A'], periodNames: ['P1'] }, 'A')
    ).toBeUndefined();
    expect(sessionClassLabel(session, 'B')).toBe('P3');
  });

  it('keeps every class when the period matches none', () => {
    expect(classesInPeriod(session, ['A', 'B'], 'P9')).toEqual(['A', 'B']);
    expect(ownSessionClasses(session, ['B', 'C'])).toEqual(['B', 'C']);
  });
});
