import React, { useReducer, useEffect, useRef } from 'react';
import { onSnapshot, doc } from 'firebase/firestore';
import { db, isConfigured } from '@/config/firebase';
import { getAudioCtx } from '@/utils/timeToolAudio';
import {
  WidgetData,
  CustomWidgetConfig,
  CustomGridDefinition,
  CustomWidgetDoc,
} from '@/types';
import { useDashboardActions } from '@/context/dashboardCanvasStore';
import { WidgetBlockState, WidgetAction } from './types';
import {
  blockReducer,
  buildInitialState,
  conditionPasses,
  buildConnectionLookup,
} from './blockReducer';
import { BlockRenderer } from './BlockRenderer';
import { useSubShareCustomWidget } from './useSubShareCustomWidget';
import {
  WidgetStateContext,
  WidgetStateContextValue,
} from './WidgetStateContext';

function playBeep(frequency = 440, duration = 0.3): void {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(0.3, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + duration);
  } catch {
    // AudioContext not available — ignore
  }
}

const FIXED_SIZE_BLOCKS = new Set(['image', 'hotspot', 'reveal', 'flip-card']);

export const CustomWidgetWidget: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => {
  const config = widget.config as CustomWidgetConfig;
  const { customWidgetId } = config;
  const { addToast } = useDashboardActions();
  const shared = useSubShareCustomWidget(customWidgetId);

  const [ownDoc, setOwnDoc] = React.useState<CustomWidgetDoc | null>(null);
  const [ownLoading, setOwnLoading] = React.useState(true);
  const widgetDoc = shared.active ? shared.doc : ownDoc;
  const docLoading = shared.active ? shared.loading : ownLoading;

  const activeGrid: CustomGridDefinition | undefined =
    widgetDoc?.gridDefinition;

  const activeCode: string | undefined = widgetDoc?.codeContent;

  const activeMode: 'block' | 'code' = widgetDoc?.mode ?? 'block';

  const adminSettings = config.adminSettings;

  const activeConnections = activeGrid?.connections;
  const connLookup = React.useMemo(
    () =>
      activeConnections ? buildConnectionLookup(activeConnections) : undefined,
    [activeConnections]
  );

  const [state, dispatch] = useReducer(
    (s: WidgetBlockState, a: WidgetAction) =>
      blockReducer(s, a, activeGrid, connLookup),
    {},
    () => buildInitialState(activeGrid)
  );

  useEffect(() => {
    if (shared.active) return;
    if (!isConfigured || !customWidgetId) {
      const timer = setTimeout(() => setOwnLoading(false), 0);
      return () => clearTimeout(timer);
    }
    const ref = doc(db, 'custom_widgets', customWidgetId);
    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (snap.exists()) {
          setOwnDoc({ ...snap.data(), id: snap.id } as CustomWidgetDoc);
        } else {
          setOwnDoc(null);
        }
        setOwnLoading(false);
      },
      () => {
        setOwnDoc(null);
        setOwnLoading(false);
      }
    );
    return unsub;
  }, [customWidgetId, shared.active]);

  const prevUpdatedAtRef = useRef<number | null>(null);
  const prevGridSignatureRef = useRef<string | null>(null);
  useEffect(() => {
    if (!activeGrid) return;
    const docUpdatedAt = widgetDoc?.updatedAt ?? null;
    if (docUpdatedAt !== null && docUpdatedAt === prevUpdatedAtRef.current)
      return;
    prevUpdatedAtRef.current = docUpdatedAt;
    const signature = JSON.stringify(activeGrid);
    if (signature !== prevGridSignatureRef.current) {
      prevGridSignatureRef.current = signature;
      dispatch({ type: 'INIT', state: buildInitialState(activeGrid) });
    }
  }, [activeGrid, widgetDoc?.updatedAt]);

  const hasRunningTimers = Object.values(state).some(
    (bs) => bs.timerRunning && bs.timerRemaining > 0
  );

  const runningTimerIdsRef = useRef<string[]>([]);
  useEffect(() => {
    runningTimerIdsRef.current = Object.entries(state)
      .filter(([, bs]) => bs.timerRunning && bs.timerRemaining > 0)
      .map(([id]) => id);
  });

  useEffect(() => {
    if (!hasRunningTimers) return;
    const interval = setInterval(() => {
      for (const blockId of runningTimerIdsRef.current) {
        dispatch({ type: 'TIMER_TICK', blockId });
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [hasRunningTimers, dispatch]);

  const lastEventRef = useRef<WidgetAction[]>([]);
  const prevStateRef = useRef<WidgetBlockState>({});

  const dispatchWithSideEffects = React.useCallback(
    (action: WidgetAction) => {
      if (action.type === 'BLOCK_EVENT') {
        lastEventRef.current.push(action);
      }
      dispatch(action);
    },
    [dispatch]
  );

  useEffect(() => {
    if (!activeGrid) {
      prevStateRef.current = state;
      return;
    }

    const prev = prevStateRef.current;
    for (const [blockId, bs] of Object.entries(state)) {
      const prevBs = prev[blockId];
      const seen = new Set(prevBs?.reached);
      for (const entry of bs.reached ?? []) {
        if (seen.has(entry)) continue;
        const { value } = entry;
        const events = [
          `on-value-reach-${value}`,
          `on-counter-reach-${value}`,
          `on-score-reach-${value}`,
        ];
        for (const conn of activeGrid.connections) {
          if (conn.sourceBlockId !== blockId || !events.includes(conn.event))
            continue;
          if (!conditionPasses(conn.condition, state)) continue;
          if (conn.action === 'play-sound') playBeep();
          if (conn.action === 'show-toast' && conn.actionPayload)
            addToast(conn.actionPayload, 'info');
        }
      }
      if (
        prevBs &&
        prevBs.timerRemaining > 0 &&
        bs.timerRemaining === 0 &&
        !bs.timerRunning
      ) {
        for (const conn of activeGrid.connections) {
          if (conn.sourceBlockId === blockId && conn.event === 'on-timer-end') {
            if (!conditionPasses(conn.condition, state)) continue;
            if (conn.action === 'play-sound') playBeep();
            if (conn.action === 'show-toast' && conn.actionPayload)
              addToast(conn.actionPayload, 'info');
          }
        }
      }
    }
    prevStateRef.current = state;

    const queuedEvents = lastEventRef.current;
    lastEventRef.current = [];
    for (const ev of queuedEvents) {
      if (ev.type !== 'BLOCK_EVENT') continue;
      for (const conn of activeGrid.connections) {
        if (conn.sourceBlockId === ev.sourceId && conn.event === ev.event) {
          if (!conditionPasses(conn.condition, state)) continue;
          if (conn.action === 'play-sound') playBeep();
          if (conn.action === 'show-toast' && conn.actionPayload)
            addToast(conn.actionPayload, 'info');
        }
      }
    }
  }, [state, activeGrid, addToast]);

  const contextValue: WidgetStateContextValue = React.useMemo(
    () => ({
      state,
      dispatch: dispatchWithSideEffects,
      gridDefinition: activeGrid,
      adminSettings,
    }),
    [state, dispatchWithSideEffects, activeGrid, adminSettings]
  );

  if (docLoading) {
    return (
      <div
        className="w-full h-full flex items-center justify-center text-slate-300"
        style={{
          fontSize: 'calc(min(14px, 5cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        Loading…
      </div>
    );
  }

  if (activeMode === 'code') {
    return (
      <div className="w-full h-full">
        <iframe
          srcDoc={activeCode ?? ''}
          sandbox="allow-scripts allow-forms allow-modals"
          className="w-full h-full border-0"
          title={widgetDoc?.title ?? 'Custom Widget'}
        />
      </div>
    );
  }

  if (!activeGrid) {
    return (
      <div
        className="w-full h-full flex items-center justify-center text-slate-300"
        style={{
          fontSize: 'calc(min(14px, 5cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        No content configured.
      </div>
    );
  }

  return (
    <WidgetStateContext.Provider value={contextValue}>
      <div
        className="w-full h-full wrap-anywhere"
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${activeGrid.columns}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${activeGrid.rows}, 1fr)`,
        }}
      >
        {activeGrid.cells.map((cell) => {
          if (!cell.block) {
            return (
              <div
                key={cell.id}
                style={{
                  gridColumn: `${cell.colStart} / span ${cell.colSpan}`,
                  gridRow: `${cell.rowStart} / span ${cell.rowSpan}`,
                }}
              />
            );
          }
          const fixedSize = FIXED_SIZE_BLOCKS.has(cell.block.type);
          return (
            <div
              key={cell.id}
              className={
                fixedSize
                  ? undefined
                  : '*:h-auto! *:min-h-full *:overflow-visible!'
              }
              style={{
                gridColumn: `${cell.colStart} / span ${cell.colSpan}`,
                gridRow: `${cell.rowStart} / span ${cell.rowSpan}`,
                backgroundColor: cell.block.style.backgroundColor ?? undefined,
                borderRadius: cell.block.style.borderRadius ?? undefined,
                padding: cell.block.style.padding ?? undefined,
                overflow: fixedSize ? 'hidden' : 'auto',
              }}
            >
              <BlockRenderer block={cell.block} />
            </div>
          );
        })}
      </div>
    </WidgetStateContext.Provider>
  );
};
