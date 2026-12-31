import type { GuidedLearningSet, WebTourPicture } from '@/types';
import type { AdminDocProvenance } from '@/utils/superAdmin';
import {
  listWebTourDrafts,
  loadWebTourDraft,
  saveWebTourDraft,
  uploadWebTourPicture,
} from '@/components/tours/webTours';
import { newWebTour, pictureBlob, toWebStep } from './recordedSteps';
import {
  MAX_GOAL_CHARS,
  type IntakeDraft,
  type IntakeTarget,
  type RecordedWebStep,
} from './recorderProtocol';
import { scrubCapturedText } from './studentData';

export const uploadRecordedPicture = (
  recorded: RecordedWebStep,
  setId: string
): Promise<WebTourPicture | undefined> =>
  uploadCapturedPicture(recorded.picture, setId);

export async function uploadCapturedPicture(
  captured: RecordedWebStep['picture'],
  setId: string
): Promise<WebTourPicture | undefined> {
  const blob = captured ? pictureBlob(captured.dataUrl) : null;
  if (!blob || !captured) return undefined;
  const path = await uploadWebTourPicture(setId, blob, 'image/jpeg');
  const { w, h, target, cssW, original } = captured;
  const full = original ? pictureBlob(original.dataUrl) : null;
  const originalPath = full
    ? await uploadWebTourPicture(setId, full, 'image/jpeg').catch(() => null)
    : null;
  return {
    path,
    w,
    h,
    ...(target ? { target: { ...target } } : {}),
    ...(cssW ? { cssW } : {}),
    ...(original && originalPath
      ? {
          original: {
            path: originalPath,
            w: original.w,
            h: original.h,
            crop: { ...original.crop },
          },
        }
      : {}),
  };
}

export async function intakeDraftFor(
  target: IntakeTarget
): Promise<GuidedLearningSet | null> {
  if (target.kind === 'append') return loadWebTourDraft(target.setId);
  const goal = scrubCapturedText(target.goal, MAX_GOAL_CHARS);
  const set: GuidedLearningSet = {
    ...newWebTour(),
    title: target.title.trim() || 'Untitled web tour',
    ...(goal ? { webGoal: goal } : {}),
  };
  await saveWebTourDraft(set);
  return set;
}

export async function appendRecordedSteps(
  set: GuidedLearningSet,
  steps: readonly RecordedWebStep[],
  onSaved: (stepId: string) => void,
  load: (setId: string) => Promise<GuidedLearningSet | null> = loadWebTourDraft
): Promise<GuidedLearningSet> {
  let current = set;
  for (const recorded of steps) {
    if (!current.steps.some((s) => s.id === recorded.id)) {
      const picture = await uploadRecordedPicture(recorded, current.id);
      const base = (await load(current.id).catch(() => null)) ?? current;
      if (base.steps.some((s) => s.id === recorded.id)) {
        current = base;
      } else {
        current = {
          ...base,
          steps: [...base.steps, toWebStep(recorded, picture)],
        };
        await saveWebTourDraft(current);
      }
    }
    onSaved(recorded.id);
  }
  return current;
}

export async function intakeDrafts(
  adminDoc: AdminDocProvenance | null
): Promise<IntakeDraft[]> {
  const drafts = await listWebTourDrafts(adminDoc);
  return drafts
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
    .slice(0, 200)
    .map((d) => ({ setId: d.id, title: d.title.slice(0, 200) }));
}
