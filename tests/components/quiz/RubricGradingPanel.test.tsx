import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';

import { RubricScoringPanel } from '@/components/widgets/QuizWidget/components/RubricScoringPanel';
import { AuthContext } from '@/context/AuthContextValue';
import { mockAuth } from '@/components/student/studentMocks';
import type { AuthContextType } from '@/context/AuthContextValue';
import type {
  Rubric,
  RubricLevelOrder,
  WrittenAnswerRubricScore,
} from '@/types';

const rubric: Rubric = {
  id: 'r1',
  title: 'Essay rubric',
  createdAt: 0,
  updatedAt: 0,
  criteria: [
    {
      id: 'c1',
      name: 'Thesis',
      description: 'Clarity of the claim',
      levels: [
        { id: 'c1l1', label: 'Below', points: 1, description: 'No thesis' },
        { id: 'c1l2', label: 'Meets', points: 3 },
        { id: 'c1l3', label: 'Exceeds', points: 4 },
      ],
    },
    {
      id: 'c2',
      name: 'Evidence',
      levels: [
        { id: 'c2l1', label: 'Below', points: 1 },
        { id: 'c2l2', label: 'Meets', points: 2 },
      ],
    },
  ],
};

let renders = 0;

const renderPanel = (
  opts: {
    order?: RubricLevelOrder;
    updateAccountPreferences?: AuthContextType['updateAccountPreferences'];
    hideTotal?: boolean;
    autoAdvance?: boolean;
    openNext?: boolean;
    initialScores?: WrittenAnswerRubricScore[];
    tagCounts?: Record<string, number>;
  } = {}
) => {
  const onChange = vi.fn<(s: WrittenAnswerRubricScore[], p: number) => void>();
  const auth: AuthContextType = {
    ...mockAuth,
    canAccessFeature: () => true,
    rubricLevelOrder: opts.order ?? 'high-first',
    rubricAutoAdvance: opts.autoAdvance ?? false,
    rubricOpenNext: opts.openNext ?? true,
    updateAccountPreferences:
      opts.updateAccountPreferences ?? vi.fn().mockResolvedValue(undefined),
  };
  render(
    <AuthContext.Provider value={auth}>
      <RubricScoringPanel
        rubric={{ ...rubric, id: `r${++renders}` }}
        maxPoints={6}
        onChange={onChange}
        hideTotal={opts.hideTotal}
        initialScores={opts.initialScores}
        tagCounts={opts.tagCounts}
        onJumpToTagged={vi.fn()}
      />
    </AuthContext.Provider>
  );
  return { onChange };
};

