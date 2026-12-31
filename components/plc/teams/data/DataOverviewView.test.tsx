import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type {
  LearningTargetList,
  PlcAssessmentAggregate,
  PlcGoal,
} from '@/types';
import { BUILT_IN_TEAM_TYPE_PRESETS } from '@/config/teamTypePresets';
import {
  AGGREGATES,
  ASSESSMENTS,
  LEARNING_TARGETS,
} from '@/components/plc/redesignMockup/fixtures';
import { AssessmentHeroView } from './DataOverviewSections';
import { DataOverviewView } from './DataOverviewView';
import { GoalView } from './GoalView';
import { ManageTargetsModal } from './ManageTargetsModal';
import { buildDataOverviewModel } from './dataOverviewModel';

vi.mock('@/components/quiz/targets/TargetPicker', () => ({
  TargetPickerBody: (props: {
    initial: unknown[];
    onApply: (tags: unknown[]) => void;
    onClose: () => void;
    draftList?: { plcId: string; list: LearningTargetList };
  }) => (
    <>
      {props.draftList?.list.targets
        .filter((t) => !t.archived)
        .map((t) => (
          <button
            key={t.id}
            onClick={() =>
              props.onApply([
                {
                  id: t.id,
                  kind: 'plc',
                  ownerId: props.draftList?.plcId,
                  label: t.label,
                },
              ])
            }
          >
            Pick {t.label}
          </button>
        ))}
      <button onClick={() => props.onApply(props.initial)}>Apply</button>
      <button onClick={props.onClose}>Back</button>
    </>
  ),
}));

const untag = (a: PlcAssessmentAggregate): PlcAssessmentAggregate => {
  const copy = { ...a };
  delete copy.perTarget;
  delete copy.perStandard;
  return copy;
};

function renderView(
  isLead: boolean,
  tagged: boolean,
  goal: React.ReactNode = null
) {
  const model = buildDataOverviewModel({
    aggregates: tagged ? AGGREGATES : AGGREGATES.map(untag),
    assessments: ASSESSMENTS,
    targets: LEARNING_TARGETS,
    teacherUids: ['t1'],
    heroRef: { kind: 'assessment', assessmentId: 'u3' },
  });
  const onManageTargets = vi.fn();
  render(
    <DataOverviewView
      model={model}
      isLead={isLead}
      cards={BUILT_IN_TEAM_TYPE_PRESETS.plc.cards}
      hero={null}
      goal={goal}
      strip={{
        nextMeeting: null,
        openItems: null,
        onOpenNote: vi.fn(),
        onViewItems: vi.fn(),
      }}
      onManageTargets={onManageTargets}
      onOpenAssessment={vi.fn()}
      onAllAssessments={vi.fn()}
    />
  );
  return { onManageTargets };
}

describe('DataOverviewView', () => {
  it('shows the mastery layer when questions are tagged', () => {
    renderView(true, true);
    expect(screen.getByText('Mastery by learning target')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Manage targets/ })).toBeTruthy();
  });

  it('gives an untagged lead a quiet tag prompt', () => {
    const { onManageTargets } = renderView(true, false);
    fireEvent.click(screen.getByRole('button', { name: 'Tag questions' }));
    expect(onManageTargets).toHaveBeenCalled();
  });

  it('never shows members an empty mastery state', () => {
    renderView(false, false);
    expect(screen.queryByText(/Tag questions/)).toBeNull();
    expect(screen.queryByText('Mastery by learning target')).toBeNull();
  });

  it('drops the goal column when the goal is shown as the hero', () => {
    renderView(true, true);
    const grid = screen.getByText('Recent assessments').closest('.gap-x-10');
    expect(grid?.className).not.toContain('lg:grid-cols');
  });

  it('keeps the goal column beside recent assessments otherwise', () => {
    renderView(true, true, <p>Goal card</p>);
    const grid = screen.getByText('Goal card').closest('.gap-x-10');
    expect(grid?.className).toContain('lg:grid-cols');
  });

  it('never compares classes or teachers', () => {
    renderView(true, true);
    expect(screen.queryByText(/class/i)).toBeNull();
  });
});

