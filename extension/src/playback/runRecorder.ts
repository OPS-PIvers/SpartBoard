import {
  startTourRunLog,
  type TourRun,
  type TourRunLog,
} from '@/components/tours/tourRunLog';
import type { WebTourPortPost } from '@/components/tours/web/extensionProtocol';
import { runFixClues } from '@/components/tours/web/fixClues';
import { scrubLocator } from '@/components/tours/web/recordedSteps';
import type { StepLocators } from './openTour';
import { positionAt, RUN_PREFIX, type SavedPositions } from './savedPosition';

interface SavedRun {
  run: TourRun;
  locators: StepLocators;
  pages: string[];
  landing?: number;
}

export interface ResumedRun {
  run: TourRun;
  landing: number;
}

type OpenRun = Omit<SavedRun, 'run'> & { log: TourRunLog };

export interface RunRecorderDeps {
  load<T>(key: string): Promise<T | undefined>;
  save(entries: Record<string, unknown>): Promise<void>;
  remove(keys: string[]): Promise<void>;
  send(setId: string, run: TourRun): Promise<void>;
  positions: Pick<SavedPositions, 'save' | 'drop'>;
}

const runKey = (setId: string) => `${RUN_PREFIX}${setId}`;

export function createRunRecorder(deps: RunRecorderDeps) {
  const logs = new Map<string, OpenRun>();
  const queues = new Map<string, Promise<unknown>>();
  const serial = (setId: string, fn: () => Promise<void>) => {
    const run = (queues.get(setId) ?? Promise.resolve()).then(fn, fn);
    queues.set(
      setId,
      run.catch(() => undefined)
    );
    return run;
  };

  const open = (
    setId: string,
    locators: StepLocators,
    pages: string[],
    v: number,
    from?: TourRun,
    landing?: number
  ) => {
    const entry: Omit<OpenRun, 'log'> = { locators, pages, landing };
    const log = startTourRunLog(
      setId,
      '',
      { v, furthest: from?.furthest ?? 0, surface: 'web', from },
      async (run) => {
        if (run.done || run.exit !== undefined) {
          await deps.remove([runKey(setId)]);
        } else {
          const saved: SavedRun = {
            run,
            locators,
            pages,
            landing: entry.landing,
          };
          await deps.save({ [runKey(setId)]: saved });
        }
        await deps.send(setId, run);
      }
    );
    const opened: OpenRun = Object.assign(entry, { log });
    logs.set(setId, opened);
    return opened;
  };

  const entryFor = async (setId: string) => {
    const live = logs.get(setId);
    if (live) return live;
    const saved = await deps.load<SavedRun>(runKey(setId));
    return saved
      ? open(
          setId,
          saved.locators,
          saved.pages,
          saved.run.v,
          saved.run,
          saved.landing
        )
      : null;
  };

  const keepPosition = async (
    setId: string,
    { pages, log, landing }: OpenRun,
    index: number
  ) => {
    if (landing !== undefined) return;
    const at = index > 0 ? positionAt(pages, index) : null;
    if (!at) return deps.positions.drop(setId);
    return deps.positions.save(setId, at, log.current());
  };

  return {
    begin: (
      setId: string,
      version: number,
      locators: StepLocators,
      pages: string[],
      resumed?: ResumedRun
    ) =>
      serial(setId, async () => {
        await deps.remove([runKey(setId)]);
        if (!resumed) await deps.positions.drop(setId);
        open(setId, locators, pages, version, resumed?.run, resumed?.landing);
      }),

    forget: (setId: string, position: 'keep' | 'drop') =>
      serial(setId, async () => {
        logs.delete(setId);
        await deps.remove([runKey(setId)]);
        if (position === 'drop') await deps.positions.drop(setId);
      }),

    onPost: (post: WebTourPortPost) =>
      serial(post.setId, async () => {
        if ('runId' in post || post.type.startsWith('web-tour/check')) return;
        if (post.type === 'web-tour/done')
          await deps.positions.drop(post.setId);
        const entry = await entryFor(post.setId);
        if (!entry) return;
        const { log, locators } = entry;
        switch (post.type) {
          case 'web-tour/step':
            log.update({ furthest: post.stepIndex });
            log.match(post.stepId, post.match);
            if (post.match !== 'none' || post.stepIndex !== entry.landing)
              entry.landing = undefined;
            await keepPosition(post.setId, entry, post.stepIndex);
            break;
          case 'web-tour/suggest': {
            const own = locators[post.stepId];
            if (own)
              log.suggest(
                post.stepId,
                runFixClues(scrubLocator(post.locator), own)
              );
            await keepPosition(post.setId, entry, post.stepIndex);
            break;
          }
          case 'web-tour/done':
            log.end({ done: true });
            logs.delete(post.setId);
            break;
          case 'web-tour/exit':
          case 'web-tour/closed':
            log.end({ done: false, exit: post.stepIndex });
            logs.delete(post.setId);
            await keepPosition(post.setId, entry, post.stepIndex);
            break;
        }
      }),
  };
}
