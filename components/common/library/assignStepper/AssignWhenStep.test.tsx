import React, { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import i18n from '@/i18n';
import type { ClassRoster } from '@/types';
import type { AssignPeriodAccessContext } from '../AssignPeriodAccessSection';
import { AssignWhenStep } from './AssignWhenStep';
import {
  defaultAvailability,
  type AvailabilityStudent,
} from '@/utils/assignAvailability';
import {
  defaultWhenValue,
  formatWhenValue,
  whenBackwards,
  type AssignWhenValue,
  type AssignWhenVariant,
} from './assignWhenValue';
import { pinAssignClock } from '@/tests/helpers/pinAssignClock';

const roster = (n: number): ClassRoster => ({
  id: `r${n}`,
  name: `Period ${n}`,
  driveFileId: null,
  studentCount: 0,
  createdAt: 0,
  students: [],
  bellPeriod: { buildingId: 'b', periodId: String(n) },
});

const CTX: AssignPeriodAccessContext = {
  bellOptions: [],
  bellWindow: () => null,
  onTagRoster: vi.fn(),
};

const BELL: AssignWhenValue = {
  mode: 'scheduled',
  availability: {
    all: {
      opens: { day: '2026-10-08', time: 'bell' },
      closes: { day: '2026-10-08', time: 'bell' },
    },
    allowLate: false,
  },
};

const t = i18n.t.bind(i18n);
const fmt = (
  value: AssignWhenValue,
  variant: AssignWhenVariant = 'when',
  rosterCount = 1,
  manualAvailable = true
) => formatWhenValue(value, { variant, rosterCount, manualAvailable, t });

const Harness: React.FC<{
  initial?: AssignWhenValue;
  variant?: AssignWhenVariant;
  rosters?: ClassRoster[];
  noBells?: boolean;
  onValue?: (v: AssignWhenValue) => void;
  students?: AvailabilityStudent[];
}> = ({
  initial = BELL,
  variant = 'when',
  rosters = [roster(1)],
  noBells,
  onValue,
  students,
}) => {
  const [value, setValue] = useState(initial);
  return (
    <AssignWhenStep
      value={value}
      onChange={(next) => {
        setValue(next);
        onValue?.(next);
      }}
      variant={variant}
      rosters={rosters}
      periodAccess={noBells ? undefined : CTX}
      students={students}
    />
  );
};

describe('defaultWhenValue', () => {
  const now = new Date(2026, 9, 8, 10, 0);

  it('starts Quiz on Manual when bell periods exist', () => {
    expect(
      defaultWhenValue({
        activity: 'quiz',
        now,
        bellAvailable: true,
        manualAvailable: true,
      }).mode
    ).toBe('manual');
  });

  it('falls back to Scheduled without bell periods, and for other activities', () => {
    expect(
      defaultWhenValue({
        activity: 'quiz',
        now,
        bellAvailable: false,
        manualAvailable: false,
      }).mode
    ).toBe('scheduled');
    expect(
      defaultWhenValue({
        activity: 'gl',
        now,
        bellAvailable: true,
        manualAvailable: true,
      }).mode
    ).toBe('scheduled');
  });

  it('opens a study resource now and keeps it until the teacher ends it', () => {
    const { availability } = defaultWhenValue({
      activity: 'flashcards',
      now,
      bellAvailable: true,
      manualAvailable: true,
    });
    expect(availability.opensNow).toBe(true);
    expect(availability.noEnd).toBe(true);
  });
});

describe('formatWhenValue', () => {
  it('reads Manual as the state line', () => {
    expect(fmt({ ...BELL, mode: 'manual' })).toBe(
      'Manual. You start and pause each class.'
    );
  });

  it('reads a stale Manual as the dates when Manual is unavailable', () => {
    expect(fmt({ ...BELL, mode: 'manual' }, 'when', 1, false)).toBe(
      'Open Oct 8, start of class to Oct 8, end of class'
    );
  });

  it('reads bell and set times', () => {
    expect(fmt(BELL)).toBe('Open Oct 8, start of class to Oct 8, end of class');
    expect(
      fmt({
        ...BELL,
        availability: {
          ...BELL.availability,
          all: {
            opens: { day: '2026-10-08', time: '08:00' },
            closes: { day: '2026-10-10', time: '15:00' },
          },
        },
      })
    ).toMatch(/^Open Oct 8, 8:00\sAM to Oct 10, 3:00\sPM$/);
  });

  it('reads Available for a study resource', () => {
    expect(fmt(BELL, 'available')).toBe(
      'Available Oct 8, start of class to Oct 8, end of class'
    );
  });

  it('reads Now and Manually ended for a study resource', () => {
    const at = (opensNow: boolean, noEnd: boolean): AssignWhenValue => ({
      ...BELL,
      availability: { ...BELL.availability, opensNow, noEnd },
    });
    expect(fmt(at(true, true), 'available')).toBe(
      'Available now until manually ended'
    );
    expect(fmt(at(true, false), 'available')).toBe(
      'Available now until Oct 8, end of class'
    );
    expect(fmt(at(false, true), 'available')).toBe(
      'Available Oct 8, start of class until manually ended'
    );
    expect(fmt(at(true, true), 'when')).toMatch(/^Open Oct 8/);
  });

  it('reads per-class dates only with two or more classes', () => {
    const each: AssignWhenValue = {
      ...BELL,
      availability: { ...BELL.availability, byRoster: {} },
    };
    expect(fmt(each, 'when', 2)).toBe('Open on different dates for each class');
    expect(fmt(each, 'available', 2)).toBe(
      'Available on different dates for each class'
    );
    expect(fmt(each, 'when', 1)).toMatch(/^Open Oct 8/);
  });

  it('notes late work on a Scheduled close and a Manual date due only', () => {
    const late = { ...BELL.availability, allowLate: true };
    expect(fmt({ ...BELL, availability: late })).toMatch(/, late allowed$/);
    expect(
      fmt({
        mode: 'manual',
        availability: {
          ...late,
          manualDue: { kind: 'date', day: '2026-10-09', time: '23:59' },
        },
      })
    ).toMatch(/^Manual, due .*, late allowed$/);
    expect(
      fmt({
        mode: 'manual',
        availability: { ...late, manualDue: { kind: 'ended' } },
      })
    ).toBe('Manual, due when ended');
    expect(fmt({ ...BELL, availability: late }, 'available')).not.toMatch(
      /late allowed/
    );
  });

  it('reads live as started from the board', () => {
    expect(fmt(BELL, 'live')).toBe('You start it from the board');
  });
});

describe('AssignWhenStep', () => {
  it('switches to Manual and shows only the state line', () => {
    const onValue = vi.fn<(v: AssignWhenValue) => void>();
    render(<Harness onValue={onValue} />);
    expect(screen.getByLabelText('Opens')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Manual' }));
    expect(onValue).toHaveBeenLastCalledWith(
      expect.objectContaining({ mode: 'manual' })
    );
    expect(
      screen.getByText('Starts paused. You start and pause each class.')
    ).toBeTruthy();
    expect(screen.queryByLabelText('Opens')).toBeNull();
    expect(screen.queryByText('Allow submissions after close')).toBeNull();
  });

  it('hides Manual without bell periods', () => {
    render(<Harness initial={{ ...BELL, mode: 'manual' }} noBells />);
    expect(screen.queryByRole('radio', { name: 'Manual' })).toBeNull();
    expect(screen.getByLabelText('Opens')).toBeTruthy();
  });

  it('expands per-class rows from the link and collapses them back', () => {
    const onValue = vi.fn<(v: AssignWhenValue) => void>();
    render(<Harness rosters={[roster(1), roster(2)]} onValue={onValue} />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Different time for each class' })
    );
    expect(screen.getByText('Period 1')).toBeTruthy();
    expect(screen.getByText('Period 2')).toBeTruthy();
    expect(onValue.mock.lastCall?.[0].availability.byRoster).toEqual({
      r1: BELL.availability.all,
      r2: BELL.availability.all,
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Same time for all classes' })
    );
    expect(onValue.mock.lastCall?.[0].availability.byRoster).toBeUndefined();
  });

  it('has no per-class link with one class', () => {
    render(<Harness />);
    expect(
      screen.queryByRole('button', { name: 'Different time for each class' })
    ).toBeNull();
  });

  it('has no per-class link without bell periods, since no period gate can save it', () => {
    render(<Harness rosters={[roster(1), roster(2)]} noBells />);
    expect(
      screen.queryByRole('button', { name: 'Different time for each class' })
    ).toBeNull();
  });

  it('keeps the per-class link without bell periods when the host opts in', () => {
    render(
      <AssignWhenStep
        value={BELL}
        onChange={vi.fn()}
        variant="when"
        rosters={[roster(1), roster(2)]}
        perClass
      />
    );
    expect(
      screen.getByRole('button', { name: 'Different time for each class' })
    ).toBeTruthy();
  });

  it('toggles late work', () => {
    const onValue = vi.fn<(v: AssignWhenValue) => void>();
    render(<Harness onValue={onValue} />);
    fireEvent.click(
      screen.getByRole('switch', { name: 'Allow submissions after close' })
    );
    expect(onValue.mock.lastCall?.[0].availability.allowLate).toBe(true);
  });

  it('shows Opens and Available until with no Manual or late work for a study resource', () => {
    render(<Harness variant="available" />);
    expect(screen.getByLabelText('Opens')).toBeTruthy();
    expect(screen.getByLabelText('Available until')).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Manual' })).toBeNull();
    expect(screen.queryByText('Allow submissions after close')).toBeNull();
  });

  it('switches a study resource between Now / Manually ended and dates', () => {
    const onValue = vi.fn<(v: AssignWhenValue) => void>();
    render(
      <Harness
        variant="available"
        initial={{
          ...BELL,
          availability: { ...BELL.availability, opensNow: true, noEnd: true },
        }}
        onValue={onValue}
      />
    );
    const opens = screen.getByLabelText('Opens');
    expect((opens as HTMLSelectElement).value).toBe('open');
    expect(screen.getByRole('option', { name: 'Now' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Manually ended' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Available until'), {
      target: { value: 'date' },
    });
    expect(onValue.mock.lastCall?.[0].availability).toMatchObject({
      opensNow: true,
      noEnd: false,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Manually ended' }));
    expect(onValue.mock.lastCall?.[0].availability.noEnd).toBe(true);
  });

  it('keeps dates without Now for collected work', () => {
    render(
      <Harness
        initial={{
          ...BELL,
          availability: { ...BELL.availability, opensNow: true, noEnd: true },
        }}
      />
    );
    expect(screen.queryByRole('option', { name: 'Now' })).toBeNull();
    expect(screen.getByLabelText('Closes')).toBeTruthy();
  });

  it('shows only the live state line', () => {
    render(<Harness variant="live" />);
    expect(
      screen.getByText('Starts paused. You start it from the board.')
    ).toBeTruthy();
    expect(screen.queryByLabelText('Opens')).toBeNull();
  });
});

describe('Manual due date', () => {
  const MANUAL: AssignWhenValue = {
    mode: 'manual',
    availability: { ...BELL.availability, manualDue: { kind: 'ended' } },
  };

  it('starts on When ended and switches to Date & time', () => {
    const onValue = vi.fn();
    render(<Harness initial={MANUAL} onValue={onValue} />);
    const due = screen.getByLabelText('Due');
    fireEvent.change(due, { target: { value: 'date' } });
    const next = onValue.mock.calls.at(-1)?.[0] as AssignWhenValue;
    expect(next.availability.manualDue).toMatchObject({
      kind: 'date',
      time: '23:59',
    });
    fireEvent.click(screen.getByRole('button', { name: 'When ended' }));
    expect(
      (onValue.mock.calls.at(-1)?.[0] as AssignWhenValue).availability.manualDue
    ).toEqual({ kind: 'ended', time: '23:59' });
  });

  it('offers late work only with a set date and time', () => {
    const onValue = vi.fn<(v: AssignWhenValue) => void>();
    render(<Harness initial={MANUAL} onValue={onValue} />);
    expect(screen.queryByText('Allow submissions after close')).toBeNull();
    fireEvent.change(screen.getByLabelText('Due'), {
      target: { value: 'date' },
    });
    fireEvent.click(
      screen.getByRole('switch', { name: 'Allow submissions after close' })
    );
    expect(onValue.mock.lastCall?.[0].availability.allowLate).toBe(true);
  });

  it('switches to Date & time at the remembered time', () => {
    const onValue = vi.fn();
    render(
      <Harness
        initial={{
          ...MANUAL,
          availability: {
            ...MANUAL.availability,
            manualDue: { kind: 'ended', time: '14:30' },
          },
        }}
        onValue={onValue}
      />
    );
    fireEvent.change(screen.getByLabelText('Due'), {
      target: { value: 'date' },
    });
    expect(
      (onValue.mock.calls.at(-1)?.[0] as AssignWhenValue).availability.manualDue
    ).toMatchObject({ kind: 'date', time: '14:30' });
  });

  it('moves a remembered time that has passed today to tomorrow', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 14, 14, 0));
    try {
      const onValue = vi.fn();
      render(
        <Harness
          initial={{
            ...MANUAL,
            availability: {
              ...MANUAL.availability,
              manualDue: { kind: 'ended', time: '08:00' },
            },
          }}
          onValue={onValue}
        />
      );
      fireEvent.change(screen.getByLabelText('Due'), {
        target: { value: 'date' },
      });
      expect(
        (onValue.mock.calls.at(-1)?.[0] as AssignWhenValue).availability
          .manualDue
      ).toEqual({ kind: 'date', day: '2026-11-15', time: '08:00' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('hides the row without the flag value', () => {
    render(
      <Harness initial={{ ...MANUAL, availability: BELL.availability }} />
    );
    expect(screen.queryByLabelText('Due')).toBeNull();
  });

  it('keeps Assign off for a due time already past', () => {
    const due = (time: string) => ({
      ...MANUAL,
      availability: {
        ...MANUAL.availability,
        manualDue: { kind: 'date' as const, day: '2026-11-14', time },
      },
    });
    const now = new Date(2026, 10, 14, 12, 0).getTime();
    expect(whenBackwards(due('11:00'), [], undefined, undefined, now)).toBe(
      true
    );
    expect(whenBackwards(due('13:00'), [], undefined, undefined, now)).toBe(
      false
    );
    expect(whenBackwards(MANUAL, [], undefined, undefined, now)).toBe(false);
  });

  it('formats the collapsed value', () => {
    expect(fmt(MANUAL)).toBe('Manual, due when ended');
    expect(
      fmt({
        ...MANUAL,
        availability: {
          ...MANUAL.availability,
          manualDue: { kind: 'date', day: '2026-11-20', time: '23:59' },
        },
      })
    ).toMatch(/^Manual, due Nov 20, 11:59/);
  });
});

describe('Scheduled opens Now', () => {
  it('shows Now and formats the open-now window', () => {
    const value: AssignWhenValue = {
      ...BELL,
      availability: { ...BELL.availability, opensOnAssign: true },
    };
    render(<Harness initial={value} />);
    expect(screen.getByLabelText('Opens')).toHaveValue('open');
    expect(fmt(value)).toBe('Open now to Oct 8, end of class');
  });
});

describe('Different time for each student', () => {
  const STUDENTS: AvailabilityStudent[] = [
    { key: 'classlink:a', rosterId: 'r1', name: 'Bremer, David' },
    { key: 'classlink:b', rosterId: 'r2', name: 'Kelly, Scarlett' },
  ];

  it('offers only the student choice for picked students in one class', () => {
    render(<Harness students={[STUDENTS[0]]} />);
    expect(
      screen.getByRole('button', { name: 'Different time for each student' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Different time for each class' })
    ).not.toBeInTheDocument();
  });

  it('offers both choices for picked students across classes', () => {
    render(<Harness rosters={[roster(1), roster(2)]} students={STUDENTS} />);
    expect(
      screen.getByRole('button', { name: 'Different time for each student' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Different time for each class' })
    ).toBeInTheDocument();
  });

  it('hides the student choice when whole classes are picked', () => {
    render(<Harness rosters={[roster(1), roster(2)]} />);
    expect(
      screen.queryByRole('button', { name: 'Different time for each student' })
    ).not.toBeInTheDocument();
  });

  it('gives each student their own Opens and Closes, and goes back', () => {
    const onValue = vi.fn();
    render(
      <Harness
        rosters={[roster(1), roster(2)]}
        students={STUDENTS}
        onValue={onValue}
      />
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Different time for each student' })
    );
    const value = onValue.mock.lastCall?.[0] as AssignWhenValue;
    expect(Object.keys(value.availability.byStudent ?? {})).toEqual([
      'classlink:a',
      'classlink:b',
    ]);
    expect(value.availability.byRoster).toBeUndefined();
    expect(screen.getByText('Bremer, David')).toBeInTheDocument();
    expect(screen.getByText('Kelly, Scarlett')).toBeInTheDocument();
    expect(screen.getAllByText('Opens')).toHaveLength(2);
    expect(
      screen.queryByText('Allow submissions after close')
    ).not.toBeInTheDocument();
    expect(
      formatWhenValue(value, {
        variant: 'when',
        rosterCount: 2,
        manualAvailable: true,
        students: STUDENTS,
        t,
      })
    ).toBe('Open on different dates for each student');
    fireEvent.click(
      screen.getByRole('button', { name: 'Same time for all students' })
    );
    expect(
      (onValue.mock.lastCall?.[0] as AssignWhenValue).availability.byStudent
    ).toBeUndefined();
  });

  it('flags a student whose time closes before it opens', () => {
    const value: AssignWhenValue = {
      mode: 'scheduled',
      availability: {
        all: BELL.availability.all,
        allowLate: false,
        byStudent: {
          'classlink:a': {
            opens: { day: '2030-10-08', time: '10:00' },
            closes: { day: '2030-10-08', time: '09:00' },
          },
        },
      },
    };
    render(<Harness initial={value} students={[STUDENTS[0]]} />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Closes before it opens.'
    );
    expect(
      whenBackwards(value, [roster(1)], undefined, undefined, 0, [STUDENTS[0]])
    ).toBe(true);
    expect(whenBackwards(value, [roster(1)], undefined)).toBe(false);
  });
});

describe('Opens Now with a close already past', () => {
  it('says Already closed, not Closes before it opens', () => {
    const value: AssignWhenValue = {
      mode: 'scheduled',
      availability: {
        all: {
          opens: { day: '2020-01-01', time: '08:00' },
          closes: { day: '2020-01-01', time: '09:00' },
        },
        allowLate: false,
        opensOnAssign: true,
      },
    };
    render(<Harness initial={value} noBells />);
    expect(screen.getByRole('alert')).toHaveTextContent('Already closed.');
  });
});

describe('Closes when ended', () => {
  const LATER: AssignWhenValue = {
    mode: 'scheduled',
    availability: {
      all: {
        opens: { day: '2099-01-01', time: '08:00' },
        closes: { day: '2099-01-01', time: '15:00' },
      },
      allowLate: false,
      opensOnAssign: true,
      closesManually: false,
    },
  };

  it('switches Closes to When ended and back to a date', () => {
    const onValue = vi.fn();
    render(<Harness initial={LATER} noBells onValue={onValue} />);
    expect(screen.getByText('Allow submissions after close')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'When ended' }));
    const ended = onValue.mock.lastCall?.[0] as AssignWhenValue;
    expect(ended.availability.closesManually).toBe(true);
    expect(ended.availability.opensOnAssign).toBe(true);
    expect(screen.getByLabelText('Closes')).toHaveValue('open');
    expect(
      screen.queryByText('Allow submissions after close')
    ).not.toBeInTheDocument();
    expect(fmt(ended)).toBe('Open now until ended');
    expect(whenBackwards(ended, [roster(1)], undefined)).toBe(false);
    fireEvent.change(screen.getByLabelText('Closes'), {
      target: { value: 'date' },
    });
    const dated = onValue.mock.lastCall?.[0] as AssignWhenValue;
    expect(dated.availability.closesManually).toBe(false);
  });

  it('hides the past-close alert once Closes is When ended', () => {
    const past: AssignWhenValue = {
      ...LATER,
      availability: {
        ...LATER.availability,
        all: {
          opens: { day: '2020-01-01', time: '08:00' },
          closes: { day: '2020-01-01', time: '09:00' },
        },
        closesManually: true,
      },
    };
    render(<Harness initial={past} noBells />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(
      fmt({
        ...past,
        availability: { ...past.availability, opensOnAssign: false },
      })
    ).toBe('Open Jan 1, 8:00 AM until ended');
  });
});

describe('Default end of class that already rang', () => {
  pinAssignClock();

  it('moves Closes to 11:59 PM today', () => {
    const today = new Date();
    const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const rang: AssignPeriodAccessContext = {
      ...CTX,
      bellWindow: () => ({ openAt: 0, closeAt: 1 }),
    };
    const onValue = vi.fn();
    const Rung: React.FC = () => {
      const [value, setValue] = useState<AssignWhenValue>({
        mode: 'scheduled',
        availability: {
          all: {
            opens: { day, time: 'bell' },
            closes: { day, time: 'bell' },
          },
          allowLate: false,
          opensOnAssign: true,
        },
      });
      return (
        <AssignWhenStep
          value={value}
          onChange={(next) => {
            setValue(next);
            onValue(next);
          }}
          variant="when"
          rosters={[roster(1)]}
          periodAccess={rang}
        />
      );
    };
    render(<Rung />);
    const moved = onValue.mock.lastCall?.[0] as AssignWhenValue;
    expect(moved.availability.all.closes).toEqual({ day, time: '23:59' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('Default end of class with one bell still to ring', () => {
  pinAssignClock();

  it('keeps End of class', () => {
    const today = new Date();
    const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const ctx: AssignPeriodAccessContext = {
      ...CTX,
      bellWindow: (r) =>
        r.id === 'r1'
          ? { openAt: 0, closeAt: 1 }
          : { openAt: 0, closeAt: Date.now() + 3_600_000 },
    };
    const onValue = vi.fn();
    render(
      <AssignWhenStep
        value={{
          mode: 'scheduled',
          availability: {
            all: {
              opens: { day, time: 'bell' },
              closes: { day, time: 'bell' },
            },
            allowLate: false,
          },
        }}
        onChange={onValue}
        variant="when"
        rosters={[roster(1), roster(2)]}
        periodAccess={ctx}
      />
    );
    expect(onValue).not.toHaveBeenCalled();
  });

  it('keeps the default close marker across the class scope links', () => {
    const onValue = vi.fn<(v: AssignWhenValue) => void>();
    const availability = defaultAvailability(
      new Date(2026, 9, 2, 23, 58),
      false
    );
    render(
      <Harness
        initial={{ mode: 'scheduled', availability }}
        rosters={[roster(1), roster(2)]}
        onValue={onValue}
      />
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Different time for each class' })
    );
    expect(onValue.mock.lastCall?.[0].availability.defaultClose).toEqual(
      availability.defaultClose
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Same time for all classes' })
    );
    expect(onValue.mock.lastCall?.[0].availability.defaultClose).toEqual(
      availability.defaultClose
    );
  });
});
