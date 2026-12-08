import React from 'react';
import { useTranslation } from 'react-i18next';
import { Calculator, ChevronDown } from 'lucide-react';
import { BadgePopover } from '@/components/common/BadgePopover';
import { tourFieldAttr } from '@/config/tourAnchors';
import { formatScoreDelta } from '../history';

const MENU_AMOUNTS: readonly number[] = [5, 10];
const PANEL_WIDTH = 236;

const AmountPanel: React.FC<{
  sign: 1 | -1;
  bgClass: string;
  textClass: string;
  onAmount: (delta: number) => void;
  onCustom: () => void;
}> = ({ sign, bgClass, textClass, onAmount, onCustom }) => {
  const { t } = useTranslation();
  return (
    <div className={`flex gap-2 p-2 ${bgClass}`}>
      {MENU_AMOUNTS.map((amount) => (
        <button
          key={amount}
          type="button"
          // no-tour-anchor: tours stop at the chevron that opens this panel
          onClick={() => onAmount(sign * amount)}
          className={`flex-1 h-16 rounded-xl text-2xl font-black tabular-nums active:scale-95 transition bg-white ${textClass} hover:bg-slate-50 shadow-xs`}
        >
          {formatScoreDelta(sign * amount)}
        </button>
      ))}
      <button
        type="button"
        // no-tour-anchor: tours stop at the chevron that opens this panel
        onClick={onCustom}
        className="flex-1 h-16 rounded-xl flex flex-col items-center justify-center gap-1 text-xs font-bold active:scale-95 transition bg-white/15 text-white hover:bg-white/25"
      >
        <Calculator aria-hidden="true" className="w-5 h-5" />
        {t('widgets.scoreboard.customAmount')}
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
      panelWidth={PANEL_WIDTH}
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
        className="flex items-center justify-center h-full bg-current border-solid border-white hover:brightness-110 transition"
        style={{
          width: chevronWidth,
          borderWidth: 'clamp(1.5px, 1.2cqmin, 3px)',
          borderRadius: 'clamp(3px, 3cqmin, 10px)',
        }}
      >
        <ChevronDown
          aria-hidden="true"
          className="text-white"
          strokeWidth={2.5}
          style={{ width: chevronSize, height: chevronSize }}
        />
      </span>
    </BadgePopover>
  );

  return (
    <div className="flex items-stretch shrink-0 bg-white rounded-lg shadow-xs overflow-hidden">
      {sign < 0 && menu}
      {children}
      {sign > 0 && menu}
    </div>
  );
};
