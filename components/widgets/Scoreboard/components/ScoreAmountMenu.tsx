import React, { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Calculator } from 'lucide-react';
import { BadgePopover } from '@/components/common/BadgePopover';
import { tourFieldAttr } from '@/config/tourAnchors';
import { formatScoreDelta } from '../history';

const PANEL_WIDTH = 160;

const AmountPanel: React.FC<{
  amounts: readonly number[];
  bgClass: string;
  textClass: string;
  onAmount: (delta: number) => void;
  onCustom: () => void;
}> = ({ amounts, bgClass, textClass, onAmount, onCustom }) => {
  const { t } = useTranslation();
  const tile = `h-10 rounded-lg text-lg font-black tabular-nums active:scale-95 transition bg-white ${textClass} hover:bg-slate-50 shadow-xs`;
  return (
    <div
      className={`grid grid-cols-2 gap-1.5 p-1.5 rounded-xl border-2 border-white ${bgClass}`}
    >
      {amounts.flatMap((amount) =>
        [-amount, amount].map((delta) => (
          <button
            key={delta}
            type="button"
            // no-tour-anchor: tours stop at the button that opens this panel
            onClick={() => onAmount(delta)}
            className={tile}
          >
            {formatScoreDelta(delta)}
          </button>
        ))
      )}
      <button
        type="button"
        // no-tour-anchor: tours stop at the button that opens this panel
        onClick={onCustom}
        className="col-span-2 h-9 rounded-lg flex items-center justify-center gap-1.5 text-sm font-bold active:scale-[0.98] transition border-2 border-white text-white hover:bg-white/15"
      >
        <Calculator aria-hidden="true" className="w-4 h-4" />
        {t('widgets.scoreboard.customAmount')}
      </button>
    </div>
  );
};

interface AmountProps {
  amounts: readonly number[];
  teamId: string;
  onUpdateScore: (id: string, delta: number) => void;
  /** Custom opens the keypad. */
  onOpenKeypad: (teamId: string, sign: 1 | -1) => void;
  fieldKey: string;
  widgetId?: string;
  /** Team background and text colors. */
  bgClass: string;
  textClass: string;
}

/** Opens -5, +5, -10, +10 and Custom from whatever trigger it wraps. */
const ScoreAmountPopover: React.FC<
  AmountProps & {
    label: string;
    triggerLabel: string;
    triggerClassName: string;
    children: React.ReactNode;
  }
> = ({
  amounts,
  teamId,
  onUpdateScore,
  onOpenKeypad,
  fieldKey,
  widgetId,
  bgClass,
  textClass,
  label,
  triggerLabel,
  triggerClassName,
  children,
}) => {
  const wrapRef = useRef<HTMLSpanElement>(null);
  return (
    <span ref={wrapRef} className="inline-flex">
      <BadgePopover
        triggerLabel={triggerLabel}
        dialogLabel={label}
        panelWidth={PANEL_WIDTH}
        flush
        triggerClassName={triggerClassName}
        triggerAttrs={{
          ...tourFieldAttr('scoreboard.more-amounts', 'scoreboard', fieldKey),
          'data-tour-widget': widgetId,
        }}
        panel={(close) => (
          <AmountPanel
            amounts={amounts}
            bgClass={bgClass}
            textClass={textClass}
            onAmount={(delta) => {
              close();
              // Keeps focus in the widget so Ctrl+Z and Tab still work.
              wrapRef.current?.querySelector('button')?.focus();
              onUpdateScore(teamId, delta);
            }}
            onCustom={() => {
              close();
              onOpenKeypad(teamId, 1);
            }}
          />
        )}
      >
        {children}
      </BadgePopover>
    </span>
  );
};

/** The score itself opens the amounts. */
export const ScoreTapTarget: React.FC<AmountProps & { score: number }> = ({
  score,
  ...props
}) => {
  const { t } = useTranslation();
  return (
    <ScoreAmountPopover
      {...props}
      label={t('widgets.scoreboard.moreAmounts')}
      triggerLabel={t('widgets.scoreboard.scoreMoreAmounts', { score })}
      triggerClassName="rounded-xl! hover:bg-white/15 active:scale-95 transition px-[0.12em]"
    >
      {score}
    </ScoreAmountPopover>
  );
};
