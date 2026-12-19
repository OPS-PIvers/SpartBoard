import type { TourMarkupShape, WebTourMessageStep } from '@/types';
import type { WebTourStep } from '@/components/widgets/GuidedLearning/utils/liveTour';
import {
  isMessageStep,
  siteSwitchesOf,
} from '@/components/tours/web/tourSequence';
import {
  stagePlacement,
  type FracRect,
} from '@/components/tours/web/pictureTarget';

export interface StepsPicture {
  w: number;
  h: number;
  cssW: number;
  target: FracRect | null;
  markup?: readonly TourMarkupShape[];
}

export interface StepsViewStep {
  id: string;
  title: string;
  text: string;
  onlyIfAppears: boolean;
  observe: boolean;
  picture: StepsPicture | null;
  message?: true;
  continueOn?: string;
}

export type StepPictureState =
  | { status: 'loading' }
  | { status: 'ready'; src: string }
  | { status: 'failed' };

export type StepPictures = Readonly<Record<string, StepPictureState>>;

export interface StepsLabels {
  article: string;
  walkthrough: string;
  viewLabel: string;
  print: string;
  stepNumber: (n: number) => string;
  onlyIfAppears: string;
  untitledStep: string;
  continueOn: (host: string) => string;
  pictureAlt: (n: number) => string;
  pictureLoading: string;
  noPicture: string;
  pictureFailed: string;
  empty: string;
  loading: string;
}

export const STEPS_LABELS_EN: StepsLabels = {
  article: 'Steps',
  walkthrough: 'Walk through',
  viewLabel: 'View',
  print: 'Print',
  stepNumber: (n) => `Step ${n}`,
  onlyIfAppears: 'Only if it appears',
  untitledStep: 'Untitled step',
  continueOn: (host) => `Continue on ${host}`,
  pictureAlt: (n) => `Picture of step ${n}`,
  pictureLoading: 'Loading picture',
  noPicture: 'No picture for this step',
  pictureFailed: "The picture couldn't load",
  empty: 'This tour has no steps yet.',
  loading: 'Loading steps',
};

export const hasCondition = (v: unknown): boolean =>
  Array.isArray(v) ? v.length > 0 : !!v && typeof v === 'object';

export function stepsFromWebTour(
  steps: readonly (WebTourStep | WebTourMessageStep)[]
): StepsViewStep[] {
  const joins = new Map(siteSwitchesOf(steps).map((s) => [s.toIndex, s.host]));
  return steps.map((step, i) => {
    const continueOn = joins.get(i);
    const base = {
      id: step.id,
      title: step.label ?? '',
      text: step.text ?? '',
      ...(continueOn ? { continueOn } : {}),
    };
    if (isMessageStep(step))
      return {
        ...base,
        onlyIfAppears: false,
        observe: false,
        picture: null,
        message: true as const,
      };
    const pic = step.web.picture;
    const placed = pic ? stagePlacement(pic, step.web.locator) : null;
    return {
      ...base,
      onlyIfAppears: hasCondition(step.web.showWhen),
      observe: step.web.action === 'observe',
      picture:
        pic && placed && pic.w > 0 && pic.h > 0
          ? {
              w: pic.w,
              h: pic.h,
              cssW: placed.cssW,
              target: placed.rect,
              ...(pic.markup?.length ? { markup: pic.markup } : {}),
            }
          : null,
    };
  });
}
