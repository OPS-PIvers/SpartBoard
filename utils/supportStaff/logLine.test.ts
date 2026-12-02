import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import { SUPPORT_RUN_ACTIONS } from './contract';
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
