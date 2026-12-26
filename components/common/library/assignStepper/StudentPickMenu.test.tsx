import { describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { StudentPickMenu } from './StudentPickMenu';
import { tourFieldAttr } from '@/config/tourAnchors';
import { performStep } from '@/components/tours/autopilot';
import type { AssignClassesValue } from './assignClassesValue';
import { SAMPLE_ROSTERS } from './assignStepperTestRosters';

let latest: AssignClassesValue;
const Harness = ({ initial }: { initial: AssignClassesValue }) => {
  const [value, setValue] = useState(initial);
  return (
    <StudentPickMenu
      rosters={SAMPLE_ROSTERS}
      value={value}
      onChange={(v) => {
        latest = v;
        setValue(v);
      }}
    />
  );
};

const both: AssignClassesValue = {
  classIds: ['c1', 'c2'],
  studentsByClass: {},
};
const ref = (id: string) => ({
  kind: 'classlink' as const,
  sourcedId: `SID-${id}`,
});
const openFor = (name: string) =>
  fireEvent.click(
    screen.getByRole('button', { name: `${name}: All students` })
  );

describe('StudentPickMenu', () => {
  it('renders nothing with no class picked', () => {
    const { container } = render(
      <Harness initial={{ classIds: [], studentsByClass: {} }} />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('lists a row per picked class on All students', () => {
    render(<Harness initial={both} />);
    expect(screen.getByText('Sample 1')).toBeInTheDocument();
    expect(screen.getByText('Sample 2')).toBeInTheDocument();
    expect(screen.getAllByText('All students')).toHaveLength(2);
  });

  it('picking students narrows the class and tints the count', () => {
    render(<Harness initial={both} />);
    openFor('Sample 2');
    fireEvent.click(screen.getByLabelText('Sofia S'));
    fireEvent.click(screen.getByLabelText('Hana S'));
    expect(latest.studentsByClass).toEqual({ c2: [ref('e'), ref('g')] });
    const button = screen.getByRole('button', { name: 'Sample 2: 2 students' });
    expect(button.className).toContain('bg-brand-blue-lighter/40');
  });

  it('greys out students without a sign-in with a tooltip', () => {
    render(<Harness initial={both} />);
    openFor('Sample 1');
    const mateo = screen.getByLabelText(/Mateo S/);
    expect(mateo).toBeDisabled();
    expect(mateo.closest('label')).toHaveAttribute(
      'title',
      'Individual assignment needs a school sign-in'
    );
    expect(
      within(mateo.closest('label') as HTMLElement).getByText('No sign-in')
    ).toBeInTheDocument();
  });

  it('a group ticks and unticks every member with a sign-in', () => {
    render(<Harness initial={both} />);
    openFor('Sample 1');
    const group = screen.getByRole('button', { name: /Reading group A/ });
    fireEvent.click(group);
    expect(latest.studentsByClass.c1).toEqual([ref('a'), ref('c')]);
    expect(group).toHaveTextContent('Added');
    fireEvent.click(group);
    expect(latest.studentsByClass.c1).toBeUndefined();
    expect(
      screen.getByRole('button', { name: /Needs reteach/ })
    ).toBeDisabled();
  });

  it('search filters the list', () => {
    render(<Harness initial={both} />);
    openFor('Sample 1');
    fireEvent.change(screen.getByLabelText('Search students'), {
      target: { value: 'pri' },
    });
    expect(screen.getByLabelText('Priya S')).toBeInTheDocument();
    expect(screen.queryByLabelText('Avery S')).toBeNull();
  });

  it('Select all checks every student and turns into Clear', () => {
    render(<Harness initial={both} />);
    openFor('Sample 2');
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    expect(latest.studentsByClass.c2).toEqual([ref('e'), ref('f'), ref('g')]);
    expect(screen.getByLabelText('Elijah S')).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(latest.studentsByClass).toEqual({});
    expect(screen.getByRole('button', { name: 'Select all' })).toBeVisible();
  });

  it('Done with every student checked saves as All students', () => {
    render(<Harness initial={both} />);
    openFor('Sample 2');
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(latest.studentsByClass).toEqual({});
    expect(screen.queryByLabelText('Search students')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Sample 2: All students' })
    ).toBeInTheDocument();
  });

  it('Select all then uncheck one keeps the rest at Done', () => {
    render(<Harness initial={both} />);
    openFor('Sample 2');
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    fireEvent.click(screen.getByLabelText('Elijah S'));
    expect(screen.getByRole('button', { name: 'Select all' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(latest.studentsByClass).toEqual({ c2: [ref('e'), ref('g')] });
  });

  it('closing any other way with everyone checked also saves All students', () => {
    render(<Harness initial={both} />);
    openFor('Sample 2');
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    fireEvent.keyDown(screen.getByLabelText('Search students'), {
      key: 'Escape',
    });
    expect(latest.studentsByClass).toEqual({});
    openFor('Sample 2');
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Sample 2: 3 students' })
    );
    expect(latest.studentsByClass).toEqual({});
  });

  it('a class with students lacking a sign-in stays narrowed at Done', () => {
    render(<Harness initial={both} />);
    openFor('Sample 1');
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    expect(screen.getByRole('button', { name: 'Clear' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(latest.studentsByClass.c1).toEqual([ref('a'), ref('b'), ref('c')]);
  });

  it('Select all with a search checks only the matches', () => {
    render(<Harness initial={both} />);
    openFor('Sample 2');
    fireEvent.change(screen.getByLabelText('Search students'), {
      target: { value: 'so' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    expect(latest.studentsByClass.c2).toEqual([ref('e')]);
  });
});

describe('StudentPickMenu tour anchors', () => {
  it('answers both the dialog anchor and the shared trigger anchor', () => {
    render(
      <StudentPickMenu
        rosters={SAMPLE_ROSTERS}
        value={both}
        onChange={() => undefined}
        rowAnchor={(_id, i) =>
          tourFieldAttr(
            'writing.stepper-student-menu',
            'writing',
            `row-${i + 1}`
          )
        }
      />
    );
    const button = screen.getByRole('button', {
      name: 'Sample 2: All students',
    });
    expect(button.getAttribute('data-tour')).toBe('assign-students.trigger');
    expect(button.getAttribute('data-tour-field')).toBe('row-2');
    const own = document.querySelector(
      '[data-tour="writing.stepper-student-menu"][data-tour-widget-type="writing"][data-tour-field="row-2"]'
    );
    expect(own?.contains(button)).toBe(true);
  });
});

describe('StudentPickMenu live tour click', () => {
  it('opens the menu from a click step on the dialog anchor', async () => {
    render(
      <StudentPickMenu
        rosters={SAMPLE_ROSTERS}
        value={both}
        onChange={() => undefined}
        rowAnchor={(_id, i) =>
          tourFieldAttr(
            'writing.stepper-student-menu',
            'writing',
            `row-${i + 1}`
          )
        }
      />
    );
    const wrapper = document.querySelector<HTMLElement>(
      '[data-tour="writing.stepper-student-menu"]'
    );
    if (!wrapper) throw new Error('no anchor');
    await act(() =>
      performStep(
        wrapper,
        { action: 'click' },
        { instant: true, signal: new AbortController().signal }
      )
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
