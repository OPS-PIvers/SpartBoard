import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Coins, Dices, Hash, RotateCw } from 'lucide-react';
import { useDashboardActions } from '@/context/dashboardCanvasStore';
import type { CoinSide, DiceConfig, WidgetData } from '@/types';
import { WidgetLayout } from '@/components/widgets/WidgetLayout';
import { Button } from '@/components/common/Button';
import { CountStepper } from '@/components/common/CountStepper';
import { tourAttr } from '@/config/tourAnchors';
import { prefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import { getDiceAudioCtx, playRollSound } from '../utils/audio';
import { DieFace } from './DieFace';
import { CoinFace } from './CoinFace';
import { SpinnerWheel } from './SpinnerWheel';
import {
  COIN_FLIP_MS,
  SECTION_COLORS,
  SIDE_STYLE,
  SPIN_MS,
} from './chanceStyles';
import { TallyPanel } from './TallyPanel';
import {
  addToTally,
  countField,
  fitGrid,
  randInt,
  readSetup,
  restingRotation,
  spinRotation,
  tallyHits,
  tallyKey,
  tallyOutcomes,
  type ChanceSetup,
} from './chanceMath';

const CYCLE_STEPS = 12;
const CYCLE_MS = 70;

const fallbackValues = (n: number, lo: number, hi: number): number[] =>
  Array.from({ length: n }, (_, i) => lo + (i % (hi - lo + 1)));

const randomValues = (n: number, lo: number, hi: number): number[] =>
  Array.from({ length: n }, () => randInt(lo, hi));

const randomSides = (n: number): CoinSide[] =>
  Array.from({ length: n }, () => (Math.random() < 0.5 ? 'heads' : 'tails'));

/** Values a stepper change keeps: existing results stay, new items get fresh ones. */
const resize = <T,>(prev: T[] | undefined, n: number, make: () => T): T[] =>
  Array.from({ length: n }, (_, i) => prev?.[i] ?? make());

interface FlipState {
  id: number;
  from: CoinSide[];
  spins: number[];
}

/** Dice, coin flip, spinner and random number, with an optional tally. */
export const ChanceWidget: React.FC<{ widget: WidgetData }> = ({ widget }) => {
  const { t } = useTranslation();
  const { updateWidget } = useDashboardActions();
  const config = widget.config as DiceConfig;
  const setup = readSetup(config);
  const { mode, count } = setup;
  const dieColor = config.diceColor ?? '#ffffff';
  const pipColor = config.dotColor ?? '#1e293b';

  const [busy, setBusy] = useState(false);
  const [cycling, setCycling] = useState<number[] | null>(null);
  const [pendingFlip, setPendingFlip] = useState<CoinSide[] | null>(null);
  const [flip, setFlip] = useState<FlipState>({ id: 0, from: [], spins: [] });
  const landedOn = Math.min(Math.max(1, config.lastSpin ?? 1), setup.sections);
  const [wheel, setWheel] = useState(() => ({
    sections: setup.sections,
    seenSpin: config.lastSpin,
    rotation: restingRotation(landedOn, setup.sections),
    spinning: false,
  }));
  // Follows saved spins (its own, undo, another device) and section changes.
  if (
    !wheel.spinning &&
    (wheel.sections !== setup.sections || wheel.seenSpin !== config.lastSpin)
  ) {
    setWheel({
      sections: setup.sections,
      seenSpin: config.lastSpin,
      rotation: restingRotation(landedOn, setup.sections),
      spinning: false,
    });
  }

  const areaRef = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const measure = () => setArea({ w: el.clientWidth, h: el.clientHeight });
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const configRef = useRef(config);
  const widgetIdRef = useRef(widget.id);
  useLayoutEffect(() => {
    configRef.current = config;
    widgetIdRef.current = widget.id;
  });

  const mountedRef = useRef(true);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    mountedRef.current = true;
    const pending = timers.current;
    return () => {
      mountedRef.current = false;
      pending.forEach(clearTimeout);
      pending.clear();
    };
  }, []);
  const wait = (ms: number) =>
    new Promise<void>((resolve) => {
      const id = setTimeout(() => {
        timers.current.delete(id);
        resolve();
      }, ms);
      timers.current.add(id);
    });

  const commit = (
    patch: Partial<DiceConfig>,
    s: ChanceSetup,
    hits: string[]
  ) => {
    const latest = configRef.current;
    const key = tallyKey(s);
    // The setup changed mid-roll (settings or another device): drop this result.
    if (
      tallyKey(readSetup(latest)) !== key ||
      readSetup(latest).mode !== s.mode
    )
      return;
    updateWidget(widgetIdRef.current, {
      config: {
        ...latest,
        ...patch,
        ...(key ? { tally: addToTally(latest.tally, key, hits) } : {}),
      },
    });
  };

  const cycle = async (n: number, lo: number, hi: number, reduced: boolean) => {
    if (reduced) return;
    for (let i = 0; i < CYCLE_STEPS; i++) {
      setCycling(randomValues(n, lo, hi));
      playRollSound();
      await wait(CYCLE_MS);
      if (!mountedRef.current) return;
    }
  };

  const run = async () => {
    if (busy) return;
    setBusy(true);
    const ctx = getDiceAudioCtx();
    if (ctx && ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // play silently
      }
    }
    const reduced = prefersReducedMotion();
    const s = readSetup(configRef.current);
    if (s.mode === 'dice' || s.mode === 'number') {
      const lo = s.mode === 'dice' ? 1 : s.min;
      const hi = s.mode === 'dice' ? s.sides : s.max;
      await cycle(s.count, lo, hi, reduced);
      if (!mountedRef.current) return;
      const values = randomValues(s.count, lo, hi);
      commit(
        s.mode === 'dice' ? { lastRoll: values } : { lastNumbers: values },
        s,
        tallyHits(s.mode, values)
      );
      setCycling(null);
    } else if (s.mode === 'coin') {
      const prev = resize<CoinSide>(
        configRef.current.lastFlip,
        s.count,
        () => 'heads'
      );
      const sides = randomSides(s.count);
      setPendingFlip(sides);
      setFlip((f) => ({
        id: f.id + 1,
        from: prev,
        spins: sides.map(() => randInt(4, 6)),
      }));
      playRollSound();
      if (!reduced) await wait(COIN_FLIP_MS);
      if (!mountedRef.current) return;
      playRollSound();
      commit({ lastFlip: sides }, s, tallyHits('coin', sides));
      setPendingFlip(null);
    } else {
      const n = randInt(1, s.sections);
      const next = spinRotation(
        wheel.rotation,
        n,
        s.sections,
        reduced ? 0 : randInt(4, 6),
        0
      );
      setWheel((w) => ({ ...w, rotation: next, spinning: !reduced }));
      if (!reduced) await wait(SPIN_MS);
      if (!mountedRef.current) return;
      playRollSound();
      setWheel((w) => ({ ...w, spinning: false }));
      commit({ lastSpin: n }, s, tallyHits('spinner', n));
    }
    setBusy(false);
  };

  const stepperField = countField(mode);
  const changeCount = (next: number) => {
    const c = configRef.current;
    const patch: Partial<DiceConfig> = { [stepperField.key]: next };
    if (mode === 'dice')
      patch.lastRoll = resize(c.lastRoll, next, () => randInt(1, setup.sides));
    if (mode === 'number')
      patch.lastNumbers = resize(c.lastNumbers, next, () =>
        randInt(setup.min, setup.max)
      );
    if (mode === 'coin')
      patch.lastFlip = resize(c.lastFlip, next, () => randomSides(1)[0]);
    if (mode === 'spinner') patch.lastSpin = 1;
    updateWidget(widget.id, { config: { ...c, ...patch } });
  };

  const clearTally = () =>
    updateWidget(widget.id, {
      config: { ...configRef.current, tally: undefined },
    });

  // What to show right now.
  const diceValues =
    cycling && mode === 'dice'
      ? cycling
      : config.lastRoll?.length === count &&
          config.lastRoll.every((v) => v >= 1 && v <= setup.sides)
        ? config.lastRoll
        : fallbackValues(count, 1, setup.sides);
  const numberValues =
    cycling && mode === 'number'
      ? cycling
      : config.lastNumbers?.length === count &&
          config.lastNumbers.every((v) => v >= setup.min && v <= setup.max)
        ? config.lastNumbers
        : fallbackValues(count, setup.min, setup.max);
  const coinSides =
    pendingFlip ?? resize<CoinSide>(config.lastFlip, count, () => 'heads');

  const gap = Math.max(6, Math.min(area.w, area.h) * 0.05);
  const items = mode === 'spinner' ? 1 : count;
  const grid = fitGrid(items, area.w, area.h, gap);
  const itemSize = mode === 'spinner' ? Math.min(area.w, area.h) : grid.size;

  const headsLabel = t('widgets.dice.heads', { defaultValue: 'Heads' });
  const tailsLabel = t('widgets.dice.tails', { defaultValue: 'Tails' });

  let summary: string | null = null;
  if (mode === 'dice' && count > 1) {
    summary = t('widgets.dice.total', {
      total: diceValues.reduce((a, b) => a + b, 0),
      defaultValue: 'Total {{total}}',
    });
  } else if (mode === 'coin') {
    const heads = coinSides.filter((x) => x === 'heads').length;
    summary =
      count === 1
        ? coinSides[0] === 'heads'
          ? headsLabel
          : tailsLabel
        : `${headsLabel} ${heads} · ${tailsLabel} ${count - heads}`;
  }

  const key = tallyKey(setup);
  const showTally = config.showTally === true && key !== null;
  const tallyCounts = config.tally?.key === key ? config.tally.counts : {};
  const tallyTotal = Object.values(tallyCounts).reduce((a, b) => a + b, 0);

  const ACTION = {
    dice: {
      icon: Dices,
      label: t('widgets.dice.roll', { defaultValue: 'Roll' }),
    },
    coin: {
      icon: Coins,
      label: t('widgets.dice.flip', { defaultValue: 'Flip' }),
    },
    spinner: {
      icon: RotateCw,
      label: t('widgets.dice.spin', { defaultValue: 'Spin' }),
    },
    number: {
      icon: Hash,
      label: t('widgets.dice.pick', { defaultValue: 'Pick' }),
    },
  }[mode];
  const ActionIcon = ACTION.icon;

  const STEPPER = {
    dice: [
      'countDice',
      'Dice',
      'removeDie',
      'Remove a die',
      'addDie',
      'Add a die',
    ],
    coin: [
      'countCoins',
      'Coins',
      'removeCoin',
      'Remove a coin',
      'addCoin',
      'Add a coin',
    ],
    spinner: [
      'countSections',
      'Sections',
      'removeSection',
      'Remove a section',
      'addSection',
      'Add a section',
    ],
    number: [
      'countNumbers',
      'Numbers',
      'removeNumber',
      'Remove a number',
      'addNumber',
      'Add a number',
    ],
  }[mode];
  const stepperLabel = t(`widgets.dice.${STEPPER[0]}`, {
    defaultValue: STEPPER[1],
  });

  const tallyTitle = t(
    `widgets.dice.tally_${mode === 'coin' ? 'flips' : mode === 'spinner' ? 'spins' : 'rolls'}`,
    {
      count: tallyTotal,
      defaultValue:
        mode === 'coin'
          ? '{{count}} flips'
          : mode === 'spinner'
            ? '{{count}} spins'
            : '{{count}} rolls',
    }
  );

  return (
    <WidgetLayout
      padding="p-0"
      contentClassName="flex-1 min-h-0 flex flex-col"
      content={
        <div
          className="flex-1 min-h-0 flex flex-col w-full"
          style={{
            padding: 'clamp(6px, 4cqmin, 20px) clamp(6px, 4cqmin, 20px) 0',
            gap: 'clamp(4px, 2cqmin, 12px)',
          }}
        >
          <div ref={areaRef} className="relative flex-1 min-h-0 w-full">
            {area.w > 0 && (
              <div
                className="absolute inset-0 flex items-center justify-center"
                data-testid="dice-area"
              >
                {mode === 'spinner' ? (
                  <SpinnerWheel
                    sections={setup.sections}
                    rotation={wheel.rotation}
                    spinning={wheel.spinning}
                    size={itemSize * 0.94}
                    label={
                      busy
                        ? t('widgets.dice.spinning', {
                            defaultValue: 'Spinning',
                          })
                        : t('widgets.dice.section', {
                            n: config.lastSpin ?? 1,
                            defaultValue: 'Section {{n}}',
                          })
                    }
                  />
                ) : (
                  <div
                    className="flex flex-wrap items-center justify-center"
                    style={{
                      width: grid.cols * itemSize + (grid.cols - 1) * gap,
                      gap,
                    }}
                  >
                    {mode === 'dice' &&
                      diceValues.map((v, i) => (
                        <DieFace
                          key={i}
                          value={v}
                          sides={setup.sides}
                          size={itemSize}
                          rolling={cycling !== null}
                          dieColor={dieColor}
                          pipColor={pipColor}
                        />
                      ))}
                    {mode === 'coin' &&
                      coinSides.map((side, i) => (
                        <div
                          key={i}
                          className="flex items-center justify-center"
                          style={{ width: itemSize, height: itemSize }}
                        >
                          <CoinFace
                            side={side}
                            from={flip.from[i] ?? side}
                            flipId={flip.id}
                            spins={flip.spins[i] ?? 5}
                            size={itemSize * 0.8}
                            headsMark={t('widgets.dice.headsMark', {
                              defaultValue: 'H',
                            })}
                            tailsMark={t('widgets.dice.tailsMark', {
                              defaultValue: 'T',
                            })}
                            label={side === 'heads' ? headsLabel : tailsLabel}
                          />
                        </div>
                      ))}
                    {mode === 'number' &&
                      numberValues.map((v, i) => (
                        <div
                          key={i}
                          data-testid="number-tile"
                          className="flex items-center justify-center bg-white text-slate-800 font-bold tabular-nums leading-none"
                          style={{
                            width: itemSize,
                            height: itemSize,
                            borderRadius: itemSize * 0.16,
                            fontSize:
                              (itemSize * 0.62) /
                              Math.max(1.4, String(v).length * 0.62),
                            boxShadow:
                              'inset 0 0 0 1px rgba(15,23,42,0.10), 0 1px 2px rgba(15,23,42,0.16), 0 6px 14px -6px rgba(15,23,42,0.30)',
                          }}
                        >
                          {v}
                        </div>
                      ))}
                  </div>
                )}
              </div>
            )}
          </div>
          {summary && (
            <div
              data-testid="dice-summary"
              className="shrink-0 text-center font-semibold text-slate-700 truncate"
              style={{
                // Keeps its space while rolling so the dice don't resize.
                visibility: busy ? 'hidden' : 'visible',
                fontSize:
                  'calc(clamp(12px, 5cqmin, 28px) * var(--widget-text-scale, 1))',
                lineHeight: 1.1,
              }}
              aria-live="polite"
            >
              {summary}
            </div>
          )}
          {showTally && (
            <TallyPanel
              widget={widget}
              outcomes={tallyOutcomes(setup)}
              counts={tallyCounts}
              labelFor={(o) =>
                o === 'heads' ? headsLabel : o === 'tails' ? tailsLabel : o
              }
              colorFor={(o) =>
                mode === 'coin'
                  ? SIDE_STYLE[o as CoinSide]?.rim
                  : mode === 'spinner'
                    ? SECTION_COLORS[
                        (Number(o) - 1) % SECTION_COLORS.length
                      ]?.[0]
                    : undefined
              }
              title={tallyTitle}
              clearLabel={t('widgets.dice.clearTally', {
                defaultValue: 'Clear tally',
              })}
              onClear={clearTally}
            />
          )}
        </div>
      }
      footer={
        <div
          className="flex items-center justify-center"
          style={{
            gap: 'clamp(6px, 2cqmin, 12px)',
            paddingTop: 'clamp(4px, 2.5cqmin, 14px)',
            paddingBottom: 'clamp(4px, 2.5cqmin, 14px)',
            paddingLeft: 'clamp(6px, 3cqmin, 16px)',
            // Keeps the Roll button clear of the resize grip in the corner.
            paddingRight: 26,
          }}
        >
          <CountStepper
            value={count}
            onChange={changeCount}
            min={stepperField.min}
            max={stepperField.max}
            disabled={busy}
            label={area.w >= 260 ? stepperLabel : undefined}
            compact
            title={stepperLabel}
            decreaseLabel={t(`widgets.dice.${STEPPER[2]}`, {
              defaultValue: STEPPER[3],
            })}
            increaseLabel={t(`widgets.dice.${STEPPER[4]}`, {
              defaultValue: STEPPER[5],
            })}
            decreaseProps={tourAttr('dice.count-down', widget.id, widget.type)}
            increaseProps={tourAttr('dice.count-up', widget.id, widget.type)}
          />
          <Button
            {...tourAttr('dice.roll', widget.id, widget.type)}
            variant="primary"
            shape="xl"
            textCase="sentence"
            onClick={() => void run()}
            disabled={busy}
            aria-label={ACTION.label}
            className="flex-1"
            style={{
              minWidth: 32,
              height: 'clamp(28px, 11cqmin, 64px)',
              maxWidth: 'clamp(160px, 60cqw, 420px)',
              paddingLeft: 'clamp(8px, 3cqmin, 24px)',
              paddingRight: 'clamp(8px, 3cqmin, 24px)',
              fontSize:
                'calc(clamp(12px, 4.5cqmin, 24px) * var(--widget-text-scale, 1))',
              gap: 'clamp(4px, 1.5cqmin, 10px)',
            }}
            icon={
              <ActionIcon
                aria-hidden="true"
                style={{ width: '1.15em', height: '1.15em', flexShrink: 0 }}
              />
            }
          >
            <span className="truncate @max-[200px]:sr-only">
              {ACTION.label}
            </span>
          </Button>
        </div>
      }
    />
  );
};
