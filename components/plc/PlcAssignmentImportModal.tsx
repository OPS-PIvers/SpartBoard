// Sync-or-copy picker for adding a PLC assignment template to your board.

import React from 'react';
import { useTranslation } from 'react-i18next';
import { ClipboardList, X } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { PlcImportModeOptions } from './PlcImportModeOptions';
import type { SharedAssignmentImportMode } from '@/hooks/useQuizAssignments';
import { tourAttr } from '@/config/tourAnchors';
import { IconButton } from '@/components/common/IconButton';

interface PlcAssignmentImportModalProps {
  /** Title of the PLC assignment template, displayed under the modal header. */
  quizTitle: string;
  /** Optional originator name (the teacher who shared the template). */
  sharedByName?: string;
  onPick: (mode: SharedAssignmentImportMode) => void;
  onClose: () => void;
  /** False for a team viewer: only the copy option is offered. */
  canSync?: boolean;
}

export const PlcAssignmentImportModal: React.FC<
  PlcAssignmentImportModalProps
> = ({ quizTitle, sharedByName, onPick, onClose, canSync = true }) => {
  const { t } = useTranslation();
  return (
    <Modal
      isOpen
      onClose={onClose}
      ariaLabel={t('plcDashboard.assignmentImportModal.ariaLabel', {
        defaultValue: 'Choose how to import this assignment',
      })}
      maxWidth="max-w-md"
      contentClassName=""
      customHeader={
        <div className="flex items-start justify-between gap-3 px-5 py-3.5 bg-brand-blue-primary text-white rounded-t-2xl">
          <div className="flex items-start gap-3">
            <div className="shrink-0 w-9 h-9 rounded-lg bg-white/15 text-white flex items-center justify-center">
              <ClipboardList className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                {t('plcDashboard.assignmentImportModal.title', {
                  defaultValue: 'Add to my board',
                })}
              </h2>
              <p className="text-xs text-white/80 mt-0.5 truncate max-w-[20rem]">
                {sharedByName
                  ? t('plcDashboard.assignmentImportModal.subtitleWithSharer', {
                      title: quizTitle,
                      name: sharedByName,
                      defaultValue: '{{title}} · shared by {{name}}',
                    })
                  : quizTitle}
              </p>
            </div>
          </div>
          <IconButton
            icon={<X className="w-5 h-5" />}
            label={t('plcDashboard.assignmentImportModal.close', {
              defaultValue: 'Close',
            })}
            variant="on-dark"
            size="xs"
            shape="square"
            className="shrink-0"
            {...tourAttr('plc-import.close')}
            onClick={onClose}
          />
        </div>
      }
    >
      <div className="px-5 pb-5 pt-4 space-y-3">
        <p className="text-xs text-slate-600">
          {t('plcDashboard.assignmentImportModal.prompt', {
            defaultValue: 'The assignment arrives paused.',
          })}
        </p>
        <PlcImportModeOptions onPick={onPick} canSync={canSync} />
      </div>
    </Modal>
  );
};
