import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import type { StudentOverride } from '@/types';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';
import { SharedAccommodationsEditor } from '@/components/supportStaff/SharedAccommodationsEditor';
import { RosterAccommodationsByStudent } from './RosterAccommodationsByStudent';

vi.mock('@/config/firebase', () => ({ db: {}, functions: {} }));
vi.mock('@/components/common/library/assignStepper/SupportsEditor', () => ({
  SupportsEditor: () => null,
}));
vi.mock('@/hooks/useQuizTranslationSettings', () => ({
  useQuizTranslationSettings: () => ({
    settings: null,
    languages: [{ code: 'es' }, { code: 'vi' }],
  }),
}));

let override: StudentOverride = {};
const base: StudentOverride = {
  answerChoices: 3,
  modifiedQuestions: true,
  timeMultiplier: 1.5,
  readAloud: true,
  language: 'es',
  tabWarningThreshold: 'off',
};

const auth = (levels: boolean) =>
  ({
    canAccessFeature: (id: string) =>
      id === 'modification-levels' ? levels : true,
  }) as unknown as AuthContextType;

const StudentHost = () => {
  const [overrides, setOverrides] = useState<Record<string, StudentOverride>>({
    s: override,
  });
  return (
    <RosterAccommodationsByStudent
      students={[
        { id: 's', firstName: 'Sample', lastName: 'Student', pin: '1' },
      ]}
      groups={[]}
      overrides={overrides}
      readAloudAvailable
      speechToTextAvailable
      onChange={setOverrides}
      onAddStudents={() => undefined}
    />
  );
};

/** Every control in a panel as role, name and state, in screen order. */
const controls = (panel: HTMLElement) =>
  [
    ...panel.querySelectorAll(
      '[role="radiogroup"], [role="switch"], select, button[aria-label]'
    ),
  ].map((el) => {
    const name =
      el.getAttribute('aria-label') ?? el.getAttribute('aria-labelledby') ?? '';
    const state =
      el instanceof HTMLSelectElement
        ? `${el.value}:${el.className}`
        : el.getAttribute('role') === 'switch'
          ? el.getAttribute('aria-checked')
          : (within(el as HTMLElement)
              .queryAllByRole('radio')
              .find((r) => r.getAttribute('aria-checked') === 'true')
              ?.textContent ?? '');
    return `${el.getAttribute('role') ?? el.tagName}|${name}|${state}`;
  });

const rulesOf = (heading: string): HTMLElement => {
  const rules = screen
    .getByRole('heading', { name: heading })
    .closest('.rounded-xl')
    ?.querySelector<HTMLElement>('[data-accommodation-rules]');
  if (!rules) throw new Error(`No accommodation rules under ${heading}`);
  return rules;
};

describe.each([true, false])(
  'Caseload and Edit Class show one accommodations editor (levels preview %s)',
  (levels) => {
    it('renders the same controls with the same values for the same student', async () => {
      override = levels ? { ...base, modificationLevel: 2 } : base;
      render(
        <AuthContext.Provider value={auth(levels)}>
          <SharedAccommodationsEditor
            studentSourcedId="s"
            studentName="Caseload, Panel"
            classNames={{}}
            readAloudAvailable
            speechToTextAvailable
            load={() =>
              Promise.resolve({
                wide: {
                  override,
                  cleared: [],
                  changes: {},
                  carriedIn: false,
                },
                classes: [],
              })
            }
          />
        </AuthContext.Provider>
      );
      const caseload = await screen.findByRole('heading', {
        name: 'Caseload, Panel',
      });
      expect(caseload).toBeInTheDocument();

      const { unmount } = render(
        <AuthContext.Provider value={auth(levels)}>
          <StudentHost />
        </AuthContext.Provider>
      );
      screen.getByRole('button', { name: /Edit accommodations/ }).click();
      const editClass = await screen.findByRole('heading', {
        name: 'Student, Sample',
      });
      expect(editClass).toBeInTheDocument();

      const a = controls(rulesOf('Caseload, Panel'));
      const b = controls(rulesOf('Student, Sample'));
      expect(a.length).toBeGreaterThan(8);
      expect(b).toEqual(a);
      unmount();
    });
  }
);
