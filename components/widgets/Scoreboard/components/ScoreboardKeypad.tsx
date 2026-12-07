import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Delete } from 'lucide-react';
import type { ScoreboardTeam } from '@/types';
import { normalizeScoreboardColor } from '@/config/scoreboard';

const MAX_DIGITS = 4;
const DIGIT_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

const focusOnMount = (el: HTMLDivElement | null) =>
  el?.focus({ preventScroll: true });

const keyFont = 'calc(clamp(12px, 8cqmin, 44px) * var(--widget-text-scale, 1))';
const keyClass =
  'flex items-center justify-center min-h-0 min-w-0 rounded-lg bg-slate-100 text-slate-800 font-bold tabular-nums leading-none hover:bg-slate-200 active:scale-95 transition [-webkit-tap-highlight-color:transparent]';

export const ScoreboardKeypad: React.FC<{
  team: ScoreboardTeam;
  initialSign: 1 | -1;
  onSubmit: (delta: number) => void;
  onClose: () => void;
}> = ({ team, initialSign, onSubmit, onClose }) => {
  const { t } = useTranslation();
  const [sign, setSign] = useState<1 | -1>(initialSign);
  const [digits, setDigits] = useState('');
  const amount = Number(digits || '0');
  const colorClass = normalizeScoreboardColor(team.color);

  const pressDigit = (digit: string) =>
    setDigits((current) => {
      if (current.length >= MAX_DIGITS) return current;
      return current === '0' ? digit : current + digit;
    });
  const deleteDigit = () => setDigits((current) => current.slice(0, -1));
  const submit = () => {
    if (amount > 0) onSubmit(sign * amount);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^[0-9]$/.test(e.key)) pressDigit(e.key);
    else if (e.key === 'Backspace') deleteDigit();
    else if (e.key === 'Enter') submit();
    else if (e.key === 'Escape') onClose();
    else if (e.key === '+' || e.key === '-') setSign(e.key === '+' ? 1 : -1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const confirmLabel =
    sign > 0
      ? t('widgets.scoreboard.addPoints', { count: amount })
      : t('widgets.scoreboard.removePoints', { count: amount });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={team.name}
      tabIndex={-1}
      ref={focusOnMount}
      onKeyDown={handleKeyDown}
      className="absolute inset-0 z-20 bg-white outline-none select-none"
      style={{ containerType: 'size' }}
    >
      <div
        className="grid h-full w-full [grid-template-areas:'info'_'keys'_'actions'] grid-rows-[auto_minmax(0,1fr)_auto] grid-cols-[minmax(0,1fr)] [@container(min-aspect-ratio:1.2)]:[grid-template-areas:'info_keys'_'actions_keys'] [@container(min-aspect-ratio:1.2)]:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] [@container(min-aspect-ratio:1.2)]:grid-rows-[minmax(0,1fr)_auto]"
        style={{
          padding: 'clamp(6px, 4cqmin, 24px)',
          gap: 'clamp(4px, 3cqmin, 16px)',
        }}
      >
        <div className="[grid-area:info] flex flex-col justify-center min-w-0 min-h-0">
          <div
            className="flex items-center font-bold text-slate-700 min-w-0"
            style={{
              fontSize:
                'calc(clamp(11px, 6cqmin, 28px) * var(--widget-text-scale, 1))',
              gap: 'clamp(4px, 2cqmin, 10px)',
            }}
          >
            <span
              aria-hidden="true"
              className={`${colorClass} rounded-full shrink-0`}
              style={{ width: '0.7em', height: '0.7em' }}
            />
            <span className="line-clamp-2 wrap-break-word leading-tight">
              {team.name}
            </span>
          </div>
          <div
            aria-live="polite"
            className="font-black text-slate-900 tabular-nums leading-none"
            style={{
              fontSize:
                'calc(clamp(20px, 16cqmin, 96px) * var(--widget-text-scale, 1))',
              marginTop: 'clamp(2px, 1.5cqmin, 10px)',
            }}
          >
            {sign > 0 ? '+' : '−'}
            {amount}
          </div>
        </div>

        <div
          className="[grid-area:keys] grid grid-cols-3 grid-rows-4 min-h-0"
          style={{ gap: 'clamp(3px, 2cqmin, 10px)' }}
        >
          {DIGIT_KEYS.map((digit) => (
            <button
              key={digit}
              type="button"
              // no-tour-anchor: the keypad only opens on a long press
              onClick={() => pressDigit(digit)}
              className={keyClass}
              style={{ fontSize: keyFont }}
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            // no-tour-anchor: the keypad only opens on a long press
            onClick={() => setSign((s) => (s > 0 ? -1 : 1))}
            aria-label={
              sign > 0
                ? t('widgets.scoreboard.switchToRemove')
                : t('widgets.scoreboard.switchToAdd')
            }
            title={
              sign > 0
                ? t('widgets.scoreboard.switchToRemove')
                : t('widgets.scoreboard.switchToAdd')
            }
            className={keyClass}
            style={{ fontSize: keyFont }}
          >
            +/{'−'}
          </button>
          <button
            type="button"
            // no-tour-anchor: the keypad only opens on a long press
            onClick={() => pressDigit('0')}
            className={keyClass}
            style={{ fontSize: keyFont }}
          >
            0
          </button>
          <button
            type="button"
            // no-tour-anchor: the keypad only opens on a long press
            onClick={deleteDigit}
            aria-label={t('widgets.scoreboard.deleteDigit')}
            title={t('widgets.scoreboard.deleteDigit')}
            className={keyClass}
            style={{ fontSize: keyFont }}
          >
            <Delete
              style={{ width: '1em', height: '1em' }}
              aria-hidden="true"
            />
          </button>
        </div>

        <div
          className="[grid-area:actions] flex items-stretch min-w-0 [@container(min-aspect-ratio:1.2)]:flex-col-reverse"
          style={{
            gap: 'clamp(4px, 2cqmin, 10px)',
            fontSize:
              'calc(clamp(11px, 5cqmin, 24px) * var(--widget-text-scale, 1))',
          }}
        >
          <button
            type="button"
            // no-tour-anchor: the keypad only opens on a long press
            onClick={onClose}
            className="flex-1 min-w-0 rounded-lg border border-slate-200 bg-white text-slate-700 font-bold hover:bg-slate-50 active:scale-95 transition leading-tight"
            style={{ padding: 'clamp(4px, 2.5cqmin, 14px)' }}
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            // no-tour-anchor: the keypad only opens on a long press
            onClick={submit}
            disabled={amount === 0}
            className={`flex-[1.6] [@container(min-aspect-ratio:1.2)]:flex-1 min-w-0 rounded-lg ${colorClass} text-white font-bold hover:brightness-110 active:scale-95 transition leading-tight disabled:opacity-40 disabled:active:scale-100`}
            style={{ padding: 'clamp(4px, 2.5cqmin, 14px)' }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
