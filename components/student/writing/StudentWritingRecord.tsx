// D11: the student's own Writing record, behind a button the teacher's switch shows.
import { Button } from '@/components/common/Button';
import React, { useState } from 'react';
import { History } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import {
  WritingRecord,
  type WritingRecordFacts,
} from '@/components/common/WritingRecord';

const STRINGS = {
  open: 'Writing record',
  title: 'Your Writing record',
} as const;

export const StudentWritingRecordButton: React.FC<{
  sessionId: string;
  studentUid: string;
  facts: WritingRecordFacts;
}> = ({ sessionId, studentUid, facts }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      {/* no-tour-anchor: student page; live tours run in the teacher app */}
      <Button
        type="button"
        onClick={() => setOpen(true)}
        variant="outline"
        textCase="sentence"
        shape="xl"
        className="min-h-[44px]"
      >
        <History aria-hidden="true" className="h-4 w-4" />
        {STRINGS.open}
      </Button>
      {open && (
        <Modal
          isOpen
          onClose={() => setOpen(false)}
          title={STRINGS.title}
          maxWidth="max-w-2xl"
        >
          <WritingRecord
            sessionId={sessionId}
            studentUid={studentUid}
            facts={facts}
          />
        </Modal>
      )}
    </>
  );
};
