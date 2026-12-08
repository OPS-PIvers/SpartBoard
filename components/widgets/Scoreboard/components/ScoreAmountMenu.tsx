import React from 'react';
import { useTranslation } from 'react-i18next';
import { Calculator, ChevronDown } from 'lucide-react';
import { BadgePopover } from '@/components/common/BadgePopover';
import { tourFieldAttr } from '@/config/tourAnchors';
import { formatScoreDelta } from '../history';

const MENU_AMOUNTS: readonly number[] = [5, 10];
export const SCORE_MENU_VARIANT: 'tiles' | 'stack' | 'team' = 'team';
const PANEL_WIDTH = { tiles: 236, stack: 148, team: 236 } as const;

const AmountPanel: React.FC<{
  sign: 1 | -1;
  bgClass: string;
  textClass: string;
  onAmount: (delta: number) => void;
  onCustom: () => void;
}> = ({ sign, bgClass, textClass, onAmount, onCustom }) => {
  const { t } = useTranslation();
  const custom = t('widgets.scoreboard.customAmount');

  if (SCORE_MENU_VARIANT === 'stack') {
    return (
      <div className="flex flex-col p-1.5">
        {MENU_AMOUNTS.map((amount) => (
          <button
            key={amount}
            type="button"
            // no-tour-anchor: tours stop at the chevron that opens this panel
            onClick={() => onAmount(sign * amount)}
            className={`h-12 px-3 rounded-lg text-left text-2xl font-black tabular-nums ${textClass} hover:bg-slate-100 active:scale-[0.98] transition`}
          >
            {formatScoreDelta(sign * amount)}
          </button>
        ))}
        <span aria-hidden="true" className="h-px bg-slate-200 mx-2 my-1" />
        <button
          type="button"
          // no-tour-anchor: tours stop at the chevron that opens this panel
          onClick={onCustom}
          className="h-11 px-3 rounded-lg flex items-center gap-2 text-base font-bold text-slate-700 hover:bg-slate-100 transition"
        >
          <Calculator aria-hidden="true" className="w-5 h-5 text-slate-500" />
          {custom}
        </button>
      </div>
    );
  }

  const team = SCORE_MENU_VARIANT === 'team';
  const amountClass = team
    ? `bg-white ${textClass} hover:bg-slate-50 shadow-xs`
    : `${bgClass} text-white hover:brightness-110`;
  const customClass = team
    ? 'bg-white/15 text-white hover:bg-white/25'
    : 'bg-slate-100 text-slate-700 hover:bg-slate-200';
  return (
    <div className={`flex gap-2 p-2 ${team ? bgClass : ''}`}>
      {MENU_AMOUNTS.map((amount) => (
        <button
          key={amount}
          type="button"
          // no-tour-anchor: tours stop at the chevron that opens this panel
          onClick={() => onAmount(sign * amount)}
          className={`flex-1 h-16 rounded-xl text-2xl font-black tabular-nums active:scale-95 transition ${amountClass}`}
        >
          {formatScoreDelta(sign * amount)}
        </button>
      ))}
      <button
        type="button"
        // no-tour-anchor: tours stop at the chevron that opens this panel
        onClick={onCustom}
        className={`flex-1 h-16 rounded-xl flex flex-col items-center justify-center gap-1 text-xs font-bold active:scale-95 transition ${customClass}`}
      >
        <Calculator aria-hidden="true" className="w-5 h-5" />
        {custom}
      </button>
    </div>
  );
};

/** A + or - button with a chevron beside it that opens more amounts and Custom. */
export const ScoreSplitButton: React.FC<{
  teamId: string;
  sign: 1 | -1;
  onUpdateScore: (id: string, delta: number) => void;
  /** Set when the chevron menu is on; Custom opens the keypad. */
  onOpenKeypad?: (teamId: string, sign: 1 | -1) => void;
  fieldKey: string;
  widgetId?: string;
  /** Team background and text colors. */
  bgClass: string;
  textClass: string;
  chevronWidth: string;
  chevronSize: string;
  /** The chevron sits on the outer side: left of -, right of +. */
  children: React.ReactNode;
}> = ({
  teamId,
  sign,
  onUpdateScore,
  onOpenKeypad,
  fieldKey,
  widgetId,
  bgClass,
  textClass,
  chevronWidth,
  chevronSize,
  children,
}) => {
  const { t } = useTranslation();
  if (!onOpenKeypad) return <>{children}</>;

  const label =
    sign > 0
      ? t('widgets.scoreboard.moreAddAmounts')
      : t('widgets.scoreboard.moreRemoveAmounts');
  const menu = (
    <BadgePopover
      triggerLabel={label}
      dialogLabel={label}
      align={sign > 0 ? 'end' : 'start'}
      panelWidth={PANEL_WIDTH[SCORE_MENU_VARIANT]}
      flush
      triggerClassName={`self-stretch rounded-none! ${textClass}`}
      triggerAttrs={{
        ...(sign > 0
          ? tourFieldAttr('scoreboard.add-more', 'scoreboard', fieldKey)
          : tourFieldAttr('scoreboard.remove-more', 'scoreboard', fieldKey)),
        'data-tour-widget': widgetId,
      }}
      panel={(close) => (
        <AmountPanel
          sign={sign}
          bgClass={bgClass}
          textClass={textClass}
          onAmount={(delta) => {
            close();
            onUpdateScore(teamId, delta);
          }}
          onCustom={() => {
            close();
            onOpenKeypad(teamId, sign);
          }}
        />
      )}
    >
      <span
        title={label}
        className="flex items-center justify-center h-full hover:bg-slate-50 transition-colors"
        style={{ width: chevronWidth }}
      >
        <ChevronDown
          aria-hidden="true"
          strokeWidth={2.5}
          style={{ width: chevronSize, height: chevronSize }}
        />
      </span>
    </BadgePopover>
  );

  return (
    <div className="flex items-stretch shrink-0 bg-white rounded-lg shadow-xs overflow-hidden">
      {sign < 0 && menu}
      {sign < 0 && (
        <span aria-hidden="true" className="w-px self-stretch bg-slate-200" />
      )}
      {children}
      {sign > 0 && (
        <span aria-hidden="true" className="w-px self-stretch bg-slate-200" />
      )}
      {sign > 0 && menu}
    </div>
  );
};
