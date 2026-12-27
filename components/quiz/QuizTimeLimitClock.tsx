import React, { useState } from 'react';
import { Clock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useServerNow } from '@/hooks/useServerNow';
import { QUIZ_TIME_LIMIT_WARN_MS, formatTimeLeft } from '@/utils/quizTimeLimit';

const ANNOUNCE_AT_MS = [QUIZ_TIME_LIMIT_WARN_MS, 10_000];

export const QuizTimeLimitClock: React.FC<{
  deadline: number;
  light: boolean;
}> = ({ deadline, light }) => {
  const { t } = useTranslation();
  const now = useServerNow(1000);
  const left = Math.max(0, deadline - now);
  const warn = left <= QUIZ_TIME_LIMIT_WARN_MS;
  const [heard, setHeard] = useState<{ left: number; seconds: number | null }>({
    left,
    seconds: null,
  });
  if (heard.left !== left) {
    const crossed = ANNOUNCE_AT_MS.some(
      (mark) => heard.left > mark && left <= mark && left > 0
    );
    setHeard({
      left,
      seconds: !warn ? null : crossed ? Math.ceil(left / 1000) : heard.seconds,
    });
  }
  const tone = warn
    ? light
      ? 'text-amber-700 font-semibold'
      : 'text-amber-300 font-semibold'
    : 'text-slate-500';
  const text = formatTimeLeft(left);
  return (
    <span
      role="timer"
      aria-label={t('quizTimeLimit.left', 'Time left {{time}}', { time: text })}
      className={`inline-flex items-center gap-1 text-xs tabular-nums ${tone}`}
    >
      <Clock className="w-3.5 h-3.5" aria-hidden />
      {text}
      <span className="sr-only" aria-live="polite">
        {heard.seconds === null
          ? ''
          : t('quizStudent.timer.secondsLeft', { count: heard.seconds })}
      </span>
    </span>
  );
};
