import React, { useMemo } from 'react';
import { Modal } from '@/components/common/Modal';
import { AssignmentDetailPane } from '@/components/assignmentsHub/AssignmentDetailPane';
import { writingAssignmentRow } from '@/components/assignmentsHub/useUnifiedAssignments';
import type { ClassRoster, WritingAssignmentRecord } from '@/types';

export const WritingAssignmentSettings: React.FC<{
  record: WritingAssignmentRecord;
  rosters: ClassRoster[];
  onClose: () => void;
}> = ({ record, rosters, onClose }) => {
  const row = useMemo(
    () =>
      writingAssignmentRow(record, new Map(rosters.map((r) => [r.id, r.name]))),
    [record, rosters]
  );
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={row.title || 'Untitled writing assignment'}
      maxWidth="max-w-2xl"
      contentClassName="px-5 pt-3 pb-5"
      captureEscape
    >
      <AssignmentDetailPane row={row} onEditDone={onClose} />
    </Modal>
  );
};
