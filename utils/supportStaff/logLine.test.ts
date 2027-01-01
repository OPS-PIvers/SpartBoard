import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import { SUPPORT_RUN_ACTIONS } from '@/functions/src/shared/supportStaff';
import { supportStaffLogLine } from './logLine';

const t = ((_key: string, opts: Record<string, string>) =>
  opts.defaultValue.replace(
    /\{\{(\w+)\}\}/g,
    (_m, name: string) => opts[name]
  )) as unknown as TFunction;
const names = { actor: 'You', staff: 'Casey', student: 'Rivera, Ana' };
const line = (action: string) =>
  supportStaffLogLine(
    t,
    { action, actorEmail: 'a@x', staffEmail: 'a@x' } as Parameters<
      typeof supportStaffLogLine
    >[1],
    names
  );

describe('supportStaffLogLine run actions', () => {
  it('words every run action and the paper copy', () => {
    for (const action of [...SUPPORT_RUN_ACTIONS, 'paper-copy']) {
      const text = line(`run-${action}`);
      expect(text).toContain('You ');
      expect(text).toContain('Rivera, Ana.');
    }
    expect(line('run-add-time')).toBe('You added time for Rivera, Ana.');
    expect(line('run-end')).toBe(
      'You submitted an assignment for Rivera, Ana.'
    );
  });
});

describe('supportStaffLogLine hold until started (C25)', () => {
  it('words the Start and the mark going on and off', () => {
    expect(line('run-start')).toBe('You started a quiz for Rivera, Ana.');
    const hold = (on: boolean) =>
      supportStaffLogLine(
        t,
        {
          action: 'start-hold-changed',
          actorEmail: 'a@x',
          staffEmail: 'a@x',
          detail: { on },
        },
        names
      );
    expect(hold(true)).toBe(
      'You set Rivera, Ana to take tests with Support staff.'
    );
    expect(hold(false)).toBe(
      'You turned off tests with Support staff for Rivera, Ana.'
    );
  });
});

describe('supportStaffLogLine Student versions', () => {
  it('names the student when a teacher selects a version', () => {
    expect(line('student-version-chosen')).toBe(
      'You selected a Student version for Rivera, Ana.'
    );
  });
});
