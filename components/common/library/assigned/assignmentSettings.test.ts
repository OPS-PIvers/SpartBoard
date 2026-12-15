import { describe, expect, it } from 'vitest';
import {
  commonSettings,
  flashcardSettings,
  writingSettings,
} from './assignmentSettings';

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

const gates = {
  timeLimitOn: true,
  tabAwayTimerOn: true,
  scoreOnSubmitOn: true,
};

describe('flashcardSettings', () => {
  const base = {
    id: 'f1',
    sessionId: 's1',
    setId: 'set',
    setTitle: 'Cells',
    teacherUid: 't',
    status: 'active' as const,
    createdAt: 0,
    updatedAt: 0,
  };

  it('lists a Check’s cards, mode and rule steps in the wizard’s words', () => {
    const rows = flashcardSettings(
      {
        ...base,
        kind: 'check',
        checkMode: 'test',
        cardSelection: { mode: 'random', count: 5 },
      },
      gates
    );
    expect(rows.map((r) => r.label)).toEqual([
      'Assigned',
      'Type',
      'Cards',
      'How students are checked',
      'Attempts and order',
      'Integrity',
      'What students see',
    ]);
    expect(rows.find((r) => r.label === 'Cards')?.value).toBe('5 random cards');
    expect(rows.find((r) => r.label === 'Type')?.value).toBe(
      'Students submit work'
    );
  });

  it('gives a Study resource only its type and dates', () => {
    expect(
      flashcardSettings({ ...base, kind: 'study' }, gates).map((r) => r.value)
    ).toContain('Study resource');
  });
});

describe('writingSettings', () => {
  const record = {
    id: 'w1',
    createdAt: 0,
    timeLimitMinutes: 30,
  } as Parameters<typeof writingSettings>[0];

  it('shows the time limit until the session is read', () => {
    expect(writingSettings(record).at(-1)).toEqual({
      label: 'Time limit',
      value: '30 min',
    });
  });

  it('shows the writing rules and integrity once the session is read', () => {
    const rows = writingSettings(record, {
      allowPaste: false,
      spellCheck: true,
      timeLimitMinutes: 30,
      tabWarningsEnabled: true,
      focusLevel: 'lock',
    });
    expect(rows.slice(-2)).toEqual([
      { label: 'Writing rules', value: 'Paste off, spell check on, 30 min' },
      { label: 'Integrity', value: 'Focus mode, fullscreen' },
    ]);
  });
});
