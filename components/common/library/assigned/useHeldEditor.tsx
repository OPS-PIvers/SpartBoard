import React, { useState } from 'react';
import type { HeldStudent } from '@/utils/assignedStatus';
import { useDialog } from '@/context/useDialog';
import { quizPassDocs, setHeldStudentTime } from '@/utils/heldStudentTime';
import { logError } from '@/utils/logError';
import { SetStudentTimeDialog } from '@/components/widgets/QuizWidget/components/monitor/SetStudentTimeDialog';
import type { HeldStudentEditTarget } from './HeldStudents';

/** Edit and Remove for held students, with the edit dialog kept outside any popover the rows sit in. */
export function useHeldEditor(
  students: readonly HeldStudent[],
  edit: HeldStudentEditTarget | null | undefined,
  onError?: (message: string) => void
): HeldEditor | null {
  const { showConfirm } = useDialog();
  const [editing, setEditing] = useState<{ uid: string; name: string } | null>(
    null
  );
  const [busy, setBusy] = useState<string | null>(null);
  if (!edit) return null;
  const write = async (
    uid: string,
    time: { from: number; until: number } | null
  ) => {
    await setHeldStudentTime(
      edit.docs ?? quizPassDocs(edit.teacherUid, edit.assignmentId),
      edit.hold,
      uid,
      time
    );
  };
  const remove = async (uid: string, name: string) => {
    const ok = await showConfirm(
      `${name} loses access to this ${edit.noun ?? 'quiz'}.`,
      {
        title: 'Remove scheduled time',
        variant: 'warning',
        confirmLabel: 'Remove',
      }
    );
    if (!ok) return;
    setBusy(uid);
    try {
      await write(uid, null);
    } catch (err) {
      logError('HeldStudents.remove', err);
      onError?.('Could not remove the time. Try again.');
    } finally {
      setBusy(null);
    }
  };
  const current = editing
    ? students.find((s) => s.uid === editing.uid)
    : undefined;
  const dialog = editing ? (
    <SetStudentTimeDialog
      studentName={editing.name}
      current={
        current?.from != null
          ? { from: current.from, until: current.until }
          : null
      }
      dueAt={edit.dueAt}
      onClose={() => setEditing(null)}
      onSave={async (time) => {
        try {
          await write(editing.uid, time);
        } catch (err) {
          logError('HeldStudents.edit', err);
          onError?.('Could not save the time. Try again.');
          throw err;
        }
      }}
    />
  ) : null;
  return {
    dialog,
    busy,
    onEdit: (uid, name) => setEditing({ uid, name }),
    onRemove: (uid, name) => void remove(uid, name),
  };
}

export interface HeldEditor {
  dialog: React.ReactNode;
  busy: string | null;
  onEdit: (uid: string, name: string) => void;
  onRemove: (uid: string, name: string) => void;
}