const GOAL: PlcGoal = {
  id: 'g1',
  title: 'Raise unit CFA scores',
  practices: [],
  order: 0,
  createdBy: 't1',
  createdAt: 1,
  updatedAt: 1,
};

describe('GoalView coach', () => {
  it('sends the goal and shows only suggestions for missed criteria', async () => {
    const coach = vi.fn().mockResolvedValue({
      criteria: [
        { id: 'a', label: 'Time frame', met: false, reason: 'No date.' },
        { id: 'b', label: 'Named measure', met: true, reason: '' },
      ],
      suggestions: [{ criterionId: 'a', suggestedEdit: 'By May 2027,' }],
    });
    render(<GoalView goal={GOAL} practices={[]} isLead coach={coach} />);
    fireEvent.click(screen.getByRole('button', { name: /Check this goal/ }));
    expect(await screen.findByText('By May 2027,')).toBeTruthy();
    expect(coach).toHaveBeenCalledWith({ title: 'Raise unit CFA scores' });
    expect(screen.getByText('No date.')).toBeTruthy();
  });

  it('refuses an empty goal', () => {
    const coach = vi.fn();
    render(
      <GoalView
        goal={{ ...GOAL, title: '  ' }}
        practices={[]}
        isLead
        coach={coach}
      />
    );
    const button = screen.getByRole('button', { name: /Check this goal/ });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    expect(coach).not.toHaveBeenCalled();
  });

  it('hides the coach from members', () => {
    render(
      <GoalView goal={GOAL} practices={[]} isLead={false} coach={vi.fn()} />
    );
    expect(
      screen.queryByRole('button', { name: /Check this goal/ })
    ).toBeNull();
  });
});

describe('GoalView meter', () => {
  it('draws the meter only when now and goal numbers are set', () => {
    const { rerender } = render(
      <GoalView goal={GOAL} practices={[]} isLead={false} />
    );
    expect(screen.queryByTestId('goal-meter')).toBeNull();
    rerender(
      <GoalView
        goal={{ ...GOAL, baseline: 58, current: 64, target: 80 }}
        practices={[]}
        isLead={false}
      />
    );
    expect(screen.getByTestId('goal-meter')).toBeTruthy();
  });
});

describe('GoalView pinned label', () => {
  it('labels a pinned goal hero and leaves the card unlabelled', () => {
    const { rerender } = render(
      <GoalView
        goal={GOAL}
        practices={[]}
        isLead={false}
        hero
        pinned
        pinnedBy="Priya Shah"
      />
    );
    expect(screen.getByText('Pinned by Priya Shah')).toBeTruthy();
    rerender(
      <GoalView goal={GOAL} practices={[]} isLead={false} hero pinned />
    );
    expect(screen.getByText('Pinned')).toBeTruthy();
    rerender(<GoalView goal={GOAL} practices={[]} isLead={false} />);
    expect(screen.queryByText(/Pinned/)).toBeNull();
  });
});

describe('AssessmentHeroView pinned label', () => {
  const featured = () => {
    const model = buildDataOverviewModel({
      aggregates: AGGREGATES,
      assessments: ASSESSMENTS,
      targets: LEARNING_TARGETS,
      teacherUids: ['t1'],
      heroRef: { kind: 'assessment', assessmentId: 'u3' },
    });
    if (!model.featured) throw new Error('no featured assessment');
    return model.featured;
  };

  it('names who pinned it, or just says Pinned', () => {
    const f = featured();
    const { rerender } = render(
      <AssessmentHeroView
        featured={f}
        newer={null}
        isLead={false}
        onOpenResults={vi.fn()}
        pinnedBy="Priya Shah"
      />
    );
    expect(screen.getByText(/Pinned by Priya Shah/)).toBeTruthy();
    rerender(
      <AssessmentHeroView
        featured={f}
        newer={null}
        isLead={false}
        onOpenResults={vi.fn()}
      />
    );
    expect(screen.queryByText(/Pinned by/)).toBeNull();
    expect(screen.getByText(/Pinned/)).toBeTruthy();
  });
});

