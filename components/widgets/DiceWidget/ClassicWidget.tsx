import React, { useState, useEffect, useRef } from 'react';
import {
  useGlobalStyle,
  useDashboardActions,
} from '@/context/dashboardCanvasStore';
import { WidgetData, DiceConfig } from '@/types';
import { RefreshCw } from 'lucide-react';
import { WidgetLayout } from '@/components/widgets/WidgetLayout';
import { DiceFace } from './components/DiceFace';
import { getDiceAudioCtx, playRollSound } from './utils/audio';
import { tourAttr } from '@/config/tourAnchors';

export const ClassicDiceWidget: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => {
  const globalStyle = useGlobalStyle();
  const { updateWidget } = useDashboardActions();
  const config = widget.config as DiceConfig;
  const diceCount = config.count ?? 1;
  const { diceColor = '#ffffff', dotColor = '#1e293b' } = config;

  const [animatedValues, setAnimatedValues] = useState<number[]>(() =>
    config.lastRoll?.length === diceCount
      ? config.lastRoll
      : new Array<number>(diceCount).fill(1)
  );
  const [prevDiceCount, setPrevDiceCount] = useState(diceCount);
  const [isRolling, setIsRolling] = useState(false);

  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Keep refs to the latest prop values so the roll interval always reads the
  // current diceCount/config even if props change mid-roll.
  const diceCountRef = useRef(diceCount);
  const configRef = useRef(config);
  const widgetIdRef = useRef(widget.id);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read by the roll interval
  diceCountRef.current = diceCount;
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read by the roll interval
  configRef.current = config;
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read by the roll interval
  widgetIdRef.current = widget.id;

  const rollingRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
  }, []);

  const roll = async () => {
    if (rollingRef.current) return;
    rollingRef.current = true;

    const ctx = getDiceAudioCtx();
    if (ctx && ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // roll silently if audio can't resume
      }
      if (!mountedRef.current) return;
    }

    setIsRolling(true);
    let rolls = 0;
    const maxRolls = 12;

    intervalRef.current = setInterval(() => {
      setAnimatedValues((prev) =>
        prev.map(() => Math.floor(Math.random() * 6) + 1)
      );
      playRollSound();
      rolls++;

      if (rolls >= maxRolls) {
        if (intervalRef.current) {
          clearInterval(intervalRef.current);
          intervalRef.current = null;
        }
        // Read from refs so we always use the current values even if props
        // changed while the roll was in progress.
        const currentDiceCount = diceCountRef.current;
        const currentConfig = configRef.current;
        const currentWidgetId = widgetIdRef.current;
        const finalValues = Array.from(
          { length: currentDiceCount },
          () => Math.floor(Math.random() * 6) + 1
        );
        setAnimatedValues(finalValues);
        updateWidget(currentWidgetId, {
          config: { ...currentConfig, lastRoll: finalValues },
        });
        rollingRef.current = false;
        setIsRolling(false);
      }
    }, 80);
  };

  if (diceCount !== prevDiceCount || animatedValues.length !== diceCount) {
    if (diceCount !== prevDiceCount) setPrevDiceCount(diceCount);
    setAnimatedValues(
      // eslint-disable-next-line react-hooks/purity -- fresh faces when the dice count changes
      Array.from({ length: diceCount }, () => Math.floor(Math.random() * 6) + 1)
    );
  }

  const displayValues = isRolling
    ? animatedValues
    : config.lastRoll?.length === diceCount
      ? config.lastRoll
      : animatedValues;

  const getGridCols = () => {
    if (diceCount === 1) return 'grid-cols-1';
    if (diceCount === 2) return 'grid-cols-2';
    if (diceCount === 3) return 'grid-cols-3';
    if (diceCount === 4) return 'grid-cols-2';
    return 'grid-cols-3';
  };

  const getDiceSize = () => {
    if (diceCount === 1) return 'min(220px, 75cqmin)';
    if (diceCount === 2) return 'min(160px, 50cqmin)';
    if (diceCount === 3) return 'min(130px, 38cqmin)';
    if (diceCount === 4) return 'min(140px, 42cqmin)';
    return 'min(110px, 30cqmin)';
  };

  return (
    <WidgetLayout
      padding="p-0"
      content={
        <div
          className={[
            'grid',
            getGridCols(),
            'justify-items-center',
            'items-center',
            'w-full',
            'h-full',
            'overflow-hidden',
          ]
            .filter(Boolean)
            .join(' ')}
          style={{ gap: '4cqmin', padding: '6cqmin' }}
        >
          {displayValues.map((v, i) => (
            <DiceFace
              key={i}
              value={v}
              isRolling={isRolling}
              diceColor={diceColor}
              dotColor={dotColor}
              size={getDiceSize()}
            />
          ))}
        </div>
      }
      footer={
        <div
          style={{
            paddingLeft: 'min(12px, 3cqmin)',
            paddingRight: 'min(12px, 3cqmin)',
            paddingBottom: 'min(12px, 3cqmin)',
          }}
        >
          <button
            {...tourAttr('dice.roll', widget.id, widget.type)}
            onClick={roll}
            disabled={isRolling}
            className={`
            w-full flex items-center justify-center rounded-2xl uppercase tracking-widest transition-all font-black font-${
              globalStyle.fontFamily
            }
            ${
              isRolling
                ? 'bg-slate-100 text-slate-400'
                : 'bg-purple-600 text-white shadow-lg hover:bg-purple-700 active:scale-90 hover:shadow-purple-500/30'
            }
          `}
            style={{
              fontSize: 'calc(min(20px, 5cqmin) * var(--widget-text-scale, 1))',
              paddingTop: 'min(16px, 4cqmin)',
              paddingBottom: 'min(16px, 4cqmin)',
              paddingLeft: 'min(24px, 6cqmin)',
              paddingRight: 'min(24px, 6cqmin)',
              gap: 'min(12px, 3cqmin)',
            }}
          >
            <RefreshCw
              style={{ width: '1.2em', height: '1.2em' }}
              className={isRolling ? 'animate-spin' : ''}
            />
            {isRolling ? 'Rolling...' : 'Roll Dice'}
          </button>
        </div>
      }
    />
  );
};
