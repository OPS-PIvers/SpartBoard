// Sync-or-copy picker for adding a PLC item to your own library.

import React from 'react';
import { useTranslation } from 'react-i18next';
import { Cloud, X } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { PlcImportModeOptions } from './PlcImportModeOptions';
import type { SharedVideoActivityImportMode } from '@/hooks/useVideoActivityAssignments';
import { tourAttr } from '@/config/tourAnchors';
import { IconButton } from '@/components/common/IconButton';

interface PlcVideoActivityImportModalProps {
  /** Title of the PLC video activity being imported. */
  activityTitle: string;
  /** Optional originator name (the teacher who first shared the activity). */
  sharedByName?: string;
  onPick: (mode: SharedVideoActivityImportMode) => void;
  onClose: () => void;
  /** False for a team viewer: only the copy option is offered. */
  canSync?: boolean;
}

export const PlcVideoActivityImportModal: React.FC<
  PlcVideoActivityImportModalProps
> = ({ activityTitle, sharedByName, onPick, onClose, canSync = true }) => {
  const { t } = useTranslation();
  return (
    <Modal
      isOpen
      onClose={onClose}
      ariaLabel={t('plcDashboard.videoActivityImportModal.ariaLabel', {
        defaultValue: 'Choose how to import this video activity',
      })}
      maxWidth="max-w-md"
      contentClassName=""
      customHeader={
        <div className="flex items-start justify-between gap-3 px-5 py-3.5 bg-brand-blue-primary text-white rounded-t-2xl">
          <div className="flex items-start gap-3">
            <div className="shrink-0 w-9 h-9 rounded-lg bg-white/15 text-white flex items-center justify-center">
              <Cloud className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                {t('plcDashboard.videoActivityImportModal.title', {
                  defaultValue: 'Add to my library',
                })}
              </h2>
              <p className="text-xs text-white/80 mt-0.5 truncate max-w-[20rem]">
                {sharedByName
                  ? t(
                      'plcDashboard.videoActivityImportModal.subtitleWithSharer',
                      {
                        title: activityTitle,
                        name: sharedByName,
                        defaultValue: '{{title}} · shared by {{name}}',
                      }
                    )
                  : activityTitle}
              </p>
            </div>
          </div>
          <IconButton
            icon={<X className="w-5 h-5" />}
            label={t('plcDashboard.videoActivityImportModal.close', {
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
        <PlcImportModeOptions onPick={onPick} canSync={canSync} />
      </div>
    </Modal>
  );
};
