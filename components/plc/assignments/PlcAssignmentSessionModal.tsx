import React from 'react';
import { useTranslation } from 'react-i18next';
import type { PlcAssignmentIndexEntry } from '@/types';
import { Modal } from '@/components/common/Modal';
import { PlcQuizSessionContent } from './PlcQuizSessionContent';
import { PlcVideoSessionContent } from './PlcVideoSessionContent';
import type { AssignmentRowView } from '@/components/common/library/assignmentRowOpen';

interface PlcAssignmentSessionModalProps {
  assignmentId: string;
  kind: PlcAssignmentIndexEntry['kind'];
  view: AssignmentRowView;
  onClose: () => void;
}

export const PlcAssignmentSessionModal: React.FC<
  PlcAssignmentSessionModalProps
> = ({ assignmentId, kind, view, onClose }) => {
  const { t } = useTranslation();

  return (
    <Modal
      isOpen
      onClose={onClose}
      variant="bare"
      maxWidth="max-w-6xl"
      ariaLabel={
        view === 'monitor'
          ? t('plcDashboard.assignmentSession.monitorAria', {
              defaultValue: 'Live monitor',
            })
          : t('plcDashboard.assignmentSession.resultsAria', {
              defaultValue: 'Assignment results',
            })
      }
    >
      <div className="w-full h-[88vh] bg-white rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        {/* The monitor/results scale with container-query units, so the body
            must establish a `size` container the way DraggableWindow does. */}
        <div className="flex-1 min-h-0" style={{ containerType: 'size' }}>
          {kind === 'video-activity' ? (
            <PlcVideoSessionContent
              assignmentId={assignmentId}
              view={view}
              onClose={onClose}
            />
          ) : (
            <PlcQuizSessionContent
              assignmentId={assignmentId}
              view={view}
              onClose={onClose}
            />
          )}
        </div>
      </div>
    </Modal>
  );
};
