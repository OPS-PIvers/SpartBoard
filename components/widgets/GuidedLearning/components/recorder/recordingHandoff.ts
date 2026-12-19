import type { GuidedLearningTourBinding } from '@/types';
import type { RecordedPlacement } from './resolveAnchor';
import type { TourRecording } from './useTourCapture';

export interface StepRecapture {
  stepId: string;
  url: string;
  thumbnailUrl?: string;
  placement: RecordedPlacement;
  tour: GuidedLearningTourBinding;
}

export interface UploadedFrame {
  url: string;
  storagePath?: string;
  thumbnailUrl?: string;
}

export function keepFrames(
  recording: TourRecording,
  kept: readonly number[]
): TourRecording {
  const position = new Map(kept.map((orig, i) => [orig, i]));
  return {
    frames: kept.map((i) => recording.frames[i]),
    redactions: kept.map((i) => recording.redactions[i] ?? []),
    steps: recording.steps.flatMap((s) => {
      const at = position.get(s.frameIndex);
      return at === undefined ? [] : [{ ...s, frameIndex: at }];
    }),
  };
}

export async function uploadFramesOnce(
  frames: readonly Blob[],
  done: Map<Blob, UploadedFrame>,
  uploadOne: (frame: Blob, index: number) => Promise<UploadedFrame>,
  onProgress?: (current: number, total: number) => void
): Promise<UploadedFrame[]> {
  const out: UploadedFrame[] = [];
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    let result = done.get(frame);
    if (!result) {
      onProgress?.(i + 1, frames.length);
      result = await uploadOne(frame, i);
      done.set(frame, result);
    }
    out.push(result);
  }
  return out;
}

export async function frameSize(
  frame: Blob
): Promise<{ w: number; h: number }> {
  try {
    const bitmap = await createImageBitmap(frame);
    const size = { w: bitmap.width, h: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return { w: 0, h: 0 };
  }
}