const openCriterion = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${name}`) }));

const levelButtons = (criterionName: string) =>
  within(
    screen.getByRole('group', { name: new RegExp(criterionName) })
  ).getAllByRole('button', { pressed: false });

describe('RubricGradingPanel', () => {
  it('puts the tagged highlight count in the comment button', () => {
    renderPanel({ tagCounts: { c1: 2 } });
    const thesis = screen.getByRole('group', { name: /Thesis/ });
    const bubble = within(thesis).getByRole('button', {
      name: /highlights as evidence for Thesis/,
    });
    expect(bubble.textContent).toBe('2');
    expect(
      within(thesis).queryByRole('button', { name: /note for Thesis/ })
    ).toBeNull();
    const evidence = screen.getByRole('group', { name: /Evidence/ });
    expect(
      within(evidence).queryByRole('button', { name: /evidence for/ })
    ).toBeNull();
  });

  it('shows a scored category as points out of its top level', () => {
    renderPanel({
      initialScores: [{ criterionId: 'c1', levelId: 'c1l1', points: 1 }],
    });
    const thesis = screen.getByRole('group', { name: /Thesis/ });
    expect(within(thesis).getByText('/4')).toBeTruthy();
  });

  it('shows collapsed point buttons, highest first by default', () => {
    renderPanel();
    expect(
      levelButtons('Thesis').map((b) => b.getAttribute('aria-label'))
    ).toEqual(['Exceeds, 4 pts', 'Meets, 3 pts', 'Below, 1 pt']);
  });

  it('shows lowest first when the teacher prefers it', () => {
    renderPanel({ order: 'low-first' });
    expect(
      levelButtons('Thesis').map((b) => b.getAttribute('aria-label'))
    ).toEqual(['Below, 1 pt', 'Meets, 3 pts', 'Exceeds, 4 pts']);
  });

  it('saves the order switch to the teacher preferences', () => {
    const updateAccountPreferences = vi.fn().mockResolvedValue(undefined);
    renderPanel({ updateAccountPreferences });
    fireEvent.click(screen.getByRole('button', { name: 'Rubric settings' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Lowest' }));
    expect(updateAccountPreferences).toHaveBeenCalledWith({
      rubricLevelOrder: 'low-first',
    });
  });

  const openMenuAt = (rect: Partial<DOMRect>, size = { w: 320, h: 146 }) => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(
      size.w
    );
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(
      size.h
    );
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(
      size.h
    );
    const gear = screen.getByRole('button', { name: 'Rubric settings' });
    gear.getBoundingClientRect = () => rect as DOMRect;
    fireEvent.click(gear);
    return {
      gear,
      menu: screen.getByRole('dialog', { name: 'Rubric settings' }),
    };
  };

  it('renders the settings menu outside the panel, right-aligned under the gear', () => {
    renderPanel();
    const { gear, menu } = openMenuAt({
      top: 100,
      bottom: 132,
      left: 900,
      right: 928,
    });
    expect(menu.parentElement).toBe(document.body);
    expect(menu.style.left).toBe('608px');
    expect(menu.style.top).toBe('136px');
    fireEvent.pointerDown(
      screen.getByRole('switch', { name: 'Auto-advance to next category' })
    );
    expect(menu).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(
      screen.queryByRole('dialog', { name: 'Rubric settings' })
    ).not.toBeInTheDocument();
    expect(gear).toHaveFocus();
    vi.restoreAllMocks();
  });

  it('keeps the settings menu inside the screen and flips it above when low', () => {
    renderPanel();
    const { menu } = openMenuAt({
      top: window.innerHeight - 40,
      bottom: window.innerHeight - 8,
      left: 10,
      right: 38,
    });
    expect(menu.style.left).toBe('8px');
    expect(menu.style.top).toBe('');
    expect(menu.style.bottom).toBe('44px');
    vi.restoreAllMocks();
  });

  it('saves the jump switch and disables Auto-open while it is off', () => {
    const updateAccountPreferences = vi.fn().mockResolvedValue(undefined);
    renderPanel({ updateAccountPreferences });
    fireEvent.click(screen.getByRole('button', { name: 'Rubric settings' }));
    expect(
      screen.getByRole('switch', { name: 'Auto-open next category' })
    ).toBeDisabled();
    fireEvent.click(
      screen.getByRole('switch', { name: 'Auto-advance to next category' })
    );
    expect(updateAccountPreferences).toHaveBeenCalledWith({
      rubricAutoAdvance: true,
    });
  });

  it('opens the first unscored criterion when jump and open next are on', () => {
    renderPanel({
      autoAdvance: true,
      initialScores: [{ criterionId: 'c1', levelId: 'c1l2', points: 3 }],
    });
    expect(screen.getByRole('button', { name: /^Evidence/ })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    expect(screen.getByRole('button', { name: /^Thesis/ })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
  });

  it('closes a scored criterion and opens the next one', () => {
    renderPanel({ autoAdvance: true });
    expect(screen.getByRole('button', { name: /^Thesis/ })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    fireEvent.click(screen.getByRole('button', { name: /^3\s*Meets/ }));
    expect(screen.getByRole('button', { name: /^Thesis/ })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expect(screen.getByRole('button', { name: /^Evidence/ })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
  });

  it('keeps criteria closed when open next is off', () => {
    renderPanel({ autoAdvance: true, openNext: false });
    expect(screen.getByRole('button', { name: /^Thesis/ })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Meets, 3 pts' }));
    expect(screen.getByRole('button', { name: /^Evidence/ })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
  });

  it('does not move on when a scored criterion is changed', () => {
    renderPanel({
      autoAdvance: true,
      initialScores: [{ criterionId: 'c1', levelId: 'c1l2', points: 3 }],
    });
    openCriterion('Thesis');
    fireEvent.click(screen.getByRole('button', { name: /^4\s*Exceeds/ }));
    expect(screen.getByRole('button', { name: /^Thesis/ })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
  });

  it('selects a level, then deselects it on a second tap', () => {
    const { onChange } = renderPanel();
    const meets = screen.getByRole('button', { name: 'Meets, 3 pts' });
    fireEvent.click(meets);
    expect(onChange).toHaveBeenLastCalledWith(
      [{ criterionId: 'c1', levelId: 'c1l2', points: 3 }],
      3
    );
    expect(meets).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(meets);
    expect(onChange).toHaveBeenLastCalledWith([], 0);
    expect(meets).toHaveAttribute('aria-pressed', 'false');
  });

  it('snaps a score that sits off its level to the level points instead of clearing it', () => {
    const { onChange } = renderPanel({
      initialScores: [{ criterionId: 'c1', levelId: 'c1l2', points: 2.5 }],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Meets, 3 pts' }));
    expect(onChange).toHaveBeenLastCalledWith(
      [{ criterionId: 'c1', levelId: 'c1l2', points: 3 }],
      3
    );
  });

  it('forgets open criteria once the hosting grader closes', async () => {
    const { useForgetOpenCriteriaOnUnmount } =
      await import('@/hooks/useRubricOpenCriteriaMemory');
    const Host = () => {
      useForgetOpenCriteriaOnUnmount();
      return (
        <RubricScoringPanel
          rubric={{ ...rubric, id: 'remembered' }}
          maxPoints={6}
          onChange={vi.fn()}
        />
      );
    };
    const auth: AuthContextType = {
      ...mockAuth,
      canAccessFeature: () => true,
      rubricLevelOrder: 'high-first',
      rubricAutoAdvance: false,
      rubricOpenNext: true,
      updateAccountPreferences: vi.fn().mockResolvedValue(undefined),
    };
    const mount = () =>
      render(
        <AuthContext.Provider value={auth}>
          <Host />
        </AuthContext.Provider>
      );
    const first = mount();
    openCriterion('Thesis');
    first.unmount();
    mount();
    expect(screen.getByRole('button', { name: /^Thesis/ })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
  });

  it('shows criterion and level descriptions only when expanded', () => {
    renderPanel();
    expect(screen.queryByText('Clarity of the claim')).toBeNull();
    expect(screen.queryByText('No thesis')).toBeNull();
    openCriterion('Thesis');
    expect(screen.getByText('Clarity of the claim')).toBeInTheDocument();
    expect(screen.getByText('No thesis')).toBeInTheDocument();
  });

  it('expands and collapses every criterion at once', () => {
    renderPanel();
    fireEvent.click(
      screen.getByRole('button', { name: 'Expand all criteria' })
    );
    expect(screen.getByText('No thesis')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { expanded: true }).length).toBe(2);
    fireEvent.click(
      screen.getByRole('button', { name: 'Collapse all criteria' })
    );
    expect(screen.queryByText('No thesis')).toBeNull();
  });

  it('has no per-criterion score box', () => {
    renderPanel();
    openCriterion('Thesis');
    expect(screen.queryByLabelText('Score for Thesis')).toBeNull();
  });

  it('opens the full rubric as a table', () => {
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: /View rubric/ }));
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(2);
    expect(
      within(table).getByRole('rowheader', { name: /Thesis/ })
    ).toBeInTheDocument();
  });
});

describe('applyRubricEdit', () => {
  it('swaps the rubric into matching questions and resets their points', async () => {
    const { applyRubricEdit } = await import('@/utils/rubricPoints');
    const edited = {
      ...rubric,
      criteria: rubric.criteria.map((c) =>
        c.id === 'c2'
          ? {
              ...c,
              levels: [...c.levels, { id: 'c2l3', label: 'Top', points: 5 }],
            }
          : c
      ),
    };
    const out = applyRubricEdit(
      [
        { id: 'q1', rubricId: 'lib1', rubricSnapshot: rubric, points: 6 },
        { id: 'q2', points: 3 },
      ],
      edited
    );
    expect(out.changed).toBe(true);
    expect(out.libraryIds).toEqual(['lib1']);
    expect(out.questions[0]).toMatchObject({
      rubricSnapshot: edited,
      points: 9,
    });
    expect(out.questions[1]).toEqual({ id: 'q2', points: 3 });
  });

  it('leaves a modified copy with renamed criteria alone', async () => {
    const { applyRubricEdit } = await import('@/utils/rubricPoints');
    const modified = {
      ...rubric,
      criteria: rubric.criteria.map((c) => ({ ...c, id: `${c.id}-mod-1` })),
    };
    const out = applyRubricEdit(
      [{ id: 'q1', rubricSnapshot: rubric, modifiedRubricSnapshot: modified }],
      { ...rubric, title: 'Renamed' }
    );
    expect(out.questions[0].rubricSnapshot?.title).toBe('Renamed');
    expect(out.questions[0].modifiedRubricSnapshot).toBe(modified);
  });
});

describe('rescoreRubricGrades', () => {
  it('moves picked levels to their new points and leaves overrides', async () => {
    const { rescoreRubricGrades } = await import('@/utils/rubricPoints');
    const after = {
      ...rubric,
      criteria: rubric.criteria.map((c) =>
        c.id === 'c1'
          ? {
              ...c,
              levels: c.levels.map((l) =>
                l.id === 'c1l2' ? { ...l, points: 3.5 } : l
              ),
            }
          : c
      ),
    };
    const grade = (points: number) => ({
      pointsAwarded: points + 2,
      gradedBy: 't',
      gradedAt: 1,
      rubricScores: [
        { criterionId: 'c1', levelId: 'c1l2', points },
        { criterionId: 'c2', levelId: 'c2l2', points: 2 },
      ],
    });
    const out = rescoreRubricGrades(rubric, after, {
      q1: grade(3),
      q2: grade(2.5),
    });
    expect(out).toHaveLength(1);
    expect(out[0][0]).toBe('q1');
    expect(out[0][1].pointsAwarded).toBe(5.5);
    expect(out[0][1].rubricScores?.[0].points).toBe(3.5);
  });

  it('caps a score on a removed level at the row max and keeps lower ones', async () => {
    const { rescoreRubricGrades } = await import('@/utils/rubricPoints');
    const after = {
      ...rubric,
      criteria: rubric.criteria.map((c) =>
        c.id === 'c1'
          ? { ...c, levels: c.levels.filter((l) => l.id !== 'c1l3') }
          : c
      ),
    };
    const grade = (levelId: string, points: number) => ({
      pointsAwarded: points + 2,
      gradedBy: 't',
      gradedAt: 1,
      rubricScores: [
        { criterionId: 'c1', levelId, points },
        { criterionId: 'c2', levelId: 'c2l2', points: 2 },
      ],
    });
    const out = rescoreRubricGrades(rubric, after, {
      top: grade('c1l3', 4),
      low: grade('c1l1', 1),
    });
    expect(out).toHaveLength(1);
    expect(out[0][0]).toBe('top');
    expect(out[0][1].rubricScores?.[0]).toEqual({
      criterionId: 'c1',
      levelId: 'c1l3',
      points: 3,
    });
    expect(out[0][1].pointsAwarded).toBe(5);
  });
});

describe('Full rubric table editing', () => {
  it('edits a level description and saves the rubric', async () => {
    const onSave = vi
      .fn<(r: Rubric) => Promise<void>>()
      .mockResolvedValue(undefined);
    const { RubricTableModal } =
      await import('@/components/widgets/QuizWidget/components/RubricTableModal');
    render(
      <RubricTableModal
        rubric={rubric}
        order="high-first"
        onOrderChange={vi.fn()}
        scores={new Map()}
        onClose={vi.fn()}
        onSave={onSave}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Edit/ }));
    fireEvent.change(screen.getByLabelText('Category 1 name'), {
      target: { value: 'Claim' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0].criteria[0].name).toBe('Claim');
  });

  it('blocks saving when two levels share points', async () => {
    const { RubricTableModal } =
      await import('@/components/widgets/QuizWidget/components/RubricTableModal');
    render(
      <RubricTableModal
        rubric={rubric}
        order="high-first"
        onOrderChange={vi.fn()}
        scores={new Map()}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Edit/ }));
    fireEvent.change(screen.getByLabelText('Category 2 level 1 points'), {
      target: { value: '1' },
    });
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('keeps the level points when a points field is cleared', async () => {
    const onSave = vi
      .fn<(r: Rubric) => Promise<void>>()
      .mockResolvedValue(undefined);
    const { RubricTableModal } =
      await import('@/components/widgets/QuizWidget/components/RubricTableModal');
    render(
      <RubricTableModal
        rubric={rubric}
        order="high-first"
        onOrderChange={vi.fn()}
        scores={new Map()}
        onClose={vi.fn()}
        onSave={onSave}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Edit/ }));
    const field = screen.getByLabelText('Category 2 level 1 points');
    fireEvent.change(field, { target: { value: '' } });
    expect(field).toHaveValue(null);
    fireEvent.blur(field);
    expect(field).toHaveValue(2);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(
      onSave.mock.calls[0][0].criteria[1].levels.map((l) => l.points)
    ).toEqual([1, 2]);
  });

  it('adds and removes criteria and levels in the builder table', async () => {
    const onSave = vi
      .fn<(r: Rubric) => Promise<void>>()
      .mockResolvedValue(undefined);
    const onClose = vi.fn();
    const shared: Rubric = {
      ...rubric,
      criteria: rubric.criteria.map((c) => ({
        ...c,
        levels: c.levels.slice(0, 2).map((l, i) => ({
          ...l,
          label: i ? 'Meets' : 'Below',
        })),
      })),
    };
    const { RubricTableModal } =
      await import('@/components/widgets/QuizWidget/components/RubricTableModal');
    render(
      <RubricTableModal
        rubric={shared}
        order="high-first"
        onOrderChange={vi.fn()}
        scores={new Map()}
        onClose={onClose}
        onSave={onSave}
        initialEditing
        editStructure
        saveLabel="Done"
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add level' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add category' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove category 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    const saved = onSave.mock.calls[0][0];
    expect(saved.criteria.map((c) => c.levels.length)).toEqual([3, 3]);
    expect(saved.criteria[1].levels.map((l) => l.label)).toEqual([
      'Below',
      'Meets',
      '',
    ]);
  });

  it('lets the grader add and remove levels on a criterion row but not criteria', async () => {
    const onSave = vi
      .fn<(r: Rubric) => Promise<void>>()
      .mockResolvedValue(undefined);
    const onClose = vi.fn();
    const { RubricTableModal } =
      await import('@/components/widgets/QuizWidget/components/RubricTableModal');
    render(
      <RubricTableModal
        rubric={rubric}
        order="high-first"
        onOrderChange={vi.fn()}
        scores={new Map()}
        onClose={onClose}
        onSave={onSave}
        initialEditing
        editLevels
      />
    );
    expect(screen.queryByRole('button', { name: 'Add category' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Remove category 1' })
    ).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Add level to category 2' })
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove category 1 level 3' })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    const saved = onSave.mock.calls[0][0];
    expect(saved.criteria[0].levels.map((l) => l.id)).toEqual(['c1l2', 'c1l3']);
    expect(saved.criteria[1].levels.map((l) => l.points)).toEqual([1, 2, 3]);
  });

  it('switches the table to a scoring guide and saves guide rows', async () => {
    const onSave = vi
      .fn<(r: Rubric) => Promise<void>>()
      .mockResolvedValue(undefined);
    const onClose = vi.fn();
    const { RubricTableModal } =
      await import('@/components/widgets/QuizWidget/components/RubricTableModal');
    render(
      <RubricTableModal
        rubric={rubric}
        order="high-first"
        onOrderChange={vi.fn()}
        scores={new Map()}
        onClose={onClose}
        onSave={onSave}
        initialEditing
        editLevels
      />
    );
    fireEvent.click(screen.getByRole('radio', { name: 'Scoring guide' }));
    const points = await screen.findByRole('spinbutton', {
      name: 'Part 2 points',
    });
    fireEvent.change(points, { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    const saved = onSave.mock.calls[0][0];
    expect(saved.criteria.every((c) => c.guide)).toBe(true);
    expect(saved.criteria.map((c) => c.id)).toEqual(['c1', 'c2']);
    expect(saved.criteria[1].levels.map((l) => l.points)).toEqual([0, 1, 2, 3]);
  });

  it('falls back to per-row levels when a guide round trip leaves rows uneven', async () => {
    const { RubricTableModal } =
      await import('@/components/widgets/QuizWidget/components/RubricTableModal');
    const shared: Rubric = {
      ...rubric,
      criteria: rubric.criteria.map((c) => ({
        ...c,
        levels: c.levels.slice(0, 2).map((l, i) => ({
          ...l,
          label: i ? 'Meets' : 'Below',
        })),
      })),
    };
    render(
      <RubricTableModal
        rubric={shared}
        order="high-first"
        onOrderChange={vi.fn()}
        scores={new Map()}
        onClose={vi.fn()}
        onSave={vi.fn().mockResolvedValue(undefined)}
        initialEditing
        editLevels
      />
    );
    expect(
      screen.queryByRole('button', { name: 'Add level to category 1' })
    ).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Scoring guide' }));
    await screen.findByRole('spinbutton', { name: 'Part 1 points' });
    fireEvent.click(screen.getByRole('radio', { name: 'Levels' }));
    expect(
      await screen.findByRole('button', { name: 'Add level to category 1' })
    ).toBeTruthy();
  });

  it('drops the total row when the grader shows the score, keeping the scored count', () => {
    renderPanel({ hideTotal: true });
    expect(screen.queryByText('Rubric total')).toBeNull();
    expect(screen.getByText(/0 of 2 criteria scored/)).toBeInTheDocument();
  });

  it('shows the picked score on the criterion row', () => {
    renderPanel();
    const thesis = screen.getByRole('group', { name: /Thesis/ });
    fireEvent.click(screen.getByRole('button', { name: 'Meets, 3 pts' }));
    expect(within(thesis).getAllByText('3')).toHaveLength(2);
  });

  it('shows the total row by default', () => {
    renderPanel();
    expect(screen.getByText('Rubric total')).toBeInTheDocument();
  });
});
