import { Button } from '@/components/common/Button';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import type {
  PlcSyncConflict,
  PlcSyncConflictChoice,
} from '@/hooks/usePlcAutoPullSync';
import { tourAttr } from '@/config/tourAnchors';

interface PlcSyncConflictPromptProps {
  conflict: PlcSyncConflict;
  onResolve: (groupId: string, choice: PlcSyncConflictChoice) => void;
}

export const PlcSyncConflictPrompt: React.FC<PlcSyncConflictPromptProps> = ({
  conflict,
  onResolve,
}) => {
  const { t } = useTranslation();

  const keepMine = () => onResolve(conflict.groupId, 'mine');
  const pullTheirs = () => onResolve(conflict.groupId, 'theirs');

  return (
    <Modal
      isOpen
      onClose={keepMine}
      title={t('plcDashboard.sync.conflictTitle', {
        defaultValue: 'Synced copy changed',
      })}
      maxWidth="max-w-md"
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button
            {...tourAttr('plc-sync.keep-mine')}
            type="button"
            onClick={keepMine}
            variant="secondary"
            textCase="sentence"
          >
            {t('plcDashboard.sync.keepMine', { defaultValue: 'Keep yours' })}
          </Button>
          <Button
            {...tourAttr('plc-sync.pull-theirs')}
            type="button"
            onClick={pullTheirs}
            textCase="sentence"
          >
            {t('plcDashboard.sync.pullTheirs', { defaultValue: 'Pull theirs' })}
          </Button>
        </div>
      }
    >
      <div className="flex items-start gap-3 pb-2">
        <div className="shrink-0 w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center">
          <AlertTriangle
            className="w-5 h-5 text-amber-600"
            aria-hidden="true"
          />
        </div>
        <p className="text-sm text-slate-600 leading-relaxed">
          {t('plcDashboard.sync.conflictBody', {
            title: conflict.title,
            defaultValue:
              'A teammate updated "{{title}}" while you were editing. Pulling theirs discards your unsaved edits.',
          })}
        </p>
      </div>
    </Modal>
  );
};
