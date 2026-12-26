import type { GuidedLearningSet, GuidedLearningStep } from '@/types';
import type { PageImage } from '@/utils/import/pageImages';
import { blobToDataUri } from '@/utils/blobToDataUri';

const MAX_LABEL_CHARS = 120;

export function splitSlideText(text: string): {
  label?: string;
  body?: string;
} {
  const [first = '', ...rest] = text.split('\n');
  if (first.trim().length > MAX_LABEL_CHARS) {
    const body = text.trim();
    return body ? { body } : {};
  }
  const label = first.trim();
  const body = rest.join('\n').trim();
  return {
    ...(label ? { label } : {}),
    ...(body ? { body } : {}),
  };
}

export async function pagesToGuidedLearningSet(
  title: string,
  pages: readonly PageImage[]
): Promise<GuidedLearningSet> {
  const imageUrls = await Promise.all(pages.map((p) => blobToDataUri(p.blob)));
  const steps: GuidedLearningStep[] = pages.map((page, imageIndex) => {
    const { label, body } = splitSlideText(page.text);
    return {
      id: crypto.randomUUID(),
      xPct: 50,
      yPct: 50,
      imageIndex,
      interactionType: 'tooltip',
      hotspotAlwaysHidden: true,
      ...(label ? { label } : {}),
      ...(body ? { text: body } : {}),
    };
  });
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    schemaVersion: 3,
    title,
    imageUrls,
    steps,
    mode: 'structured',
    createdAt: now,
    updatedAt: now,
  };
}
