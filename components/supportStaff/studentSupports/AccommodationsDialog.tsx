// A student's accommodations on Student supports: a step at a time (the assign stepper), or every setting on one page.
import React from 'react';
import { Check, Loader2 } from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { Modal } from '@/components/common/Modal';
import { ModalHeader } from '@/components/common/ModalHeader';
import { Toggle } from '@/components/common/Toggle';
import { AssignStepper } from '@/components/common/library/assignStepper/AssignStepper';
import type { AssignStepDef } from '@/components/common/library/assignStepper/assignSteps';
import { StandingAccommodationRules } from '@/components/classes/StandingAccommodationRules';
import { AccommodationChanges } from '@/components/classes/AccommodationChanges';
import { SharedAccommodationsEditor } from '@/components/supportStaff/SharedAccommodationsEditor';
import { useSharedAccommodationsDraft } from '@/hooks/supportStaff/useSharedAccommodationsDraft';
import {
  sectionValue,
  setAccommodations,
  type AccommodationSection,
} from '@/utils/supportStaff/accommodationSummary';
import type { StudentSupportsSource } from '@/utils/supportStaff/studentSupports';

export type AccommodationsLayout = 'stepper' | 'page';

export interface AccommodationsDialogProps {
  layout: AccommodationsLayout;
  studentSourcedId: string;
  studentName: string;
  /** Class id to its display name, for this student's Classes. */
  classNames: Record<string, string>;
  /** The Class to open on. */
  initialScope?: string;
  readAloudAvailable: boolean;
  speechToTextAvailable: boolean;
  accommodations: StudentSupportsSource['accommodations'];
  onClose: () => void;
  onSaved: () => void;
}

const SECTIONS: Array<{
  id: AssignStepDef['id'];
  section: AccommodationSection;
}> = [
  { id: 'acc-questions', section: 'Questions' },
  { id: 'acc-time', section: 'Time' },
  { id: 'acc-help', section: 'Help' },
  { id: 'acc-focus', section: 'Focus' },
];

