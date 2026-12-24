import { fireEvent, render, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  buildAssignedInput,
  deriveAssignedStatus,
  type AssignedClassInput,
  type AssignedResponse,
} from '@/utils/assignedStatus';
import { AssignedSplitRows } from './AssignedSplitRows';

vi.mock('../excludedStudentCount', () => ({
  useExcludedStudentCount: () => 0,
}));

const statusOf = () =>
  deriveAssignedStatus(
    {
      id: 'a',
      kind: 'quiz',
      title: 'Cells',
      status: 'active',
      createdAt: 0,
      perClass: true,
      classes: [closed('c1', 'Period 1'), closed('c2', 'Period 2')],
      closedAt: null,
      doneAt: null,
      openAt: null,
      closeAt: null,
      viewOnly: false,
      needsGrading: 0,
      publishesScores: true,
      scoresPublished: true,
    },
    10
  );

const closed = (key: string, label: string): AssignedClassInput => ({
  key,
  label,
  access: { state: 'closed', openAt: null, closeAt: null, closedAt: 1 },
  started: 1,
  submitted: 1,
  total: 1,
  bell: null,
});

describe('AssignedSplitRows', () => {
  it('opens Results on the class of the row it was selected on', () => {
    const onResults = vi.fn();
    const status = statusOf();
    const { container } = render(
      <AssignedSplitRows
        title="Cells"
        status={status}
        now={10}
        classKey={null}
        index={0}
        tourWidgetType="quiz"
        viewOnly={false}
        busy={false}
        canPause
        onResults={onResults}
        onClassAction={vi.fn()}
        menuActions={[]}
      />
    );
    const buttons = within(container).getAllByRole('button', {
      name: /Results/,
    });
    fireEvent.click(buttons[buttons.length - 1]);
    expect(onResults).toHaveBeenCalledWith('c2');
  });

  it('brings Settings into view when a teacher opens it, never on arrival', () => {
    localStorage.clear();
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const { getByRole } = render(
      <AssignedSplitRows
        title="Cells"
        status={statusOf()}
        now={10}
        classKey={null}
        index={0}
        tourWidgetType="quiz"
        viewOnly={false}
        busy={false}
        canPause
        onClassAction={vi.fn()}
        menuActions={[]}
        settings={[{ label: 'Attempts', value: '2' }]}
      />
    );
    const toggle = getByRole('button', { name: 'Details' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(scroll).not.toHaveBeenCalled();
    fireEvent.click(toggle);
    expect(scroll).not.toHaveBeenCalled();
    fireEvent.click(toggle);
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it('brings an open Settings list below the edge into view instead of closing it', () => {
    localStorage.clear();
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const { getByRole, getByText, getByTestId } = render(
      <div data-testid="page" style={{ overflowY: 'auto' }}>
        <AssignedSplitRows
          title="Cells"
          status={statusOf()}
          now={10}
          classKey={null}
          index={0}
          tourWidgetType="quiz"
          viewOnly={false}
          busy={false}
          canPause
          onClassAction={vi.fn()}
          menuActions={[]}
          settings={[{ label: 'Attempts', value: '2' }]}
        />
      </div>
    );
    const toggle = getByRole('button', { name: 'Details' });
    const card = document.getElementById(
      toggle.getAttribute('aria-controls') ?? ''
    );
    if (!card) throw new Error('no settings list');
    let top = 500;
    getByTestId('page').getBoundingClientRect = () =>
      new DOMRect(0, 0, 300, 400);
    card.getBoundingClientRect = () => new DOMRect(0, top, 300, 100);
    fireEvent.click(toggle);
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(getByText('Attempts')).toBeTruthy();
    top = 200;
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it("shows each closed class's own number to grade, and none at zero", () => {
    const row = (label: string) => ({
      state: 'closed' as const,
      label,
      openAt: null,
      closeAt: null,
      closedAt: 1,
      bellPeriodId: null,
      verified: true,
    });
    const essay = (classId: string, needsGrade: boolean) => ({
      classId,
      started: true,
      submitted: true,
      needsGrade,
    });
    const show = (responses: AssignedResponse[]) => {
      const status = deriveAssignedStatus(
        buildAssignedInput(
          {
            id: 'a',
            status: 'active',
            createdAt: 0,
            periodAccess: { c1: row('P1'), c2: row('P2'), c3: row('P3') },
          },
          {
            kind: 'writing',
            title: 'Essay',
            viewOnly: false,
            publishesScores: true,
            scoresPublished: false,
          },
          { responses, needsGrading: 3 }
        ),
        10
      );
      const { getAllByRole, unmount } = render(
        <AssignedSplitRows
          title="Essay"
          status={status}
          now={10}
          classKey={null}
          index={0}
          tourWidgetType="writing"
          viewOnly={false}
          busy={false}
          canPause
          onResults={vi.fn()}
          gradeCount={3}
          onClassAction={vi.fn()}
          menuActions={[]}
        />
      );
      const labels = getAllByRole('button', { name: /Grade/ }).map(
        (b) => b.textContent
      );
      unmount();
      return labels;
    };
    expect(
      show([
        essay('c1', true),
        essay('c1', true),
        essay('c2', true),
        essay('c2', false),
      ])
    ).toEqual(['Grade (2)', 'Grade (1)', 'Grade']);
    expect(show([{ classId: 'c1', started: true, submitted: true }])).toEqual([
      'Grade',
      'Grade',
      'Grade',
    ]);
  });
});
