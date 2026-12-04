// DEV-only: Mini App's assign stepper (D20), for /assign-stepper-dev.

import React, { useState } from 'react';
import { MiniAppAssignStepper } from '@/components/widgets/MiniApp/components/MiniAppAssignStepper';
import type { AssignPeriodAccessContext } from '../AssignPeriodAccessSection';
import { SAMPLE_ROSTERS } from './assignStepperTestRosters';

// ?bells=0 drops the bell schedule, for a time for each class without bells.
const NO_BELLS =
  new URLSearchParams(window.location.search).get('bells') === '0';
const ROSTERS = SAMPLE_ROSTERS.map((r, i) => ({
  ...r,
  bellPeriod: { buildingId: 'b', periodId: String(i + 1) },
}));

const CTX: AssignPeriodAccessContext = {
  bellOptions: [],
  bellWindow: () => null,
  onTagRoster: () => undefined,
};

const Preview: React.FC = () => {
  const params = new URLSearchParams(window.location.search);
  const results = params.get('results');
  // ?nosubmit=1 is an app whose code has no way to send results.
  const noSubmit = params.get('nosubmit') === '1';
  const [name, setName] = useState('Fraction Pizza');
  const [open, setOpen] = useState(true);

  return open ? (
    <MiniAppAssignStepper
      appTitle="Fraction Pizza"
      assignmentName={name}
      onNameChange={setName}
      rosters={ROSTERS}
      initialClassIds={['c1']}
      defaultKind={results ? 'work' : 'resource'}
      resultsDefault={
        results ? { attemptLimit: 1, showCorrectAnswers: true } : undefined
      }
      periodAccess={NO_BELLS ? undefined : CTX}
      submitting={false}
      onSubmit={() => Promise.resolve()}
      onClose={() => setOpen(false)}
      canSubmit={!noSubmit}
    />
  ) : (
    <button // no-tour-anchor: dev-only mockup page, not on the teacher board
      type="button"
      onClick={() => setOpen(true)}
    >
      Open
    </button>
  );
};

const MiniAppAssignDev = {
  title: 'Mini App assign',
  render: Preview,
};

export default MiniAppAssignDev;
