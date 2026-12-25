import React from 'react';
import { useTranslation } from 'react-i18next';
import { ClipboardList } from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';
import { PlcImportModal } from './PlcImportModal';
import type { SharedAssignmentImportMode } from '@/hooks/useQuizAssignments';

interface PlcAssignmentImportModalProps {
  quizTitle: string;
  sharedByName?: string;
  onPick: (mode: SharedAssignmentImportMode) => void;
  onClose: () => void;
  canSync?: boolean;
}

export const PlcAssignmentImportModal: React.FC<
  PlcAssignmentImportModalProps
> = ({ quizTitle, sharedByName, onPick, onClose, canSync = true }) => {
  const { t } = useTranslation();
  return (
    <PlcImportModal
      ariaLabel={t('plcDashboard.assignmentImportModal.ariaLabel', {
        defaultValue: 'Choose how to import this assignment',
      })}
      Icon={ClipboardList}
      title={t('plcDashboard.assignmentImportModal.title', {
        defaultValue: 'Add to my board',
      })}
      subtitle={
        sharedByName
          ? t('plcDashboard.assignmentImportModal.subtitleWithSharer', {
              title: quizTitle,
              name: sharedByName,
              defaultValue: '{{title}} · shared by {{name}}',
            })
          : quizTitle
      }
      closeLabel={t('plcDashboard.assignmentImportModal.close', {
        defaultValue: 'Close',
      })}
      prompt={t('plcDashboard.assignmentImportModal.prompt', {
        defaultValue: 'The assignment arrives paused.',
      })}
      onPick={onPick}
      onClose={onClose}
      closeAnchor={tourAttr('plc-import.close')}
      canSync={canSync}
    />
  );
};
