import type { RecordedWebStep } from '@/components/tours/web/recorderProtocol';
import { cropScreenshot, finishPicture } from '../sidepanel/pictures';
import {
  cropFraction,
  cropRect,
  pictureTarget,
  type Rect,
  type Size,
} from './geometry';
import type { RawCapture } from './messages';

const pictureOf = (
  capture: RawCapture
): Promise<RecordedWebStep['picture'] | null> =>
  capture.screenshot && capture.target
    ? pictureFromShot(capture.screenshot, capture.target, capture.viewport)
    : Promise.resolve(null);

export async function pictureFromShot(
  screenshot: string,
  target: Rect,
  viewport: Size
): Promise<RecordedWebStep['picture'] | null> {
  const blob = await (await fetch(screenshot)).blob();
  const bitmap = await createImageBitmap(blob);
  const image = { w: bitmap.width, h: bitmap.height };
  bitmap.close();
  const crop = cropRect(target, viewport, image);
  const finished = await finishPicture(
    await cropScreenshot(screenshot, crop),
    []
  );
  const original = await finishPicture(blob, [])
    .then((o) => ({ ...o, crop: cropFraction(crop, image) }))
    .catch(() => null);
  return {
    ...finished,
    ...(pictureTarget(target, viewport) ?? {}),
    ...(original ? { original } : {}),
  };
}

export async function fixStepOf(capture: RawCapture): Promise<RecordedWebStep> {
  const picture = await pictureOf(capture).catch(() => null);
  return {
    id: capture.id,
    urlPattern: capture.urlPattern,
    action: capture.action,
    locator: capture.locator,
    ...(picture ? { picture } : {}),
  };
}
