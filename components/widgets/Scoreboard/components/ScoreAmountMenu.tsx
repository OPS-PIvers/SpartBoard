import React, { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Calculator, Ellipsis } from 'lucide-react';
import { BadgePopover } from '@/components/common/BadgePopover';
import { tourFieldAttr } from '@/config/tourAnchors';
import { formatScoreDelta } from '../history';

const MENU_AMOUNTS: readonly number[] = [5, 10];
const PANEL_WIDTH = 160;

const AmountPanel: React.FC<{
  bgClass: string;
  textClass: string;
  onAmount: (delta: number) => void;
  onCustom: () => void;
}> = ({ bgClass, textClass, onAmount, onCustom }) => {
  const { t } = useTranslation();
  const tile = `h-10 rounded-lg text-lg font-black tabular-nums active:scale-95 transition bg-white ${textClass} hover:bg-slate-50 shadow-xs`;
  return (
    <div
      className={`grid grid-cols-2 gap-1.5 p-1.5 rounded-xl border-2 border-white ${bgClass}`}
    >
      {MENU_AMOUNTS.flatMap((amount) =>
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

/** One button per team that opens -5, +5, -10, +10 and Custom. */
export const ScoreOptionsButton: React.FC<{
  teamId: string;
  onUpdateScore: (id: string, delta: number) => void;
  /** Custom opens the keypad. */
  onOpenKeypad: (teamId: string, sign: 1 | -1) => void;
  fieldKey: string;
  widgetId?: string;
  /** Team background and text colors. */
  bgClass: string;
  textClass: string;
  size: string;
  iconSize: string;
}> = ({
  teamId,
  onUpdateScore,
  onOpenKeypad,
  fieldKey,
  widgetId,
  bgClass,
  textClass,
  size,
  iconSize,
}) => {
  const { t } = useTranslation();
  const label = t('widgets.scoreboard.moreAmounts');
  const wrapRef = useRef<HTMLSpanElement>(null);
  return (
    <span ref={wrapRef} className="inline-flex">
      <BadgePopover
        triggerLabel={label}
        dialogLabel={label}
        panelWidth={PANEL_WIDTH}
        flush
        triggerClassName={`rounded-lg! ${textClass}`}
        triggerAttrs={{
          ...tourFieldAttr('scoreboard.more-amounts', 'scoreboard', fieldKey),
          'data-tour-widget': widgetId,
        }}
        panel={(close) => (
          <AmountPanel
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
        <span
          title={label}
          className="flex items-center justify-center bg-current rounded-lg border-solid border-white hover:brightness-110 transition"
          style={{
            width: size,
            height: size,
            borderWidth: 'clamp(2px, 0.8cqmin, 3px)',
          }}
        >
          <Ellipsis
            aria-hidden="true"
            className="text-white"
            strokeWidth={3}
            style={{ width: iconSize, height: iconSize }}
          />
        </span>
      </BadgePopover>
    </span>
  );
};
