// DEV-only: the Schedule for later dialog with a password, and the student password screen, on /assign-stepper-dev.
/* eslint-disable react-refresh/only-export-components -- default export is a harness preview record */
import React from 'react';
import { SetStudentTimeDialog } from '@/components/widgets/QuizWidget/components/monitor/SetStudentTimeDialog';
import { QuizPasswordScreen } from '@/components/quiz/QuizPasswordScreen';

const NOW = new Date('2026-12-18T09:00:00').getTime();

const Preview: React.FC = () => {
  const part = new URLSearchParams(window.location.search).get('part');
  if (part === 'student')
    return (
      <QuizPasswordScreen
        sessionId="dev"
        onUnlocked={() => undefined}
        unlock={(_id, pw) =>
          Promise.resolve(
            pw.trim().toLowerCase() === 'room 214'
              ? { ok: true }
              : pw === 'wait'
                ? { ok: false, waitMinutes: 15 }
                : { ok: false }
          )
        }
      />
    );
  return (
    <SetStudentTimeDialog
      studentName="Bremer, David"
      current={null}
      now={NOW}
      dueAt={NOW + 6 * 60 * 60 * 1000}
      onClose={() => undefined}
      onSave={() => Promise.resolve()}
      password={{
        sessionId: 'dev',
        teacherUid: 'mock-user-id',
        uid: 'dev-student',
        onError: () => undefined,
      }}
    />
  );
};

const preview = { title: 'Quiz password screens', render: Preview };
export default preview;
