import React from 'react';
import { useTranslation } from 'react-i18next';
import { Cloud } from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';
import { PlcImportModal } from './PlcImportModal';
import type { SharedVideoActivityImportMode } from '@/hooks/useVideoActivityAssignments';

interface PlcVideoActivityImportModalProps {
  activityTitle: string;
  sharedByName?: string;
  onPick: (mode: SharedVideoActivityImportMode) => void;
  onClose: () => void;
  canSync?: boolean;
}

export const PlcVideoActivityImportModal: React.FC<
  PlcVideoActivityImportModalProps
> = ({ activityTitle, sharedByName, onPick, onClose, canSync = true }) => {
  const { t } = useTranslation();
  return (
    <PlcImportModal
      ariaLabel={t('plcDashboard.videoActivityImportModal.ariaLabel', {
        defaultValue: 'Choose how to import this video activity',
      })}
      Icon={Cloud}
      title={t('plcDashboard.videoActivityImportModal.title', {
        defaultValue: 'Add to my library',
      })}
      subtitle={
        sharedByName
          ? t('plcDashboard.videoActivityImportModal.subtitleWithSharer', {
              title: activityTitle,
              name: sharedByName,
              defaultValue: '{{title}} · shared by {{name}}',
            })
          : activityTitle
      }
      closeLabel={t('plcDashboard.videoActivityImportModal.close', {
        defaultValue: 'Close',
      })}
      onPick={onPick}
      onClose={onClose}
      closeAnchor={tourAttr('plc-import.close')}
      canSync={canSync}
    />
  );
};
