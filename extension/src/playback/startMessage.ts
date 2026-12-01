import {
  isStartMessageStep,
  MAX_PICTURE_TOTAL_CHARS,
  type WebTourCheckStartMessage,
  type WebTourPictureBytes,
  type WebTourStartMessage,
} from '@/components/tours/web/extensionProtocol';
import type { PlaybackStep, PlaybackTour } from './progress';

export interface ParsedStart {
  tour: PlaybackTour;
  stepIndex: number;
  version: number;
  pictures: Record<string, WebTourPictureBytes>;
  /** Check mode (C12): results go to the page, Next moves on from any step, and nothing counts as a run. */
  check?: boolean;
  /** Check mode: the page's id for this run, echoed in every result. */
  runId?: string;
  /** Check mode: the run does the steps that carry `press` itself and moves past messages. */
  auto?: boolean;
  /** Check mode: the SpartBoard tab that asked, brought back to the front when the run ends. */
  editorTabId?: number;
  /** Check mode: steps before this index are done without the pause that shows them. */
  fastTo?: number;
  /** Check mode: the run ends on reaching this step's page and hands its tab over. */
  stopAt?: number;
  /** Check mode: the editor asked to resume at `stepIndex` in the tour's site tab, if that tab is on that step's page. */
  resume?: boolean;
}

/** Turns a checked `web-tour/start` message into what playback keeps. */
export function toPlayback(
  msg: WebTourStartMessage | WebTourCheckStartMessage
): ParsedStart {
  const pictures: Record<string, WebTourPictureBytes> = {};
  let pictureChars = 0;
  const steps = msg.tour.steps.map((s): PlaybackStep => {
    // A Message step is never sought: no address, clues, picture or conditions (X7).
    if (isStartMessageStep(s))
      return {
        id: s.id,
        title: s.label ?? '',
        text: s.text ?? '',
        urlPattern: '',
        frames: [],
        clues: {},
        action: 'observe',
        hasPicture: false,
        message: true,
      };
    const { frames = [], ...locator } = s.web.locator;
    // Only an author's check presses for itself; a learner's tour never does, whatever it carries.
    const press =
      msg.type === 'web-tour/check' ? msg.tour.press?.[s.id] : undefined;
    const clues = msg.tour.pickAny?.includes(s.id)
      ? { ...locator, any: true as const }
      : locator;
    let hasPicture = false;
    // Past the store's room a step simply has no picture fallback.
    if (
      s.picture &&
      pictureChars + s.picture.data.length <= MAX_PICTURE_TOTAL_CHARS
    ) {
      pictures[s.id] = s.picture;
      pictureChars += s.picture.data.length;
      hasPicture = true;
    }
    return {
      id: s.id,
      title: s.label ?? '',
      text: s.text ?? '',
      urlPattern: s.web.urlPattern,
      frames,
      clues,
      action: s.web.action,
      hasPicture,
      ...(msg.tour.conditions?.[s.id]
        ? { conditions: msg.tour.conditions[s.id] }
        : {}),
      ...(hasPicture && msg.tour.markup?.[s.id]?.length
        ? { markup: msg.tour.markup[s.id] }
        : {}),
      ...(hasPicture && msg.tour.targets?.[s.id]
        ? { target: msg.tour.targets[s.id] }
        : {}),
      ...(msg.tour.openUrls?.[s.id]
        ? { openUrl: msg.tour.openUrls[s.id] }
        : {}),
      ...(press !== undefined ? { press } : {}),
    };
  });
  return {
    tour: {
      id: msg.tour.setId,
      title: msg.tour.title,
      startUrl: msg.startUrl,
      steps,
    },
    stepIndex: Math.min(msg.stepIndex, steps.length - 1),
    version: msg.tour.version,
    pictures,
    ...(msg.type === 'web-tour/check'
      ? {
          check: true,
          runId: msg.runId,
          ...(msg.tour.press ? { auto: true } : {}),
          ...(msg.tour.fastTo !== undefined ? { fastTo: msg.tour.fastTo } : {}),
          ...(msg.tour.stopAt !== undefined ? { stopAt: msg.tour.stopAt } : {}),
          ...(msg.tour.resume ? { resume: true } : {}),
        }
      : {}),
  };
}
