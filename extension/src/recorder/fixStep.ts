import type { RecordedWebStep } from '@/components/tours/web/recorderProtocol';
import { cropScreenshot, finishPicture } from '../sidepanel/pictures';
import { cropFraction, cropRect, pictureTarget } from './geometry';
import type { RawCapture } from './messages';

/** The picture a click's screenshot becomes: cropped to the target, with the whole screen kept beside it. */
async function pictureOf(
  capture: RawCapture
): Promise<RecordedWebStep['picture'] | null> {
  const { screenshot, target, viewport } = capture;
  // No picture when the click couldn't be placed: an uncropped screen shows too much.
  if (!screenshot || !target) return null;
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

/** A click picked from the Page bar as the step SpartBoard gets, with no side panel to review it first. */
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