const StepperDialog: React.FC<AccommodationsDialogProps> = ({
  studentSourcedId,
  studentName,
  classNames,
  initialScope,
  readAloudAvailable,
  speechToTextAvailable,
  accommodations,
  onClose,
  onSaved,
}) => {
  const draft = useSharedAccommodationsDraft({
    studentSourcedId,
    classOnly: true,
    initialScope,
    load: accommodations.load,
    save: accommodations.save,
    setStartHold: accommodations.setStartHold,
  });
  const rows = setAccommodations(draft.value, draft.canHold && draft.hold);
  const classes = draft.sets?.classes ?? [];
  const className = (id: string) => classNames[id] ?? id;

  const steps: AssignStepDef[] = [];
  if (classes.length > 1)
    steps.push({
      id: 'acc-class',
      title: 'Class',
      value: className(draft.scope),
      anchor: tourFieldAttr(
        'student-supports.accommodations-step',
        'student-supports',
        'class'
      ),
      continueAnchor: tourAttr('student-supports.accommodations-continue'),
      body: (
        <ul
          role="radiogroup"
          aria-label="Class"
          className="divide-y divide-slate-100 border-y border-slate-100"
        >
          {classes.map((c, i) => (
            <li key={c.classlinkClassId}>
              <label className="flex min-h-[44px] items-center gap-3 py-2 text-sm text-slate-800">
                <input
                  type="radio"
                  name="accommodations-class"
                  checked={draft.scope === c.classlinkClassId}
                  onChange={() => draft.selectScope(c.classlinkClassId)}
                  {...tourFieldAttr(
                    'student-supports.accommodations-class',
                    'student-supports',
                    `row-${i}`
                  )}
                  className="h-4 w-4 accent-brand-blue-primary"
                />
                <span className="min-w-0 break-words">
                  {className(c.classlinkClassId)}
                </span>
              </label>
            </li>
          ))}
        </ul>
      ),
    });
  for (const { id, section } of SECTIONS)
    steps.push({
      id,
      title: section,
      value: sectionValue(rows, section),
      anchor: tourFieldAttr(
        'student-supports.accommodations-step',
        'student-supports',
        section.toLowerCase()
      ),
      continueAnchor: tourAttr('student-supports.accommodations-continue'),
      body: (
        <div>
          <StandingAccommodationRules
            override={draft.value}
            onUpdate={draft.update}
            readAloudAvailable={readAloudAvailable}
            speechToTextAvailable={speechToTextAvailable}
            emphasizeSet
            only={section}
          />
          {section === 'Focus' && draft.canHold && (
            <div className="mt-2 flex items-center justify-between gap-4 border-t border-slate-100 pt-3">
              <p
                id="start-hold-step-label"
                className="text-sm font-semibold text-slate-800"
              >
                Takes tests with Support staff
              </p>
              <Toggle
                checked={draft.hold}
                onChange={draft.setHold}
                size="sm"
                label="Takes tests with Support staff"
                anchor={tourAttr('caseload.accommodations-start-hold')}
              />
            </div>
          )}
          {section === 'Focus' && (
            <AccommodationChanges changes={draft.changes} />
          )}
        </div>
      ),
    });

  let top: React.ReactNode = null;
  if (draft.loadError)
    top = (
      <div className="flex flex-col items-center gap-2 py-6 text-center">
        <p className="text-sm font-semibold text-slate-600">
          Could not load accommodations.
        </p>
        <button
          type="button"
          {...tourAttr('caseload.accommodations-retry')}
          onClick={draft.reload}
          className="text-sm font-bold text-brand-blue-primary hover:underline"
        >
          Try again
        </button>
      </div>
    );
  else if (!draft.sets)
    top = (
      <div className="flex justify-center py-10 text-slate-400">
        <Loader2 size={20} className="animate-spin" aria-label="Loading" />
      </div>
    );
  else if (draft.saveError)
    top = (
      <p role="alert" className="text-sm font-semibold text-brand-red-primary">
        Could not save. Try again.
      </p>
    );

  return (
    <AssignStepper
      isOpen
      onClose={onClose}
      eyebrow="Accommodations"
      title={studentName}
      topSwitch={top}
      steps={draft.sets ? steps : []}
      submitLabel="Save"
      submitIcon={Check}
      submitAnchor={tourAttr('caseload.accommodations-save')}
      onSubmit={async () => {
        if (await draft.submit()) {
          onSaved();
          onClose();
        }
      }}
      submitting={draft.saving}
      disabled={!draft.sets || !draft.dirty}
      viewAsGuard={false}
      zIndex="z-modal-nested"
    />
  );
};

const PageDialog: React.FC<AccommodationsDialogProps> = ({
  studentSourcedId,
  studentName,
  classNames,
  initialScope,
  readAloudAvailable,
  speechToTextAvailable,
  accommodations,
  onClose,
  onSaved,
}) => (
  <Modal
    isOpen
    onClose={onClose}
    customHeader={
      <ModalHeader
        eyebrow="Accommodations"
        title={studentName}
        onClose={onClose}
        closeAttrs={tourAttr('student-supports.accommodations-close')}
      />
    }
    maxWidth="max-w-2xl"
    className="h-[min(90dvh,52rem)] bg-white rounded-2xl shadow-2xl overflow-hidden"
    contentClassName="flex min-h-0 flex-1 flex-col p-4"
    ariaLabel={`Accommodations for ${studentName}`}
    zIndex="z-modal-nested"
  >
    <SharedAccommodationsEditor
      studentSourcedId={studentSourcedId}
      studentName={studentName}
      title="Accommodations"
      classNames={classNames}
      classOnly
      initialScope={initialScope}
      readAloudAvailable={readAloudAvailable}
      speechToTextAvailable={speechToTextAvailable}
      load={accommodations.load}
      save={accommodations.save}
      setStartHold={accommodations.setStartHold}
      onSaved={onSaved}
    />
  </Modal>
);

/** Edits the same shared set as Caseload and Edit Class, through the same calls. */
export const AccommodationsDialog: React.FC<AccommodationsDialogProps> = (
  props
) =>
  props.layout === 'page' ? (
    <PageDialog {...props} />
  ) : (
    <StepperDialog {...props} />
  );
