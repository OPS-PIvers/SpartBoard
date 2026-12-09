import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type {
  GuidedLearningSet,
  WebTourCheckResult,
  WebTourLocator,
} from '@/types';
import { startWebTour, watchWebTourCheck } from './extensionClient';
import {
  AUTO_CHECK_PROTOCOL,
  CROSS_SITE_PROTOCOL,
  PLAY_TO_PROTOCOL,
  RESUME_PROTOCOL,
  CONDITIONS_PROTOCOL,
  OPEN_URL_PROTOCOL,
  PICK_ANY_PROTOCOL,
} from './extensionProtocol';
import { handoffPress } from './handoff';
import { needsCrossSite, webTourSequenceOf } from './tourSequence';
import { buildHandoff, hubStepsOf, startUrlOf } from './webTourHub';
import { targetsSignature } from './webStepReview';

/** Reconnects in a row that may fail before the editor gives up on a check run. */
export const CHECK_RECONNECTS = 5;
export const CHECK_RECONNECT_MS = 2000;
// Only ever read from port callbacks, never during render.
const clock = () => Date.now();

export interface WebTourCheckHandlers {
  /** A run began playing these targets. */
  onStart: (sig: string) => void;
  onResult: (sig: string, stepId: string, result: WebTourCheckResult) => void;
  /** A better candidate's clues for a step this run missed or found weakly (C14). */
  onSuggest?: (sig: string, stepId: string, locator: WebTourLocator) => void;
  onStatus: (message: string) => void;
  /** What to say when a run finishes, e.g. how many steps it found; "Check finished." when absent. */
  summary?: () => string;
}

/** Plays a draft in check mode (C12) and hands back only this run's results, reconnecting while the extension's worker restarts. */
export function useWebTourCheck(handlers: WebTourCheckHandlers) {
  const [checking, setChecking] = useState(false);
  const latest = useRef(handlers);
  const stop = useRef<(() => void) | null>(null);
  const timer = useRef<number | null>(null);
  // The run whose results count; any other run's messages are dropped.
  const runRef = useRef<string | null>(null);

  useLayoutEffect(() => {
    latest.current = handlers;
  });

  const halt = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    stop.current?.();
    stop.current = null;
    runRef.current = null;
  };

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = null;
      stop.current?.();
      stop.current = null;
      runRef.current = null;
    },
    []
  );

  const end = (message: string) => {
    halt();
    setChecking(false);
    latest.current.onStatus(message);
  };

  const watch = (setId: string, sig: string, runId: string, left: number) => {
    const openedAt = clock();
    let budget = left;
    stop.current = watchWebTourCheck(
      setId,
      (event) => {
        if (event.runId !== runId || runRef.current !== runId) return;
        // A port that delivers counts as a working reconnect.
        budget = CHECK_RECONNECTS;
        if (event.type === 'web-tour/check-step') {
          latest.current.onResult(sig, event.stepId, event.result);
          return;
        }
        if (event.type === 'web-tour/suggest') {
          latest.current.onSuggest?.(sig, event.stepId, event.locator);
          return;
        }
        end(
          event.done
            ? (latest.current.summary?.() ?? 'Check finished.')
            : 'Check stopped.'
        );
      },
      () => {
        stop.current = null;
        if (runRef.current !== runId) return;
        if (clock() - openedAt >= CHECK_RECONNECT_MS) budget = CHECK_RECONNECTS;
        if (budget <= 0) {
          end('Lost touch with the extension. Check the tour again.');
          return;
        }
        timer.current = window.setTimeout(() => {
          timer.current = null;
          if (runRef.current === runId) watch(setId, sig, runId, budget - 1);
        }, CHECK_RECONNECT_MS);
      }
    );
  };

  /** The tour as a check takes it, with the steps it does itself when this extension can. */
  const tourFor = (
    set: GuidedLearningSet,
    hub: ReturnType<typeof hubStepsOf>,
    protocol: number
  ) => {
    const handoff = buildHandoff(
      set.id,
      set.updatedAt,
      set.title,
      hub,
      new Map(),
      true,
      protocol >= CONDITIONS_PROTOCOL,
      protocol >= OPEN_URL_PROTOCOL,
      protocol >= PICK_ANY_PROTOCOL
    );
    // A newer extension does the steps it safely can itself and stops for the author on the rest.
    return protocol >= AUTO_CHECK_PROTOCOL
      ? { ...handoff, press: handoffPress(hub) }
      : handoff;
  };

  /**
   * Plays the tour on the site up to `stepId` (or to its end with 'end') and leaves the tab there for a fix or a recording.
   * Nothing is recorded as a check. False when this extension or tour can't, so the caller opens the page itself.
   */
  const playTo = async (
    set: GuidedLearningSet,
    protocol: number,
    stepId: string,
    /** The step the site tab is already at: the run resumes there when the extension finds the tab on its page. */
    resumeAt?: string
  ): Promise<boolean> => {
    if (protocol < PLAY_TO_PROTOCOL) return false;
    const hub = hubStepsOf(set.steps);
    const url = startUrlOf(hub, set.webStartUrl);
    const at =
      stepId === 'end' ? hub.length : hub.findIndex((s) => s.id === stepId);
    if (!url || at <= 0) return false;
    halt();
    setChecking(false);
    const from = resumeAt ? hub.findIndex((s) => s.id === resumeAt) : -1;
    const resume = protocol >= RESUME_PROTOCOL && from > 0 && from <= at;
    const result = await startWebTour(
      {
        ...tourFor(set, hub, protocol),
        stopAt: at,
        ...(resume ? { resume: true as const } : {}),
      },
      url,
      resume ? from : 0,
      crypto.randomUUID()
    );
    return result.ok;
  };

  /** `protocol`: the extension's, which decides whether it gets step conditions and set pages. `fromStepId`: the steps before it are hurried through. */
  const start = async (
    set: GuidedLearningSet,
    protocol = 0,
    fromStepId?: string
  ) => {
    const hub = hubStepsOf(set.steps);
    const url = startUrlOf(hub, set.webStartUrl);
    if (hub.length === 0 || !url) {
      latest.current.onStatus(
        "The first step's page can't be opened, so the tour can't be checked."
      );
      return;
    }
    if (
      protocol < CROSS_SITE_PROTOCOL &&
      needsCrossSite(webTourSequenceOf(set))
    ) {
      latest.current.onStatus(
        'This tour needs a newer version of the SpartBoard extension.'
      );
      return;
    }
    halt();
    const sig = targetsSignature(set);
    const runId = crypto.randomUUID();
    runRef.current = runId;
    latest.current.onStart(sig);
    // Watching first, so the first step's result is never missed.
    watch(set.id, sig, runId, CHECK_RECONNECTS);
    setChecking(true);
    latest.current.onStatus('');
    // A Message step isn't in the hub, so a check from it starts at the next step on the site.
    const at = fromStepId
      ? set.steps.findIndex((s) => s.id === fromStepId)
      : -1;
    const next = at >= 0 ? set.steps.slice(at).find((s) => !!s.web) : undefined;
    const from = next ? hub.findIndex((s) => s.id === next.id) : -1;
    const tour = {
      ...tourFor(set, hub, protocol),
      ...(protocol >= PLAY_TO_PROTOCOL && from > 0 ? { fastTo: from } : {}),
    };
    const result = await startWebTour(tour, url, 0, runId);
    if (!result.ok && runRef.current === runId)
      end("The check couldn't start.");
  };

  return { checking, start, playTo };
}
