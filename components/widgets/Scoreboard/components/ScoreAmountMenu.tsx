import React from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown } from 'lucide-react';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { tourFieldAttr } from '@/config/tourAnchors';
import { formatScoreDelta } from '../history';

const MENU_AMOUNTS: readonly number[] = [5, 10];

/** A + or - button with a chevron beside it that opens more amounts and Custom. */
export const ScoreSplitButton: React.FC<{
  teamId: string;
  sign: 1 | -1;
  onUpdateScore: (id: string, delta: number) => void;
  /** Set when the chevron menu is on; Custom opens the keypad. */
  onOpenKeypad?: (teamId: string, sign: 1 | -1) => void;
  fieldKey: string;
  widgetId?: string;
  /** Team text color for the chevron. */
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
  textClass,
  chevronWidth,
  chevronSize,
  children,
}) => {
  const { t } = useTranslation();
  if (!onOpenKeypad) return <>{children}</>;

  const menu = (
    <OverflowMenu
      stretch
      destructiveLast={false}
      triggerIcon={ChevronDown}
      ariaLabel={
        sign > 0
          ? t('widgets.scoreboard.moreAddAmounts')
          : t('widgets.scoreboard.moreRemoveAmounts')
      }
      triggerClassName={`${textClass} hover:bg-slate-50 ${sign > 0 ? 'rounded-r-lg' : 'rounded-l-lg'}`}
      triggerStyle={{ width: chevronWidth }}
      iconStyle={{ width: chevronSize, height: chevronSize, strokeWidth: 2.5 }}
      triggerAnchor={{
        ...(sign > 0
          ? tourFieldAttr('scoreboard.add-more', 'scoreboard', fieldKey)
          : tourFieldAttr('scoreboard.remove-more', 'scoreboard', fieldKey)),
        'data-tour-widget': widgetId,
      }}
      items={[
        ...MENU_AMOUNTS.map((amount) => ({
          id: String(amount),
          label: formatScoreDelta(sign * amount),
          onClick: () => onUpdateScore(teamId, sign * amount),
        })),
        {
          id: 'custom',
          label: t('widgets.scoreboard.customAmount'),
          onClick: () => onOpenKeypad(teamId, sign),
        },
      ]}
    />
  );

  return (
    <div className="flex items-stretch shrink-0 bg-white rounded-lg shadow-xs">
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
