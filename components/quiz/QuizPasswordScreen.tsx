import React, { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, KeyRound } from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';
import { Spinner } from '@/components/common/Spinner';
import {
  STUDENT_INPUT,
  STUDENT_PRIMARY_BUTTON,
  StudentScreenError,
  StudentScreenMark,
  StudentScreenShell,
  StudentScreenTitle,
} from '@/components/student/StudentScreenShell';
import {
  QUIZ_PASSWORD_MAX_LENGTH,
  unlockQuizWithPassword,
  type UnlockQuizResult,
} from '@/utils/quizPasswords';

interface QuizPasswordScreenProps {
  sessionId: string;
  /** Called once the password is accepted; joins the quiz. */
  onUnlocked: () => void;
  /** Test seam for the callable. */
  unlock?: (sessionId: string, password: string) => Promise<UnlockQuizResult>;
}

/** Asks a student for the quiz password before the quiz opens. */
export const QuizPasswordScreen: React.FC<QuizPasswordScreenProps> = ({
  sessionId,
  onUnlocked,
  unlock = unlockQuizWithPassword,
}) => {
  const { t } = useTranslation();
  const inputId = useId();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = password.trim() !== '';

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await unlock(sessionId, password);
      if (res.ok) {
        onUnlocked();
        return;
      }
      setError(
        res.waitMinutes
          ? t('quizStudent.password.wait', {
              count: res.waitMinutes,
              defaultValue:
                'Too many wrong passwords. Try again in {{count}} minutes.',
            })
          : t('quizStudent.password.wrong', {
              defaultValue: 'That password is not right. Try again.',
            })
      );
      if (!res.waitMinutes) setPassword('');
    } catch {
      setError(
        t('quizStudent.password.failed', {
          defaultValue: "Couldn't check the password. Try again.",
        })
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <StudentScreenShell>
      <StudentScreenMark icon={KeyRound} />
      <StudentScreenTitle>
        {t('quizStudent.password.title', {
          defaultValue: 'Enter the password',
        })}
      </StudentScreenTitle>
      <p className="mt-2 text-sm text-slate-600">
        {t('quizStudent.password.intro', {
          defaultValue: 'Ask your teacher for the password.',
        })}
      </p>
      <StudentScreenError message={error} />
      <form
        className="mt-6 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && !busy) void submit();
        }}
      >
        <label htmlFor={inputId} className="sr-only">
          {t('quizStudent.password.label', { defaultValue: 'Password' })}
        </label>
        <input
          {...tourAttr('student.quiz.password')}
          id={inputId}
          type="text"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={t('quizStudent.password.label', {
            defaultValue: 'Password',
          })}
          maxLength={QUIZ_PASSWORD_MAX_LENGTH}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus
          className={STUDENT_INPUT}
          required
        />
        <button
          {...tourAttr('student.quiz.password-submit')}
          type="submit"
          disabled={busy || !ready}
          className={`mt-1 ${STUDENT_PRIMARY_BUTTON}`}
        >
          {busy ? (
            <Spinner size="sm" />
          ) : (
            <>
              {t('quizStudent.password.submit', { defaultValue: 'Continue' })}
              <ArrowRight className="h-4 w-4" aria-hidden />
            </>
          )}
        </button>
      </form>
    </StudentScreenShell>
  );
};
