import { Button } from '@/components/common/Button';
import { TextField } from '@/components/common/TextField';
import React, { useEffect, useId, useState } from 'react';
import { Modal } from '@/components/common/Modal';
import { tourAttr } from '@/config/tourAnchors';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import { combineDateAndTime } from '@/utils/localDate';
import { StudentTimeRow as TimeRow } from './StudentTimeRow';
import { useServerNow } from '@/hooks/useServerNow';
import { getServerNow } from '@/utils/serverTime';
import { timeFields as toFields, type StudentTime } from './studentTimeFormat';
import {
  loadQuizPasswords,
  QUIZ_PASSWORD_MAX_LENGTH,
  saveQuizPasswords,
} from '@/utils/quizPasswords';

interface SetStudentTimeDialogProps {
  studentName: string;
  current: StudentTime | null;
  laterCloses?: { from: number | null; until: number } | null;
  canRemove?: boolean;
  dueAt?: number | null;
  now?: number;
  onClose: () => void;
  onSave: (time: StudentTime | null) => Promise<void>;
  password?: {
    sessionId: string;
    teacherUid: string;
    uid: string;
    onError: (message: string) => void;
  };
}

const FIVE_MIN = 5 * 60 * 1000;

type TimeFields = ReturnType<typeof toFields>;
const sameFields = (a: TimeFields, b: TimeFields): boolean =>
  a.day === b.day && a.time === b.time;

export const SetStudentTimeDialog: React.FC<SetStudentTimeDialogProps> = ({
  studentName,
  current,
  laterCloses = null,
  canRemove = current !== null,
  dueAt,
  now: fixedNow,
  onClose,
  onSave,
  password,
}) => {
  const liveNow = useServerNow(30_000);
  const passwordId = useId();
  const [savedPassword, setSavedPassword] = useState<string | undefined>(
    undefined
  );
  const [typedPassword, setTypedPassword] = useState<string | null>(null);
  const passwordSessionId = password?.sessionId;
  const passwordTeacherUid = password?.teacherUid;
  const passwordUid = password?.uid;
  useEffect(() => {
    if (!passwordSessionId || !passwordTeacherUid || !passwordUid) return;
    let cancelled = false;
    loadQuizPasswords(passwordTeacherUid, passwordSessionId)
      .then((saved) => {
        if (!cancelled) setSavedPassword(saved.byUid[passwordUid] ?? '');
      })
      .catch(() => {
        if (!cancelled) setSavedPassword('');
      });
    return () => {
      cancelled = true;
    };
  }, [passwordSessionId, passwordTeacherUid, passwordUid]);
  const passwordValue = typedPassword ?? savedPassword ?? '';
  const passwordChanged =
    savedPassword !== undefined &&
    passwordValue.trim() !== savedPassword.trim();
  const now = fixedNow ?? liveNow;
  const [initial] = useState(() => {
    const saved = current ?? laterCloses;
    const usualStart = Math.ceil(now / FIVE_MIN) * FIVE_MIN;
    return {
      isSaved: saved !== null && saved.from !== null,
      opensNow: !current && saved?.from != null && saved.from <= now,
      opens: toFields(saved?.from ?? usualStart),
      closes: toFields(saved?.until ?? usualStart + 60 * 60 * 1000),
    };
  });
  const [typedOpens, setOpens] = useState<TimeFields | null>(null);
  const savedOpens = initial.opensNow ? toFields(now) : initial.opens;
  const opens = typedOpens ?? savedOpens;
  const [closes, setCloses] = useState(initial.closes);
  const keepsStart = sameFields(opens, savedOpens);
  const keepsSavedTimes =
    initial.isSaved && keepsStart && sameFields(closes, initial.closes);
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

  const startFrom = (shown: number): number => {
    const at = fixedNow ?? getServerNow();
    const underWay =
      keepsStart && current && current.from <= at && at < current.until;
    return underWay ? current.from : Math.max(shown, at);
  };

  const run = async (time: StudentTime | null) => {
    setBusy(true);
    try {
      if (!time || !keepsSavedTimes) await onSave(time);
      if (password && passwordChanged) {
        try {
          await saveQuizPasswords({
            sessionId: password.sessionId,
            byUid: { [password.uid]: passwordValue.trim() || null },
          });
        } catch (err) {
          password.onError('Could not save the password. Try again.');
          throw err;
        }
      }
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
          {canRemove && (
            <button
              type="button"
              onClick={() => void run(null)}
              disabled={busy}
              {...tourAttr('quiz-student-time.remove')}
              className={`${button} max-sm:basis-full text-brand-red-primary hover:bg-red-50`}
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
              if (from != null && until != null)
                void run({ from: startFrom(from), until });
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
        {password && savedPassword !== undefined && (
          <div className="flex items-center gap-3">
            <label
              htmlFor={passwordId}
              className="w-16 shrink-0 text-sm font-semibold text-slate-700"
            >
              Password
            </label>
            <TextField
              id={passwordId}
              value={passwordValue}
              onChange={setTypedPassword}
              maxLength={QUIZ_PASSWORD_MAX_LENGTH}
              placeholder="None"
              autoComplete="off"
              spellCheck={false}
              anchor={tourAttr('quiz-student-time.password')}
              className="min-w-0 flex-1"
            />
          </div>
        )}
        {password && passwordValue.trim() !== '' && (
          <p className="text-sm text-slate-600">
            This password replaces the class password for this student.
          </p>
        )}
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