describe('ManageTargetsModal', () => {
  it('saves cutoffs and archives a removed target on today’s list', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <ManageTargetsModal
        list={{ targets: LEARNING_TARGETS, updatedAt: 1 }}
        questionSets={[]}
        selectedSetId={null}
        onSelectSet={vi.fn()}
        onSave={onSave}
        onClose={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Remove 7.RP.1' }));
    fireEvent.change(screen.getByLabelText(/Proficient at/), {
      target: { value: '85' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(onSave).toHaveBeenCalled());
    const saved = onSave.mock.calls[0][0] as LearningTargetList;
    expect(saved.masteryCutoffs).toEqual({ proficient: 85, approaching: 60 });
    expect(saved.targets.find((t) => t.id === '7.RP.1')?.archived).toBe(true);
  });

  it('refuses cutoffs where approaching exceeds proficient', async () => {
    const onSave = vi.fn();
    render(
      <ManageTargetsModal
        list={{ targets: LEARNING_TARGETS, updatedAt: 1 }}
        questionSets={[]}
        selectedSetId={null}
        onSelectSet={vi.fn()}
        onSave={onSave}
        onClose={vi.fn()}
      />
    );
    fireEvent.change(screen.getByLabelText(/Approaching at/), {
      target: { value: '90' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe('AssessmentHeroView item analysis', () => {
  it('explains hidden questions when too few students submitted', () => {
    const { featured } = buildDataOverviewModel({
      aggregates: AGGREGATES.map((a) => ({
        ...a,
        perQuestion: a.perQuestion.map((q) => ({ ...q, servedCount: 2 })),
      })),
      assessments: ASSESSMENTS,
      targets: LEARNING_TARGETS,
      teacherUids: ['t1'],
      heroRef: { kind: 'assessment', assessmentId: 'u3' },
    });
    if (!featured) throw new Error('no featured assessment');
    render(
      <AssessmentHeroView
        featured={featured}
        newer={null}
        isLead={false}
        onOpenResults={vi.fn()}
      />
    );
    expect(
      screen.getByText(
        'Results for each question show after 5 students submit.'
      )
    ).toBeInTheDocument();
  });
});

describe('ManageTargetsModal question tagging', () => {
  const sets = [
    {
      assessmentId: 'u1',
      title: 'Unit 1',
      quizGroupId: 'g1',
      questions: [
        {
          questionId: 'q1',
          text: 'Solve 2x = 4',
          targetId: null,
          targetIds: [],
        },
        {
          questionId: 'q2',
          text: 'Gone from the quiz',
          targetId: '7.RP.1',
          targetIds: ['7.RP.1', '7.RP.2a'],
        },
      ],
    },
  ];
  const tag = (id: string) => ({
    id,
    kind: 'plc' as const,
    code: id,
    label: id,
  });
  const renderModal = ({
    save = vi.fn().mockResolvedValue(undefined),
    groupId = 'g1',
    onClose = vi.fn(),
    onSave = vi.fn().mockResolvedValue(undefined),
  } = {}) => {
    render(
      <ManageTargetsModal
        list={{ targets: LEARNING_TARGETS, updatedAt: 1 }}
        questionSets={sets}
        selectedSetId="u1"
        onSelectSet={vi.fn()}
        onSave={onSave}
        onClose={onClose}
        tagEditor={{
          plcId: 'p1',
          groupId,
          tagsOf: new Map([['q1', [tag('7.RP.1')]]]),
          save,
        }}
      />
    );
    return { save, onClose, onSave };
  };
  const addTarget = (label: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'Add target' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Target' }), {
      target: { value: label },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  };
  const rowButton = () =>
    screen.getByRole('button', { name: /Learning targets for Q1/ });

  it('offers a picker only for questions in an editable quiz', () => {
    renderModal();
    expect(rowButton()).toHaveAccessibleName('Learning targets for Q1: 7.RP.1');
    expect(
      screen.queryByRole('button', { name: /Learning targets for Q2/ })
    ).toBeNull();
    expect(screen.queryByText(/Add targets in the quiz editor/)).toBeNull();
    expect(screen.getByText('2 of 2 tagged')).toBeInTheDocument();
  });

  it('counts a question under each of its targets', () => {
    renderModal();
    const row = screen.getByText('7.RP.2a').closest('tr');
    expect(row).toHaveTextContent('1');
  });

  it('ignores an editor loaded for another quiz', () => {
    renderModal({ groupId: 'g2' });
    expect(
      screen.queryByRole('button', { name: /Learning targets for Q1/ })
    ).toBeNull();
  });

  it('shows the picker inside the dialog and Escape goes back', () => {
    const { onClose } = renderModal();
    fireEvent.click(rowButton());
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.queryByText('Cutoffs')).toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText('Cutoffs')).toBeInTheDocument();
    expect(rowButton()).toHaveFocus();
  });

  it('closes an open picker when a duplicate quiz takes its place', () => {
    const modal = (selected: 'u1' | 'u2', groupId: string) => (
      <ManageTargetsModal
        list={{ targets: LEARNING_TARGETS, updatedAt: 1 }}
        questionSets={[
          sets[0],
          { ...sets[0], assessmentId: 'u2', quizGroupId: 'g2' },
        ]}
        selectedSetId={selected}
        onSelectSet={vi.fn()}
        onSave={vi.fn()}
        onClose={vi.fn()}
        tagEditor={{
          plcId: 'p1',
          groupId,
          tagsOf: new Map([['q1', [tag('7.RP.1')]]]),
          save: vi.fn(),
        }}
      />
    );
    const { rerender } = render(modal('u1', 'g1'));
    fireEvent.click(rowButton());
    rerender(modal('u2', 'g2'));
    expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull();
    expect(screen.getByText('Cutoffs')).toBeInTheDocument();
  });

  it('shows the save failure on the row', async () => {
    const { save } = renderModal({
      save: vi.fn().mockRejectedValue(new Error('offline')),
    });
    fireEvent.click(rowButton());
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Save failed');
    expect(save).toHaveBeenCalledWith('q1', [tag('7.RP.1')], [tag('7.RP.1')]);
  });

  it('offers added targets and leaves out archived ones', () => {
    renderModal();
    const [first] = LEARNING_TARGETS;
    addTarget('I can graph a line');
    fireEvent.click(
      screen.getByRole('button', { name: `Remove ${first.code}` })
    );
    fireEvent.click(rowButton());
    expect(
      screen.getByRole('button', { name: 'Pick I can graph a line' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: `Pick ${first.label}` })
    ).toBeNull();
  });

  it('saves the target list before tagging an unsaved target', async () => {
    const order: string[] = [];
    const { save, onSave } = renderModal({
      onSave: vi.fn(() => {
        order.push('list');
        return Promise.resolve();
      }),
      save: vi.fn(() => {
        order.push('tag');
        return Promise.resolve();
      }),
    });
    addTarget('I can graph a line');
    fireEvent.click(rowButton());
    fireEvent.click(
      screen.getByRole('button', { name: 'Pick I can graph a line' })
    );
    await vi.waitFor(() => expect(save).toHaveBeenCalled());
    expect(order).toEqual(['list', 'tag']);
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        targets: expect.arrayContaining([
          expect.objectContaining({ label: 'I can graph a line' }),
        ]) as unknown,
      })
    );
  });

  it('tags a saved target without saving the list', async () => {
    const { save, onSave } = renderModal();
    addTarget('I can graph a line');
    fireEvent.click(rowButton());
    fireEvent.click(
      screen.getByRole('button', {
        name: `Pick ${LEARNING_TARGETS[0].label}`,
      })
    );
    await vi.waitFor(() => expect(save).toHaveBeenCalled());
    expect(onSave).not.toHaveBeenCalled();
  });

  it('does not tag when the target list cannot be saved', async () => {
    const { save } = renderModal({
      onSave: vi.fn().mockRejectedValue(new Error('offline')),
    });
    addTarget('I can graph a line');
    fireEvent.click(rowButton());
    fireEvent.click(
      screen.getByRole('button', { name: 'Pick I can graph a line' })
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Save failed');
    expect(save).not.toHaveBeenCalled();
  });

  const pick = async (label: string, save: ReturnType<typeof vi.fn>) => {
    const calls = save.mock.calls.length;
    fireEvent.click(rowButton());
    fireEvent.click(screen.getByRole('button', { name: `Pick ${label}` }));
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(calls + 1));
    await vi.waitFor(() =>
      expect(rowButton()).not.toHaveAttribute('aria-disabled')
    );
  };
  const listSaved = (onSave: ReturnType<typeof vi.fn>, call: number) =>
    (onSave.mock.calls[call][0] as LearningTargetList).targets;
  const labelled = (targets: LearningTargetList['targets'], label: string) =>
    targets.filter((t) => t.label === label);

  it('keeps a removed target when tagging and then cancelling', async () => {
    const { save, onSave, onClose } = renderModal();
    const [first] = LEARNING_TARGETS;
    fireEvent.click(
      screen.getByRole('button', { name: `Remove ${first.code}` })
    );
    addTarget('Target B');
    await pick('Target B', save);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
    expect(onSave).toHaveBeenCalledTimes(1);
    const targets = listSaved(onSave, 0);
    expect(targets.find((t) => t.id === first.id)?.archived).toBeFalsy();
    expect(labelled(targets, 'Target B')).toHaveLength(1);
  });

  it('saves only the picked one of two new targets', async () => {
    const { save, onSave } = renderModal();
    addTarget('Target B');
    addTarget('Target C');
    await pick('Target B', save);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(labelled(listSaved(onSave, 0), 'Target B')).toHaveLength(1);
    expect(labelled(listSaved(onSave, 0), 'Target C')).toHaveLength(0);
  });

  it('keeps one copy of a picked target through the footer Save', async () => {
    const { save, onSave } = renderModal();
    addTarget('Target B');
    addTarget('Target C');
    await pick('Target B', save);
    await pick('Target C', save);
    expect(labelled(listSaved(onSave, 1), 'Target B')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(onSave).toHaveBeenCalledTimes(3));
    expect(labelled(listSaved(onSave, 2), 'Target B')).toHaveLength(1);
    expect(labelled(listSaved(onSave, 2), 'Target C')).toHaveLength(1);
  });

  it('adds a picked target on top of what another lead saved', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const onSave = vi.fn().mockResolvedValue(undefined);
    const modal = (targets: LearningTargetList['targets']) => (
      <ManageTargetsModal
        list={{ targets, updatedAt: 1 }}
        questionSets={sets}
        selectedSetId="u1"
        onSelectSet={vi.fn()}
        onSave={onSave}
        onClose={vi.fn()}
        tagEditor={{
          plcId: 'p1',
          groupId: 'g1',
          tagsOf: new Map([['q1', [tag('7.RP.1')]]]),
          save,
        }}
      />
    );
    const { rerender } = render(modal(LEARNING_TARGETS));
    addTarget('Target B');
    rerender(
      modal([
        ...LEARNING_TARGETS,
        { id: 'theirs', label: 'Theirs', createdAt: 1, updatedAt: 1 },
      ])
    );
    await pick('Target B', save);
    expect(labelled(listSaved(onSave, 0), 'Theirs')).toHaveLength(1);
    expect(labelled(listSaved(onSave, 0), 'Target B')).toHaveLength(1);
  });
});
