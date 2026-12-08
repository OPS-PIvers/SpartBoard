import { Button } from '@/components/common/Button';
import React, { useState } from 'react';
import { tourAttr } from '@/config/tourAnchors';
import { Z_INDEX } from '@/config/zIndex';
import { bellCardText, type BellCard, type BellEntry } from './bellReminder';
import { Checkbox } from '@/components/common/Checkbox';

export interface BellReminderCardProps {
  card: BellCard;
  busy?: boolean;
  /** Close or Schedule, with the ticked entries. */
  onPrimary: (entries: BellEntry[]) => void;
  /** Keep open or Dismiss: every entry on the card. */
  onSecondary: () => void;
}

const BUTTON =
  'px-4 py-2 rounded-xl text-sm font-semibold disabled:opacity-40 disabled:cursor-not-allowed';

/** B1 to B4: one corner card on the board for work still open after class. */
export const BellReminderCard: React.FC<BellReminderCardProps> = ({
  card,
  busy,
  onPrimary,
  onSecondary,
}) => {
  const text = bellCardText(card);
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());
  const several = card.entries.length > 1;
  const ticked = card.entries.filter((e) => !unticked.has(e.dismissKey));
  const toggle = (key: string) => {
    const next = new Set(unticked);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setUnticked(next);
  };
  return (
    <div
      role="region"
      aria-label={text.title}
      aria-busy={busy ? true : undefined}
      data-settings-exclude
      className="fixed w-[min(360px,calc(100vw-32px))] rounded-2xl border border-slate-200 bg-white p-4 text-slate-800 shadow-xl"
      style={{
        zIndex: Z_INDEX.bellReminder,
        right: 'calc(1rem + env(safe-area-inset-right, 0px))',
        bottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))',
      }}
    >
      <p role="status" className="font-semibold [overflow-wrap:anywhere]">
        {text.title}
      </p>
      {text.body && (
        <p className="mt-1 text-sm text-slate-600 [overflow-wrap:anywhere]">
          {text.body}
        </p>
      )}
      {(several || !text.body) && (
        <ul className="mt-2 max-h-48 overflow-y-auto scroll-inset pb-1">
          {card.entries.map((e) => (
            <li key={e.dismissKey} className="py-1">
              {!several ? (
                <p className="text-sm [overflow-wrap:anywhere]">
                  {text.entryLine(e)}
                </p>
              ) : (
                <label className="flex cursor-pointer items-center gap-2.5 text-sm">
                  <Checkbox
                    checked={!unticked.has(e.dismissKey)}
                    onChange={() => toggle(e.dismissKey)}
                    disabled={busy}
                  />
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    {text.entryLine(e)}
                  </span>
                </label>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        <button
          type="button"
          onClick={onSecondary}
          disabled={busy}
          {...tourAttr('bell-reminder.secondary')}
          className={`${BUTTON} border border-slate-200 text-slate-700 hover:bg-slate-50`}
        >
          {text.secondary}
        </button>
        <Button
          type="button"
          onClick={() => onPrimary(ticked)}
          disabled={(busy ?? false) || ticked.length === 0}
          {...tourAttr('bell-reminder.primary')}
          textCase="sentence"
          shape="xl"
        >
          {text.primary}
        </Button>
      </div>
    </div>
  );
};
