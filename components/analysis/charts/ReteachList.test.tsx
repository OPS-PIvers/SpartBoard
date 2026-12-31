import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DEFAULT_PROFICIENCY_SCALE } from '@/functions/src/shared/gradebookCore';
import { ReteachList } from './ReteachList';
import { reteachGroups, shownScore } from './levels';

const targets = [
  { id: 't1', code: 'RL.1', label: 'RL.1' },
  { id: 't2', code: 'RL.2', label: 'RL.2' },
  { id: 't3', code: 'RL.3', label: 'RL.3' },
];
const students = [
  { uid: 'a', name: 'Aguilar, Sofia' },
  { uid: 'b', name: 'Bennett, Nora' },
  { uid: 'c', name: 'Chen, Ibrahim' },
];
const scores: Record<string, Record<string, number | null>> = {
  a: { t1: 50, t2: 90, t3: 95 },
  b: { t1: 70, t2: 75, t3: 100 },
  c: { t1: 85, t2: null, t3: 90 },
};
const value = (uid: string, t: string) => scores[uid][t] ?? null;

describe('Reteach', () => {
  it('ranks standards by how many students are below the top level, lowest first', () => {
    const groups = reteachGroups(
      DEFAULT_PROFICIENCY_SCALE,
      targets,
      students,
      value
    );
    expect(groups.map((g) => g.target.code)).toEqual(['RL.1', 'RL.2']);
    expect(groups[0].below.map((x) => x.uid)).toEqual(['a', 'b']);
    expect(groups[1].total).toBe(2);
  });

  it('saves a Reteach group as a Student team and opens a student', async () => {
    const onSaveTeam = vi.fn(() => Promise.resolve());
    const onSelectStudent = vi.fn();
    render(
      <ReteachList
        scale={DEFAULT_PROFICIENCY_SCALE}
        targets={targets}
        students={students}
        value={value}
        onSaveTeam={onSaveTeam}
        onSelectStudent={onSelectStudent}
      />
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Save RL.1 Reteach group as Student team',
      })
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Save RL.2 Reteach group as Student team',
      })
    );
    expect(onSaveTeam).toHaveBeenCalledTimes(1);
    expect(onSaveTeam).toHaveBeenCalledWith('Reteach RL.1', ['a', 'b']);
    await waitFor(() => expect(screen.getByText('Saved')).toBeTruthy());
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Bennett, Nora' })[0]
    );
    expect(onSelectStudent).toHaveBeenCalledWith('b');
  });

  it('never rounds a score up into the next level', () => {
    expect(shownScore(79.6, DEFAULT_PROFICIENCY_SCALE)).toBe(79);
    expect(shownScore(85.6, DEFAULT_PROFICIENCY_SCALE)).toBe(86);
  });

  it('hides Save without one Class', () => {
    render(
      <ReteachList
        scale={DEFAULT_PROFICIENCY_SCALE}
        targets={targets}
        students={students}
        value={value}
      />
    );
    expect(screen.queryByText('Save as Student team')).toBeNull();
  });

  it('says there is no evidence rather than that everyone is at the top level', () => {
    render(
      <ReteachList
        scale={DEFAULT_PROFICIENCY_SCALE}
        targets={targets}
        students={students}
        value={() => null}
      />
    );
    expect(screen.getByText('No tagged evidence yet.')).toBeTruthy();
  });
});
