import {
  parseMarkupShapes,
  parsePictureTarget,
  parseWebTourCondition,
  isStartMessageStep,
  parseWebTourStartTour,
  type WebTourPictureBytes,
  type WebTourStartStep,
} from '@/components/tours/web/extensionProtocol';
import {
  buildStartTour,
  openablePage,
  startUrlOf,
  type HandoffTargetStep,
} from '@/components/tours/web/handoff';
import type { WebTourLocator } from '@/types';
import { toPlayback, type ParsedStart } from './startMessage';
import { targetedFrom } from './progress';
import { isOnPage, positionAt, stepPages } from './savedPosition';

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

const MAX_STEPS = 200;
const MAX_TEXT = 4000;

interface MessageStep {
  id: string;
  label?: string;
  text?: string;
  message: true;
}

const isTargeted = (s: unknown): s is HandoffTargetStep =>
  isObj(s) &&
  typeof s.id === 'string' &&
  isObj(s.web) &&
  typeof s.web.urlPattern === 'string' &&
  typeof s.web.action === 'string' &&
  isObj(s.web.locator);

const isMessageOf = (s: unknown): s is MessageStep =>
  isObj(s) &&
  typeof s.id === 'string' &&
  s.message === true &&
  s.web === undefined &&
  (s.label === undefined || typeof s.label === 'string') &&
  (s.text === undefined || typeof s.text === 'string');

const PICTURE_MIMES = ['image/png', 'image/jpeg', 'image/webp'] as const;

function pictureOf(v: unknown): WebTourPictureBytes | null {
  if (!isObj(v)) return null;
  const mime = PICTURE_MIMES.find((m) => m === v.mime);
  const { data, w, h } = v;
  if (!mime || typeof data !== 'string') return null;
  if (typeof w !== 'number' || typeof h !== 'number') return null;
  return { mime, data, w, h };
}

function withConditions(
  step: HandoffTargetStep,
  raw: unknown
): HandoffTargetStep {
  if (!isObj(raw)) return step;
  const showWhen = parseWebTourCondition(raw.showWhen);
  const doneWhen = parseWebTourCondition(raw.doneWhen);
  if (!showWhen && !doneWhen) return step;
  return {
    ...step,
    web: {
      ...step.web,
      ...(showWhen ? { showWhen } : {}),
      ...(doneWhen ? { doneWhen } : {}),
    },
  };
}

function withMarkup(step: HandoffTargetStep, raw: unknown): HandoffTargetStep {
  if (!isObj(raw)) return step;
  const markup =
    raw.markup === undefined ? null : parseMarkupShapes(raw.markup);
  const target = parsePictureTarget(raw.target);
  if (!markup?.length && !target) return step;
  return {
    ...step,
    web: {
      ...step.web,
      picture: {
        ...(markup?.length ? { markup } : {}),
        ...(target ? { target } : {}),
      },
    },
  };
}

function withOpenUrl(step: HandoffTargetStep, raw: unknown): HandoffTargetStep {
  const openUrl = typeof raw === 'string' ? openablePage(raw) : null;
  return openUrl ? { ...step, web: { ...step.web, openUrl } } : step;
}

function withPickAny(step: HandoffTargetStep, on: boolean): HandoffTargetStep {
  return on ? { ...step, web: { ...step.web, pickAny: true } } : step;
}

export type StepLocators = Record<string, WebTourLocator>;

export function openedTour(
  setId: string,
  raw: unknown
): { start: ParsedStart; locators: StepLocators } | null {
  if (!isObj(raw) || !Array.isArray(raw.steps)) return null;
  const conditions = isObj(raw.conditions) ? raw.conditions : {};
  const openUrls = isObj(raw.openUrls) ? raw.openUrls : {};
  const pickAny = new Set(
    Array.isArray(raw.pickAny)
      ? raw.pickAny.filter((id): id is string => typeof id === 'string')
      : []
  );
  const pictureMarkup = (id: string): unknown =>
    isObj(raw.pictures) ? raw.pictures[id] : undefined;
  const kept = raw.steps
    .filter(
      (s): s is HandoffTargetStep | MessageStep =>
        isTargeted(s) || isMessageOf(s)
    )
    .slice(0, MAX_STEPS);
  const steps = kept
    .filter((s): s is HandoffTargetStep => !isMessageOf(s))
    .map((s) =>
      withPickAny(
        withOpenUrl(
          withMarkup(withConditions(s, conditions[s.id]), pictureMarkup(s.id)),
          openUrls[s.id]
        ),
        pickAny.has(s.id)
      )
    );
  const pictures = new Map<string, WebTourPictureBytes>();
  if (isObj(raw.pictures)) {
    for (const [id, v] of Object.entries(raw.pictures)) {
      const pic = pictureOf(v);
      if (pic) pictures.set(id, pic);
    }
  }
  const startUrl = startUrlOf(
    steps,
    typeof raw.startPage === 'string' ? raw.startPage : undefined
  );
  const version = raw.version;
  if (!startUrl || !Number.isInteger(version)) return null;
  let tour;
  try {
    const built = buildStartTour(
      setId,
      version as number,
      typeof raw.title === 'string' ? raw.title : '',
      steps,
      pictures,
      true,
      true,
      true,
      true
    );
    const byId = new Map(built.steps.map((st) => [st.id, st]));
    tour = parseWebTourStartTour({
      ...built,
      steps: kept.flatMap((st): WebTourStartStep[] => {
        if (isMessageOf(st))
          return [
            {
              id: st.id,
              message: true,
              label: (st.label ?? '').slice(0, MAX_TEXT),
              text: (st.text ?? '').slice(0, MAX_TEXT),
            },
          ];
        const one = byId.get(st.id);
        return one ? [one] : [];
      }),
    });
  } catch {
    return null;
  }
  if (!tour || tour.steps.length === 0) return null;
  const locators: StepLocators = {};
  for (const s of tour.steps)
    if (!isStartMessageStep(s)) locators[s.id] = s.web.locator;
  return {
    start: toPlayback({ type: 'web-tour/start', startUrl, stepIndex: 0, tour }),
    locators,
  };
}

export function resumedStart(
  start: ParsedStart,
  stepIndex: number,
  tabUrl: string | undefined
): { start: ParsedStart; inPlace: boolean } {
  const { steps } = start.tour;
  const at = positionAt(
    stepPages(steps),
    Math.min(stepIndex, steps.length - 1)
  );
  if (!at) return { start, inPlace: false };
  if (isOnPage(at, tabUrl))
    return {
      start: { ...start, stepIndex: at.index, openAt: tabUrl },
      inPlace: true,
    };
  const landing = targetedFrom(steps, at.first);
  const openUrl =
    landing > targetedFrom(steps, 0) ? steps[landing].openUrl : undefined;
  return {
    start: {
      ...start,
      stepIndex: at.first,
      ...(openUrl ? { openAt: openUrl } : {}),
    },
    inPlace: false,
  };
}
