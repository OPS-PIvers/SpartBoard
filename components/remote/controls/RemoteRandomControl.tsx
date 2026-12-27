import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Shuffle, RotateCcw } from 'lucide-react';
import { WidgetData, RandomConfig } from '@/types';
import {
  presentRosterStudents,
  randomStudentNames,
} from '@/components/widgets/random/widgetRoster';
import { useWidgetRoster } from '@/components/common/useWidgetRoster';
import { useRosterGroupsGate } from '@/hooks/useRosterGroupsGate';
import { getRandomInt } from '@/utils/randomHelpers';
import { SectionLabel } from '@/components/common/SectionLabel';

interface RemoteRandomControlProps {
  widget: WidgetData;
  updateWidget: (id: string, updates: Partial<WidgetData>) => void;
}

export const RemoteRandomControl: React.FC<RemoteRandomControlProps> = ({
  widget,
  updateWidget,
}) => {
  const { t } = useTranslation();
  const config = widget.config as RandomConfig;
  const mode = config.mode ?? 'single';
  const rosterGroupsEnabled = useRosterGroupsGate();
  const { roster } = useWidgetRoster(widget);
  const classRoster =
    (config.rosterMode ?? 'class') === 'class' ? roster : null;
  const [isPicking, setIsPicking] = useState(false);
  const [animatedName, setAnimatedName] = useState<string | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (intervalRef.current !== null) {
        clearInterval(intervalRef.current);
      }
    };
  }, []);

  const names = randomStudentNames(
    config,
    classRoster &&
      presentRosterStudents(
        classRoster,
        rosterGroupsEnabled ? (config.rosterPoolGroupId ?? null) : null
      )
  );
  const picked = config.lastResult;
  const undrawn = (config.remainingStudents ?? []).filter((n) =>
    names.includes(n)
  );
  const remaining = picked == null && undrawn.length === 0 ? names : undrawn;
  const rosterNotLoaded =
    classRoster !== null &&
    classRoster.students.length === 0 &&
    classRoster.studentCount > 0;
  const boardPicks = mode !== 'single' || rosterNotLoaded;
  const canPick = names.length > 0 || rosterNotLoaded;

  const pickOnBoard = () => {
    updateWidget(widget.id, {
      config: {
        externalTrigger: Math.max(
          Date.now(),
          (config.externalTrigger ?? 0) + 1
        ),
      },
    });
  };

  const pickStudent = () => {
    if (isPicking || names.length === 0) return;
    setIsPicking(true);

    let frames = 0;
    const pool = remaining.length > 0 ? remaining : names;

    if (intervalRef.current !== null) clearInterval(intervalRef.current);
    intervalRef.current = setInterval(() => {
      setAnimatedName(pool[Math.floor(Math.random() * pool.length)]);
      frames++;
      if (frames >= 10) {
        const ref = intervalRef.current;
        if (ref !== null) clearInterval(ref);
        intervalRef.current = null;
        const fresh =
          remaining.length > 0 ? pool : pool.filter((n) => n !== picked);
        const candidates = fresh.length > 0 ? fresh : pool;
        const finalPick = candidates[getRandomInt(candidates.length)];
        const pickedIndex = pool.indexOf(finalPick);
        const newRemaining = pool.filter((_, i) => i !== pickedIndex);
        updateWidget(widget.id, {
          config: {
            lastResult: finalPick,
            remainingStudents: newRemaining,
            ...(classRoster && !config.rosterId
              ? { rosterId: classRoster.id }
              : {}),
          },
        });
        setAnimatedName(null);
        setIsPicking(false);
      }
    }, 60);
  };

  const resetPool = () => {
    updateWidget(widget.id, {
      config: { remainingStudents: names, lastResult: null },
    });
  };

  const pickedName = typeof picked === 'string' ? picked : null;
  const shownText =
    mode !== 'single'
      ? t(`widgets.random.modes.${mode}`)
      : isPicking
        ? animatedName
        : pickedName;

  return (
    <div className="flex flex-col items-center gap-6 p-6 h-full justify-center">
      <SectionLabel as="div" size="xs" tone="onDark" space="none">
        Random Picker
      </SectionLabel>

      {/* Result display — shows local animation frame during picking, final result otherwise */}
      <div className="w-full min-h-24 flex items-center justify-center rounded-2xl bg-white/5 border border-white/10 px-4 py-6">
        {shownText ? (
          <span className="text-white font-black text-3xl text-center">
            {shownText}
          </span>
        ) : (
          <span className="text-white/30 text-base italic">
            Tap Pick to select a student
          </span>
        )}
      </div>

      {/* Pool status */}
      {!boardPicks && (
        <div className="text-white/50 text-sm">
          {remaining.length} / {names.length} remaining
        </div>
      )}

      {/* Action buttons */}
      <div className="flex gap-3">
        {mode === 'single' && (
          <button /* no-tour-anchor: phone remote page, never on the board */
            onClick={resetPool}
            className="touch-manipulation flex items-center gap-2 px-4 py-3 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white/70 font-bold text-sm transition-all active:scale-95"
            aria-label="Reset pool"
          >
            <RotateCcw className="w-4 h-4" />
            Reset
          </button>
        )}
        <button /* no-tour-anchor: phone remote page, never on the board */
          onClick={boardPicks ? pickOnBoard : pickStudent}
          disabled={isPicking || !canPick}
          className="touch-manipulation flex items-center gap-3 px-8 py-3 rounded-xl bg-blue-500 hover:bg-blue-600 disabled:opacity-60 text-white font-black text-lg shadow-lg transition-all active:scale-95"
          aria-label={mode === 'single' ? 'Pick a student' : 'Randomize'}
        >
          <Shuffle className="w-5 h-5" />
          {isPicking ? 'Picking…' : mode === 'single' ? 'Pick!' : 'Randomize'}
        </button>
      </div>
    </div>
  );
};
