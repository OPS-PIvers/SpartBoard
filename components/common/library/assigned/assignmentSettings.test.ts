import { describe, expect, it } from 'vitest';
import { commonSettings } from './assignmentSettings';

const due = (a: Parameters<typeof commonSettings>[0]) =>
  commonSettings(a).find((i) => i.label === 'Due')?.value;

describe('commonSettings', () => {
  it('says Due differs by class when per-class due dates differ', () => {
    expect(
      due({ createdAt: 0, dueAt: 5, dueAtByRosterId: { r1: 5, r2: 9 } })
    ).toBe('Differs by class');
  });

  it('shows the one due date when every class shares it', () => {
    const v = due({
      createdAt: 0,
      dueAt: 5,
      dueAtByRosterId: { r1: 5, r2: 5 },
    });
    expect(v).toBeDefined();
    expect(v).not.toBe('Differs by class');
  });

  it('shows the join code only when there is one', () => {
    expect(commonSettings({ createdAt: 0, code: 'ABC' }).at(-1)).toEqual({
      label: 'Join code',
      value: 'ABC',
    });
    expect(commonSettings({ createdAt: 0, code: '' })).toHaveLength(1);
  });
});
