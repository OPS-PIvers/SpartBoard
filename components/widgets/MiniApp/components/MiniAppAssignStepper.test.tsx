import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AuthContext } from '@/context/AuthContextValue';
import { SAMPLE_ROSTERS } from '@/components/common/library/assignStepper/assignStepperTestRosters';
import type { MiniAppStepperChoices } from '../miniAppStepperAssign';
import { MiniAppAssignStepper } from './MiniAppAssignStepper';

// The real picker reads the standards catalog from Firestore.
vi.mock(
  '@/components/common/library/assignStepper/AssignStandardsStep',
  () => ({
    AssignStandardsStep: ({
      onChange,
    }: {
      onChange: (
        next: { id: string; kind: 'standard'; label: string }[]
      ) => void;
    }) => (
      <button
        type="button"
        onClick={() =>
          onChange([
            { id: 'std-1', kind: 'standard', label: 'Quote accurately' },
          ])
        }
      >
        Pick standard
      </button>
    ),
  })
);

const renderStepper = (defaultKind: 'work' | 'resource') => {
  const onSubmit = vi.fn(
    (_choices: MiniAppStepperChoices, _results?: unknown) => Promise.resolve()
  );
  const auth = {
    user: { uid: 'teacher-1' },
    canAccessFeature: () => false,
  } as unknown as React.ContextType<typeof AuthContext>;
  render(
    <AuthContext.Provider value={auth}>
      <MiniAppAssignStepper
        appTitle="Fraction Pizza"
        assignmentName="Fraction Pizza"
        onNameChange={vi.fn()}
        rosters={SAMPLE_ROSTERS}
        initialClassIds={[SAMPLE_ROSTERS[0].id]}
        defaultKind={defaultKind}
        resultsDefault={{ attemptLimit: 1, showCorrectAnswers: true }}
        submitting={false}
        onSubmit={onSubmit}
        onClose={vi.fn()}
      />
    </AuthContext.Provider>
  );
  return { onSubmit };
};

describe('MiniAppAssignStepper standards', () => {
  it('puts Standards last on work, after Attempts and results', () => {
    renderStepper('work');
    const titles = ['Classes', 'When', 'Attempts and results', 'Standards'].map(
      (t) => screen.getByText(t)
    );
    titles.slice(1).forEach((el, i) => {
      expect(
        titles[i].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    });
  });

  it('sends the picked standards with the choices', async () => {
    const { onSubmit } = renderStepper('work');
    fireEvent.click(screen.getByText('Standards'));
    fireEvent.click(screen.getByRole('button', { name: 'Pick standard' }));
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0].standards).toEqual([
      { id: 'std-1', kind: 'standard', label: 'Quote accurately' },
    ]);
  });

  it('sends none when nothing is picked', async () => {
    const { onSubmit } = renderStepper('work');
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty('standards');
  });

  it('has no Standards step on a study resource', () => {
    renderStepper('resource');
    expect(screen.queryByText('Standards')).toBeNull();
  });
});
