import { TextLinkButton } from '@/components/common/TextLinkButton';
import { Button } from '@/components/common/Button';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ClipboardList, X } from 'lucide-react';
import type { ClassRoster, QuizAssignment } from '@/types';
import { Modal } from '@/components/common/Modal';
import { tourTypeAttr } from '@/config/tourAnchors';
import { ClassChecklist } from '@/components/common/library/assignStepper/ClassChecklist';
import {
  makeEmptyPickerValue,
  type AssignClassPickerValue,
} from '@/components/common/AssignClassPicker.helpers';
import {
  deriveSessionTargetsFromRosters,
  type SessionTargets,
} from '@/utils/resolveAssignmentTargets';

interface QuizAssignmentImportSetupModalProps {
  assignment: QuizAssignment;
  rosters: ClassRoster[];
  onSave: (targets: SessionTargets) => Promise<void> | void;
  onEditAllSettings?: () => void;
  onClose: () => void;
}

export const QuizAssignmentImportSetupModal: React.FC<
  QuizAssignmentImportSetupModalProps
> = ({ assignment, rosters, onSave, onEditAllSettings, onClose }) => {
  const { t } = useTranslation();
  const [pickerValue, setPickerValue] =
    useState<AssignClassPickerValue>(makeEmptyPickerValue);
  const [saving, setSaving] = useState(false);

  const selectedRosters = rosters.filter((r) =>
    pickerValue.rosterIds.includes(r.id)
  );
  const canSave = selectedRosters.length > 0 && !saving;
  const noRosters = rosters.length === 0;

  const handleSave = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      const derived = deriveSessionTargetsFromRosters(selectedRosters);
      await onSave({
        rosterIds: derived.rosterIds,
        classIds: derived.classIds,
        periodNames: derived.periodNames,
        classPeriodByClassId: derived.classPeriodByClassId,
      });
      onClose();
    } catch {
      // The parent's onSave wrapper already surfaces the failure via
      // toast; we deliberately swallow here so the modal stays open
      // (saving=false, edits intact) for the user to retry. Without
      // the catch the rejection escapes into an unhandled promise
      // since the click handler uses `void handleSave()`.
    } finally {
      setSaving(false);
    }
  };

  const guardedClose = () => {
    if (saving) return;
    onClose();
  };
  const handleEditAllSettings = () => {
    if (saving || !onEditAllSettings) return;
    onEditAllSettings();
  };

  return (
    <Modal
      isOpen
      onClose={guardedClose}
      ariaLabel={t('quizAssignmentImportSetupModal.ariaLabel', {
        defaultValue: 'Set up imported assignment',
      })}
      maxWidth="max-w-md"
      contentClassName=""
      customHeader={
        <div className="flex items-start justify-between gap-3 px-5 py-3.5 bg-brand-blue-primary text-white rounded-t-2xl">
          <div className="flex items-start gap-3">
            <div className="shrink-0 w-9 h-9 rounded-lg bg-brand-blue-lighter text-brand-blue-primary flex items-center justify-center">
              <ClipboardList className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                {t('quizAssignmentImportSetupModal.title', {
                  defaultValue: 'Set up imported assignment',
                })}
              </h2>
              <p className="text-xs text-white/80 mt-0.5 truncate max-w-[18rem]">
                {assignment.quizTitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            {...tourTypeAttr('quiz-import.setup-close', 'quiz')}
            onClick={guardedClose}
            disabled={saving}
            className="text-white/80 hover:text-white p-1 -m-1 disabled:opacity-50 disabled:cursor-not-allowed"
            aria-label={t('quizAssignmentImportSetupModal.close', {
              defaultValue: 'Close',
            })}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      }
      footer={
        <div className="flex items-center justify-between gap-3">
          {onEditAllSettings ? (
            <TextLinkButton
              anchor={tourTypeAttr(
                'quiz-import.setup-edit-all-settings',
                'quiz'
              )}
              onClick={handleEditAllSettings}
              disabled={saving}
              tone="brand"
            >
              {t('quizAssignmentImportSetupModal.editAllSettings', {
                defaultValue: 'Edit all settings…',
              })}
            </TextLinkButton>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              {...tourTypeAttr('quiz-import.setup-skip', 'quiz')}
              onClick={guardedClose}
              disabled={saving}
              className="px-3 py-1.5 text-sm font-medium text-slate-600 hover:text-slate-800 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {t('quizAssignmentImportSetupModal.skip', {
                defaultValue: 'Skip for now',
              })}
            </button>
            <Button
              type="button"
              {...tourTypeAttr('quiz-import.setup-save', 'quiz')}
              disabled={!canSave}
              onClick={() => void handleSave()}
              textCase="sentence"
            >
              {saving
                ? t('quizAssignmentImportSetupModal.saving', {
                    defaultValue: 'Saving…',
                  })
                : t('quizAssignmentImportSetupModal.save', {
                    defaultValue: 'Save',
                  })}
            </Button>
          </div>
        </div>
      }
      footerClassName="px-5 py-3"
    >
      <div className="px-5 py-4 space-y-4">
        {noRosters ? (
          <p className="text-sm text-slate-600 rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-3">
            {t('quizAssignmentImportSetupModal.noRostersPrefix', {
              defaultValue: 'No classes yet. Add one in ',
            })}
            <span className="font-bold">
              {t('quizAssignmentImportSetupModal.myClasses', {
                defaultValue: 'My Classes',
              })}
            </span>
            {t('quizAssignmentImportSetupModal.noRostersSuffix', {
              defaultValue: '.',
            })}
          </p>
        ) : (
          <>
            <p className="text-sm text-slate-600">
              {t('quizAssignmentImportSetupModal.prompt', {
                defaultValue: 'Pick the classes taking this quiz.',
              })}
            </p>
            <ClassChecklist
              rosters={rosters}
              value={{ classIds: pickerValue.rosterIds, studentsByClass: {} }}
              onChange={(v) => setPickerValue({ rosterIds: v.classIds })}
              disabled={saving}
            />
          </>
        )}
      </div>
    </Modal>
  );
};
