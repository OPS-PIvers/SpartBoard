import { Button } from '@/components/common/Button';
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { WidgetAccentScope } from '@/components/common/WidgetAccentScope';
import { ScrollText } from 'lucide-react';
import type {
  ProjectGroup,
  ProjectRun,
  ProjectStep,
  ProjectStepState,
} from '@/types';
import { Modal } from '@/components/common/Modal';
import { ModalHeader } from '@/components/common/ModalHeader';
import { useAuth } from '@/context/useAuth';
import { useProjectGroupWork } from '@/hooks/useProjectGroupWork';
import { useProjectUploads } from '@/hooks/useProjectUploads';
import { useProjectGrades } from '@/hooks/useProjectGrades';
import { rubricTotalPoints } from '@/utils/rubricPoints';
import { ProjectOwnGroupSteps } from '@/components/student/project/ProjectOwnGroupSteps';
import { ProjectGroupWork } from '@/components/student/project/ProjectGroupWork';
import { ProjectRubricSheet } from '@/components/student/project/ProjectRubricSheet';
import { ProjectScoreCard } from '@/components/student/project/ProjectScoreCard';
import { stepStateOf } from '../../projectSteps';
import { tourTypeAttr } from '@/config/tourAnchors';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';

interface GroupViewModalProps {
  run: ProjectRun;
  group: ProjectGroup;
  onClose: () => void;
  onSetState: (stepId: string, state: ProjectStepState) => Promise<void>;
}

const noWrite = (): Promise<void> => Promise.resolve();

export const GroupViewModal: React.FC<GroupViewModalProps> = ({
  run,
  group,
  onClose,
  onSetState,
}) => {
  const { user } = useAuth();
  const work = useProjectGroupWork(run.id, group.id, group.workLinks);
  const files = useProjectUploads(run.id, group.id, user?.uid, 'teacher');
  const { gradesByGroupId } = useProjectGrades(run.id);
  const grade = gradesByGroupId[group.id];
  const releasedGrade = grade?.released ? grade : null;

  const [openStepId, setOpenStepId] = useState<string | null>(null);
  const [busyStepId, setBusyStepId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [rubricOpen, setRubricOpen] = useState(false);

  const steps = run.steps;
  const maxPoints = run.rubric
    ? (run.rubricMaxPoints ?? rubricTotalPoints(run.rubric))
    : 0;

  const pickState = async (step: ProjectStep, next: ProjectStepState) => {
    setOpenStepId(null);
    if (busyStepId || next === stepStateOf(group, step.id)) return;
    setBusyStepId(step.id);
    try {
      await onSetState(step.id, next);
      setNotice(null);
    } catch {
      setNotice('That change could not be saved.');
    } finally {
      setBusyStepId(null);
    }
  };

  return (
    <>
      <Modal
        isOpen
        onClose={onClose}
        maxWidth="max-w-4xl"
        className="bg-slate-50!"
        ariaLabel={`${group.name}: ${run.title}`}
        customHeader={
          <ModalHeader
            square
            className="mb-5 rounded-t-2xl"
            accent={LIBRARY_HEADER_ACCENTS.projects}
            title={run.title}
            subtitle={
              run.dueAt
                ? `Due ${new Date(run.dueAt).toLocaleDateString()}`
                : undefined
            }
            actions={
              run.rubric && (
                <Button
                  type="button"
                  onClick={() => setRubricOpen(true)}
                  {...tourTypeAttr('projects.view-rubric', 'projects')}
                  variant="outline"
                  textCase="sentence"
                  shape="xl"
                >
                  <ScrollText className="h-4 w-4" strokeWidth={2.25} />
                  How this is scored
                </Button>
              )
            }
            onClose={onClose}
            closeAttrs={tourTypeAttr('projects.view-close', 'projects')}
          />
        }
      >
        <div className="space-y-6">
          <section className="rounded-2xl border border-slate-200 bg-white p-4">
            <ProjectOwnGroupSteps
              group={group}
              steps={steps}
              canEdit
              asTeacher
              busyStepId={busyStepId}
              openStepId={openStepId}
              onOpenStep={setOpenStepId}
              onPick={(step, state) => void pickState(step, state)}
            />
          </section>

          {notice && (
            <p
              role="status"
              className="rounded-xl bg-brand-red-primary/10 px-3 py-2 text-sm font-semibold text-brand-red-primary"
            >
              {notice}
            </p>
          )}

          <ProjectGroupWork
            steps={steps}
            workLinks={work.workLinks}
            uploads={files.uploads}
            uploadsLoading={work.loading || files.loading}
            canEdit={false}
            uid={user?.uid ?? ''}
            onAddLink={noWrite}
            onRemoveLink={noWrite}
            onUpload={noWrite}
            onRemoveUpload={noWrite}
            onError={setNotice}
          />

          {releasedGrade && <ProjectScoreCard grade={releasedGrade} />}
        </div>
      </Modal>

      {rubricOpen &&
        run.rubric &&
        createPortal(
          <WidgetAccentScope>
            <div className="relative z-modal-nested">
              <ProjectRubricSheet
                rubric={run.rubric}
                maxPoints={maxPoints}
                onClose={() => setRubricOpen(false)}
              />
            </div>
          </WidgetAccentScope>,
          document.body
        )}
    </>
  );
};
