import { Button } from '@/components/common/Button';
import React, { useState } from 'react';
import { Modal } from '@/components/common/Modal';
import { tourAttr } from '@/config/tourAnchors';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import { combineDateAndTime } from '@/utils/localDate';
import { StudentTimeRow as TimeRow } from './StudentTimeRow';
import { useServerNow } from '@/hooks/useServerNow';
import { timeFields as toFields, type StudentTime } from './studentTimeFormat';

interface SetStudentTimeDialogProps {
  studentName: string;
  /** The time already set for this student, if any. */
  current: StudentTime | null;
  /** The quiz's due date; a time past it gets the Late line. */
  dueAt?: number | null;
  /** Fixed clock for tests; the dialog reads server time when it opens. */
  now?: number;
  onClose: () => void;
  onSave: (time: StudentTime | null) => Promise<void>;
}

const FIVE_MIN = 5 * 60 * 1000;

/** Sets when one student can take the quiz, apart from their class. */
export const SetStudentTimeDialog: React.FC<SetStudentTimeDialogProps> = ({
  studentName,
  current,
  dueAt,
  now: fixedNow,
  onClose,
  onSave,
}) => {
  const liveNow = useServerNow(30_000);
  const now = fixedNow ?? liveNow;
  const [opens, setOpens] = useState(() =>
    toFields(current?.from ?? Math.ceil(now / FIVE_MIN) * FIVE_MIN)
  );
  const [closes, setCloses] = useState(() =>
    toFields(
      current?.until ?? Math.ceil(now / FIVE_MIN) * FIVE_MIN + 60 * 60 * 1000
    )
  );
  const [busy, setBusy] = useState(false);

  const from = combineDateAndTime(opens.day, opens.time);
  const until = combineDateAndTime(closes.day, closes.time);
  const error =
    from == null || until == null
      ? 'Enter a date and time.'
      : until <= from
        ? 'Closes must be after Opens.'
        : until <= now
          ? 'Closes must be in the future.'
          : null;
  const late =
    !error && typeof dueAt === 'number' && until != null && until > dueAt;

  const run = async (time: StudentTime | null) => {
    setBusy(true);
    try {
      await onSave(time);
      onClose();
    } catch {
      // The caller shows the error; the dialog stays open.
    } finally {
      setBusy(false);
    }
  };

  const button =
    'px-4 py-2 rounded-xl text-sm font-semibold disabled:opacity-40 disabled:cursor-not-allowed';
  return (
    <Modal
      accent={LIBRARY_HEADER_ACCENTS.quiz}
      isOpen
      onClose={busy ? () => undefined : onClose}
      title={`Schedule ${studentName}`}
      zIndex="z-modal-deep"
      maxWidth="max-w-md"
      contentClassName="px-6 pb-4"
      footer={
        <div className="flex flex-wrap justify-center gap-2">
          {current && (
            <button
              type="button"
              onClick={() => void run(null)}
              disabled={busy}
              {...tourAttr('quiz-student-time.remove')}
              className={`${button} text-brand-red-primary hover:bg-red-50`}
            >
              Remove schedule
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            {...tourAttr('quiz-student-time.cancel')}
            className={`${button} border border-slate-200 text-slate-700 hover:bg-slate-50`}
          >
            Cancel
          </button>
          <Button
            type="button"
            onClick={() => {
              if (from != null && until != null) void run({ from, until });
            }}
            disabled={!!error || busy}
            {...tourAttr('quiz-student-time.save')}
            textCase="sentence"
            shape="xl"
          >
            Save
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-slate-600">
          Only this student can get in at this time. Their class does not
          change.
        </p>
        <TimeRow
          label="Opens"
          value={opens}
          dateAnchor={tourAttr('quiz-student-time.opens-date')}
          timeAnchor={tourAttr('quiz-student-time.opens-time')}
          onChange={(next) => {
            setOpens(next);
            if (closes.day < next.day) setCloses({ ...closes, day: next.day });
          }}
        />
        <TimeRow
          label="Closes"
          value={closes}
          dateAnchor={tourAttr('quiz-student-time.closes-date')}
          timeAnchor={tourAttr('quiz-student-time.closes-time')}
          onChange={setCloses}
        />
        {error ? (
          <p
            role="alert"
            className="text-sm font-semibold text-brand-red-primary"
          >
            {error}
          </p>
        ) : (
          late && (
            <p className="text-sm text-amber-700">
              Any work submitted after the due date will be marked Late.
            </p>
          )
        )}
      </div>
    </Modal>
  );
};
