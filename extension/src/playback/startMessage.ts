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
  check?: boolean;
  runId?: string;
  auto?: boolean;
  editorTabId?: number;
  fastTo?: number;
  stopAt?: number;
  resume?: boolean;
  adminRun?: true;
  openAt?: string;
}

export function toPlayback(
  msg: WebTourStartMessage | WebTourCheckStartMessage
): ParsedStart {
  const pictures: Record<string, WebTourPictureBytes> = {};
  let pictureChars = 0;
  const steps = msg.tour.steps.map((s): PlaybackStep => {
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
    const press =
      msg.type === 'web-tour/check' ? msg.tour.press?.[s.id] : undefined;
    const clues = msg.tour.pickAny?.includes(s.id)
      ? { ...locator, any: true as const }
      : locator;
    let hasPicture = false;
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
      : msg.tour.adminRun
        ? { adminRun: true }
        : {}),
  };
}
