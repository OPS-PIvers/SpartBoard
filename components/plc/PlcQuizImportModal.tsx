import React from 'react';
import { useTranslation } from 'react-i18next';
import { Cloud } from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';
import { PlcImportModal } from './PlcImportModal';
import type { SharedAssignmentImportMode } from '@/hooks/useQuizAssignments';

interface PlcQuizImportModalProps {
  quizTitle: string;
  sharedByName?: string;
  onPick: (mode: SharedAssignmentImportMode) => void;
  onClose: () => void;
  canSync?: boolean;
}

export const PlcQuizImportModal: React.FC<PlcQuizImportModalProps> = ({
  quizTitle,
  sharedByName,
  onPick,
  onClose,
  canSync = true,
}) => {
  const { t } = useTranslation();
  return (
    <PlcImportModal
      ariaLabel={t('plcDashboard.quizImportModal.ariaLabel', {
        defaultValue: 'Choose how to import this assessment',
      })}
      Icon={Cloud}
      title={t('plcDashboard.quizImportModal.title', {
        defaultValue: 'Add to my library',
      })}
      subtitle={
        sharedByName
          ? t('plcDashboard.quizImportModal.subtitleWithSharer', {
              title: quizTitle,
              name: sharedByName,
              defaultValue: '{{title}} · shared by {{name}}',
            })
          : quizTitle
      }
      closeLabel={t('plcDashboard.quizImportModal.close', {
        defaultValue: 'Close',
      })}
      onPick={onPick}
      onClose={onClose}
      closeAnchor={tourAttr('plc-import.close')}
      canSync={canSync}
    />
  );
};
