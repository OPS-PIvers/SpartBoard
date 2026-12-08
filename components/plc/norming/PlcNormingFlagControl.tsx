// Grader flag for PLC norming: pick a level to share an anonymized copy; pick it again to unshare.
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Flag } from 'lucide-react';
import type { PlcNormingLevel, PlcNormingLevelLabels } from '@/types';
import { PLC_NORMING_LEVELS, normingLabelFor } from '@/utils/plcNorming';
import { callSetPlcNormingFlag } from '@/hooks/usePlcNorming';
import { handleRadioGroupKeyDown } from '@/components/common/radioGroupKeyNav';
import { NormingLevelSymbol } from './NormingLevelSymbol';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';

export interface PlcNormingFlagControlProps {
  sessionId: string;
  responseKey: string;
  questionId: string;
  slot: 'primary' | 'addendum';
  /** The teacher's current flag on this answer, if any. */
  level: PlcNormingLevel | null;
  isAudio: boolean;
  labels?: PlcNormingLevelLabels;
  onError?: (message: string) => void;
}

export const PlcNormingFlagControl: React.FC<PlcNormingFlagControlProps> = ({
  sessionId,
  responseKey,
  questionId,
  slot,
  level,
  isAudio,
  labels,
  onError,
}) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [optimistic, setOptimistic] = useState<{
    from: PlcNormingLevel | null;
    to: PlcNormingLevel | null;
  } | null>(null);
  // The listener catching up clears the optimistic value without an effect.
  if (optimistic && !busy && optimistic.from !== level) setOptimistic(null);
  const shown = optimistic ? optimistic.to : level;

  const labelFor = (l: PlcNormingLevel) => normingLabelFor(l, labels);

  // The write itself; target is the exact level to store (or null to clear).
  const write = async (target: PlcNormingLevel | null): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setOptimistic({ from: level, to: target });
    try {
      await callSetPlcNormingFlag({
        sessionId,
        responseKey,
        questionId,
        slot,
        level: target,
      });
      return true;
    } catch (err) {
      setOptimistic(null);
      onError?.(
        err instanceof Error && err.message
          ? err.message
          : t('plcNorming.flag.failed', {
              defaultValue: 'Could not update the norming flag.',
            })
      );
      return false;
    } finally {
      setBusy(false);
    }
  };

  // Click / Space / Enter: toggle off if already active, else select; then close.
  const pick = async (next: PlcNormingLevel) => {
    const target = shown === next ? null : next;
    if (await write(target)) setOpen(false);
  };

  // Arrow/Home/End: always selects (never toggles off) and never closes, since
  // Home/End can land back on the already-checked option with no real move.
  const pickViaKeyNav = (next: PlcNormingLevel) => {
    if (shown !== next) void write(next);
  };

  const flagLabel = shown
    ? t('plcNorming.flag.flaggedAs', {
        defaultValue: 'Flagged for PLC norming: {{level}}',
        level: labelFor(shown),
      })
    : t('plcNorming.flag.button', { defaultValue: 'Flag for PLC norming' });

  return (
    <div className="flex flex-col items-start gap-1.5">
      <button
        {...tourAttr('plc-norming.flag-toggle')}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={flagLabel}
        title={flagLabel}
        className={`touch-target-expand relative inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs font-semibold transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-slate-400 ${
          shown
            ? 'text-slate-700 hover:bg-slate-200'
            : 'text-slate-500 hover:bg-slate-200 hover:text-slate-700'
        }`}
      >
        <Flag
          className={`w-3.5 h-3.5 ${shown ? 'fill-current' : ''}`}
          aria-hidden="true"
        />
        {shown
          ? t('plcNorming.flag.flaggedShort', {
              defaultValue: 'Flagged for PLC',
            })
          : t('plcNorming.flag.buttonShort', {
              defaultValue: 'Flag for PLC',
            })}
        {shown && <NormingLevelSymbol level={shown} className="w-3 h-3" />}
      </button>
      {open && (
        <div className="flex flex-col gap-1.5 rounded-lg border border-slate-200 bg-white p-2 shadow-xs max-w-xs">
          <div
            role="radiogroup"
            aria-label={t('plcNorming.flag.pickLevel', {
              defaultValue: 'Norming level',
            })}
            className="flex items-center gap-1"
            onKeyDown={(e) =>
              handleRadioGroupKeyDown(e, PLC_NORMING_LEVELS, pickViaKeyNav)
            }
          >
            {PLC_NORMING_LEVELS.map((l, idx) => {
              const active = shown === l;
              const tabbable = active || (shown === null && idx === 0);
              return (
                <button
                  {...tourFieldAttr('plc-norming.flag-level', 'plc', l)}
                  key={l}
                  type="button"
                  disabled={busy}
                  onClick={() => void pick(l)}
                  role="radio"
                  aria-checked={active}
                  tabIndex={tabbable ? 0 : -1}
                  aria-label={labelFor(l)}
                  title={labelFor(l)}
                  className={`inline-flex h-7 min-w-8 items-center justify-center rounded-md border px-1.5 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-slate-400 disabled:opacity-50 ${
                    active
                      ? 'border-slate-500 bg-slate-100 text-slate-800'
                      : 'border-slate-200 text-slate-500 hover:border-slate-300 hover:text-slate-700'
                  }`}
                >
                  <NormingLevelSymbol level={l} className="w-3 h-3" />
                </button>
              );
            })}
          </div>
          <p className="text-xxs leading-snug text-slate-500">
            {t('plcNorming.flag.privacy', {
              defaultValue:
                "Your PLC sees a copy without the student's name. Check that the answer doesn't name them.",
            })}
          </p>
          {isAudio && (
            <p className="text-xxs font-semibold leading-snug text-slate-600">
              {t('plcNorming.flag.voice', {
                defaultValue: 'Your PLC will hear this recording.',
              })}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
