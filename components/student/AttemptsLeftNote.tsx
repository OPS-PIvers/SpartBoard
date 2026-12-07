import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, RotateCcw } from 'lucide-react';

/** After a submission: how many attempts the student has left, and Try again. */
export const AttemptsLeftNote: React.FC<{
  /** Null shows only the button. */
  left: number | 'unlimited' | null;
  /** Starts the next attempt; absent hides the button. */
  onTryAgain?: () => void | Promise<void>;
  /** Dark live-quiz screens use light text. */
  dark?: boolean;
  /** The button's colours; brand blue by default. */
  buttonClassName?: string;
  className?: string;
}> = ({ left, onTryAgain, dark = false, buttonClassName, className = '' }) => {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const tryAgain = async () => {
    if (!onTryAgain) return;
    setBusy(true);
    setFailed(false);
    try {
      await onTryAgain();
    } catch (err) {
      console.error('[AttemptsLeftNote] Try again failed:', err);
      setFailed(true);
      setBusy(false);
    }
  };
  return (
    <div
      className={`flex flex-col items-center gap-3 text-center ${className}`}
    >
      {left !== null && (
        <p
          role="status"
          className={`text-base font-semibold ${dark ? 'text-white' : 'text-slate-800'}`}
        >
          {left === 'unlimited'
            ? t('studentAssignment.attemptsUnlimited')
            : t('studentAssignment.attemptsLeft', { count: left })}
        </p>
      )}
      {onTryAgain && (
        // no-tour-anchor: student page; live tours run in the teacher app
        <button
          type="button"
          onClick={() => void tryAgain()}
          disabled={busy}
          className={`inline-flex min-h-[44px] items-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold text-white transition-colors disabled:opacity-60 ${
            buttonClassName ?? 'bg-brand-blue-primary hover:bg-brand-blue-dark'
          }`}
        >
          {busy ? (
            <Loader2
              aria-hidden="true"
              className="h-4 w-4 animate-spin motion-reduce:animate-none"
            />
          ) : (
            <RotateCcw aria-hidden="true" className="h-4 w-4" />
          )}
          {t('studentAssignment.tryAgain')}
        </button>
      )}
      {failed && (
        <p
          role="alert"
          className={`text-sm font-semibold ${dark ? 'text-rose-300' : 'text-rose-700'}`}
        >
          {t('studentAssignment.tryAgainFailed')}
        </p>
      )}
    </div>
  );
};
