import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Delete, X } from 'lucide-react';
import type { ScoreboardTeam } from '@/types';
import {
  SCOREBOARD_TEXT_COLORS,
  normalizeScoreboardColor,
} from '@/config/scoreboard';

const MAX_DIGITS = 4;
const DIGIT_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

const focusOnMount = (el: HTMLDivElement | null) =>
  el?.focus({ preventScroll: true });

const scaled = (size: string) => `calc(${size} * var(--widget-text-scale, 1))`;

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
  const bg = normalizeScoreboardColor(team.color);
  const text = SCOREBOARD_TEXT_COLORS[bg];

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
    else if (e.key === 'Enter') {
      // A focused button handles its own Enter.
      if (e.target instanceof HTMLButtonElement) return;
      submit();
    } else if (e.key === 'Escape') onClose();
    else if (e.key === '+' || e.key === '-') setSign(e.key === '+' ? 1 : -1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const keyFont = scaled('clamp(14px, 9cqmin, 52px)');
  const keyClass = `flex items-center justify-center min-h-0 min-w-0 font-bold tabular-nums leading-none active:scale-95 transition [-webkit-tap-highlight-color:transparent] rounded-xl bg-white/15 text-white hover:bg-white/25`;
  const segmentClass = (on: boolean) =>
    `flex-1 min-w-0 rounded-lg font-bold leading-none transition ${on ? `bg-white ${text} shadow-xs` : 'text-white/85 hover:bg-white/10'}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={team.name}
      tabIndex={-1}
      ref={focusOnMount}
      onKeyDown={handleKeyDown}
      className={`absolute inset-0 z-20 outline-none select-none rounded-[inherit] ${bg} text-white`}
      style={{ containerType: 'size' }}
    >
      <div
        className="grid h-full w-full [grid-template-areas:'head'_'amount'_'keys'_'confirm'] grid-rows-[auto_auto_minmax(0,1fr)_auto] grid-cols-[minmax(0,1fr)] [@container(min-aspect-ratio:1.2)]:[grid-template-areas:'head_head'_'amount_keys'_'confirm_keys'] [@container(min-aspect-ratio:1.2)]:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] [@container(min-aspect-ratio:1.2)]:grid-rows-[auto_minmax(0,1fr)_auto]"
        style={{
          padding: 'clamp(18px, 4cqmin, 28px)',
          columnGap: 'clamp(8px, 5cqmin, 32px)',
          rowGap: 'clamp(6px, 3cqmin, 20px)',
        }}
      >
        <div
          className="[grid-area:head] flex items-center min-w-0"
          style={{ gap: 'clamp(4px, 2cqmin, 12px)' }}
        >
          <div
            role="radiogroup"
            className={`flex flex-1 min-w-0 rounded-xl bg-black/15`}
            style={{
              padding: 'clamp(2px, 0.8cqmin, 5px)',
              fontSize: scaled('clamp(11px, 5cqmin, 26px)'),
            }}
          >
            {([1, -1] as const).map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={sign === s}
                // no-tour-anchor: the keypad only opens on a long press
                onClick={() => setSign(s)}
                className={segmentClass(sign === s)}
                style={{ padding: 'clamp(5px, 2.2cqmin, 14px) 0.5em' }}
              >
                {s > 0
                  ? t('widgets.scoreboard.addSign')
                  : t('widgets.scoreboard.removeSign')}
              </button>
            ))}
          </div>
          <button
            type="button"
            // no-tour-anchor: the keypad only opens on a long press
            onClick={onClose}
            aria-label={t('common.cancel')}
            title={t('common.cancel')}
            className={`shrink-0 flex items-center justify-center rounded-lg transition text-white/80 hover:bg-white/15`}
            style={{ padding: 'clamp(4px, 1.8cqmin, 12px)' }}
          >
            <X
              aria-hidden="true"
              style={{
                width: 'clamp(16px, 6cqmin, 36px)',
                height: 'clamp(16px, 6cqmin, 36px)',
              }}
            />
          </button>
        </div>

        <div className="[grid-area:amount] flex flex-col justify-center min-w-0 min-h-0">
          <div
            className={`font-bold truncate text-white/90`}
            style={{ fontSize: scaled('clamp(11px, 5.5cqmin, 30px)') }}
            title={team.name}
          >
            {team.name}
          </div>
          <div
            aria-live="polite"
            className={`font-black tabular-nums leading-none text-white`}
            style={{
              fontSize: scaled('clamp(28px, 22cqmin, 160px)'),
              marginTop: 'clamp(2px, 1cqmin, 8px)',
            }}
          >
            {sign > 0 ? '+' : '−'}
            {amount}
          </div>
        </div>

        <div
          className={`[grid-area:keys] grid grid-cols-3 grid-rows-4 min-h-0`}
          style={{ gap: 'clamp(4px, 2cqmin, 12px)' }}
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
            onClick={() => setDigits('')}
            aria-label={t('widgets.scoreboard.clearAmount')}
            className={keyClass}
            style={{ fontSize: scaled('clamp(11px, 5.5cqmin, 30px)') }}
          >
            {t('widgets.scoreboard.clearAmount')}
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

        <button
          type="button"
          // no-tour-anchor: the keypad only opens on a long press
          onClick={submit}
          disabled={amount === 0}
          className={`[grid-area:confirm] w-full min-w-0 rounded-xl font-bold leading-tight active:scale-[0.98] transition disabled:opacity-50 disabled:active:scale-100 bg-white ${text} shadow-xs hover:bg-slate-50`}
          style={{
            padding: 'clamp(8px, 3cqmin, 20px)',
            fontSize: scaled('clamp(12px, 5.5cqmin, 30px)'),
          }}
        >
          {sign > 0
            ? t('widgets.scoreboard.addPoints', { count: amount })
            : t('widgets.scoreboard.removePoints', { count: amount })}
        </button>
      </div>
    </div>
  );
};
