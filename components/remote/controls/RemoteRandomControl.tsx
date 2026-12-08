import React, { useState, useCallback, useEffect, useRef } from 'react';
import { Shuffle, RotateCcw } from 'lucide-react';
import { WidgetData, RandomConfig } from '@/types';
import { combineRosterNames } from '@/utils/rosterNameLists';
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
  const config = widget.config as RandomConfig;
  const [isPicking, setIsPicking] = useState(false);
  // Local-only animated name shown during the picking animation.
  // We only call updateWidget once (with the final pick) to avoid spamming
  // Firestore and triggering re-renders on all connected clients.
  const [animatedName, setAnimatedName] = useState<string | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Clean up any in-flight interval on unmount
  useEffect(() => {
    return () => {
      if (intervalRef.current !== null) {
        clearInterval(intervalRef.current);
      }
    };
  }, []);

  const names = combineRosterNames(
    config.firstNames ?? '',
    config.lastNames ?? ''
  );
  const remaining = config.remainingStudents ?? names;
  const picked = config.lastResult;

  const pickStudent = useCallback(() => {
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
        // A fresh round never opens with the name that closed the last one.
        const fresh =
          remaining.length > 0 ? pool : pool.filter((n) => n !== picked);
        const candidates = fresh.length > 0 ? fresh : pool;
        const finalPick = candidates[getRandomInt(candidates.length)];
        const newRemaining = pool.filter((n) => n !== finalPick);
        // Single write to shared state — the final result only
        updateWidget(widget.id, {
          config: {
            ...config,
            lastResult: finalPick,
            remainingStudents: newRemaining,
          },
        });
        setAnimatedName(null);
        setIsPicking(false);
      }
    }, 60);
  }, [config, isPicking, names, picked, remaining, updateWidget, widget.id]);

  const resetPool = () => {
    updateWidget(widget.id, {
      config: { ...config, remainingStudents: names, lastResult: null },
    });
  };

  const firstPick =
    Array.isArray(picked) && picked.length > 0 ? picked[0] : null;
  const pickedName =
    typeof picked === 'string'
      ? picked
      : firstPick !== null
        ? typeof firstPick === 'string'
          ? firstPick
          : (firstPick.names[0] ?? null)
        : null;

  return (
    <div className="flex flex-col items-center gap-6 p-6 h-full justify-center">
      <SectionLabel as="div" size="xs" tone="onDark" space="none">
        Random Picker
      </SectionLabel>

      {/* Result display — shows local animation frame during picking, final result otherwise */}
      <div className="w-full min-h-24 flex items-center justify-center rounded-2xl bg-white/5 border border-white/10 px-4 py-6">
        {(isPicking ? animatedName : pickedName) ? (
          <span className="text-white font-black text-3xl text-center">
            {isPicking ? animatedName : pickedName}
          </span>
        ) : (
          <span className="text-white/30 text-base italic">
            Tap Pick to select a student
          </span>
        )}
      </div>

      {/* Pool status */}
      <div className="text-white/50 text-sm">
        {remaining.length} / {names.length} remaining
      </div>

      {/* Action buttons */}
      <div className="flex gap-3">
        <button /* no-tour-anchor: phone remote page, never on the board */
          onClick={resetPool}
          className="touch-manipulation flex items-center gap-2 px-4 py-3 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white/70 font-bold text-sm transition-all active:scale-95"
          aria-label="Reset pool"
        >
          <RotateCcw className="w-4 h-4" />
          Reset
        </button>
        <button /* no-tour-anchor: phone remote page, never on the board */
          onClick={pickStudent}
          disabled={isPicking || names.length === 0}
          className="touch-manipulation flex items-center gap-3 px-8 py-3 rounded-xl bg-blue-500 hover:bg-blue-600 disabled:opacity-60 text-white font-black text-lg shadow-lg transition-all active:scale-95"
          aria-label="Pick a student"
        >
          <Shuffle className="w-5 h-5" />
          {isPicking ? 'Picking…' : 'Pick!'}
        </button>
      </div>
    </div>
  );
};
