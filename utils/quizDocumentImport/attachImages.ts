import type { QuizData, QuizQuestion, QuizStimulus } from '@/types';
import { driveImageUrl } from '@/utils/quizStimuli';
import type { ExtractedImage } from './types';

export interface StimulusUploader {
  upload: (image: ExtractedImage) => Promise<{
    driveFileId: string;
    url: string;
    width?: number;
    height?: number;
  }>;
  remove: (driveFileId: string) => Promise<void>;
}

function referencedImageIds(quiz: QuizData): Set<string> {
  const ids = new Set<string>();
  for (const q of quiz.questions) {
    for (const id of q.stimulusIds ?? []) ids.add(id);
  }
  return ids;
}

function choiceImageIds(quiz: QuizData): Set<string> {
  const ids = new Set<string>();
  for (const q of quiz.questions) {
    for (const image of q.answerImages ?? []) {
      if (!image.url.startsWith('https://')) ids.add(image.url);
    }
  }
  return ids;
}

function lettered(
  q: QuizQuestion,
  lost: ReadonlySet<string>,
  printed: readonly string[]
): QuizQuestion {
  if (lost.size === 0 || (q.type !== 'MC' && q.type !== 'MA')) return q;
  const right = (
    q.type === 'MA' ? q.correctAnswer.split('|') : [q.correctAnswer]
  ).filter(Boolean);
  const all = [...right, ...q.incorrectAnswers];
  const fromPictures =
    printed.length === all.length && printed.every((t) => all.includes(t))
      ? printed.map((t) => all.indexOf(t))
      : null;
  const order =
    q.optionOrder?.length === all.length ? q.optionOrder : fromPictures;
  if (!order) return q;
  const rename = new Map<string, string>();
  order.forEach((index, position) => {
    const text = all[index];
    if (text !== undefined && lost.has(text))
      rename.set(text, String.fromCharCode(65 + position));
  });
  if (
    all.some((text) => !lost.has(text) && [...rename.values()].includes(text))
  )
    return q;
  const swap = (text: string) => rename.get(text) ?? text;
  return {
    ...q,
    correctAnswer: right.map(swap).join('|'),
    incorrectAnswers: q.incorrectAnswers.map(swap),
  };
}

function withChoiceUrls(
  quiz: QuizData,
  urlByImageId: ReadonlyMap<string, string>
): QuizData {
  return {
    ...quiz,
    questions: quiz.questions.map((q): QuizQuestion => {
      if (!q.answerImages?.length) return q;
      const images = q.answerImages.flatMap((image) => {
        const url = image.url.startsWith('https://')
          ? image.url
          : urlByImageId.get(image.url);
        return url ? [{ ...image, url }] : [];
      });
      const kept = new Set(images.map((image) => image.text));
      const only = (q.imageOnlyAnswers ?? []).filter((e) => kept.has(e.text));
      const lost = new Set(
        (q.imageOnlyAnswers ?? [])
          .filter((e) => !kept.has(e.text))
          .map((e) => e.text)
      );
      const { answerImages: _images, imageOnlyAnswers: _only, ...rest } = q;
      return {
        ...lettered(
          rest,
          lost,
          q.answerImages.map((image) => image.text)
        ),
        ...(images.length > 0 ? { answerImages: images } : {}),
        ...(only.length > 0 ? { imageOnlyAnswers: only } : {}),
      };
    }),
  };
}

const existingIds = (quiz: QuizData): Set<string> =>
  new Set((quiz.stimuli ?? []).map((s) => s.id));

function pruneStimuli(quiz: QuizData, keep: ReadonlySet<string>): QuizData {
  const questions = quiz.questions.map((q): QuizQuestion => {
    const ids = (q.stimulusIds ?? []).filter((id) => keep.has(id));
    if (ids.length === 0) {
      const { stimulusIds: _drop, ...rest } = q;
      return rest;
    }
    return { ...q, stimulusIds: ids };
  });
  const used = new Set(questions.flatMap((q) => q.stimulusIds ?? []));
  const stimuli = (quiz.stimuli ?? []).filter(
    (s) => s.type !== 'text' || used.has(s.id)
  );
  const { stimuli: _old, ...rest } = quiz;
  return {
    ...rest,
    questions,
    ...(stimuli.length > 0 ? { stimuli } : {}),
  };
}

function withoutStimulusIds(quiz: QuizData): QuizData {
  return pruneStimuli(quiz, existingIds(quiz));
}

export async function attachDocumentImages(
  quiz: QuizData,
  images: readonly ExtractedImage[],
  uploader: StimulusUploader
): Promise<QuizData> {
  const wanted = referencedImageIds(quiz);
  const forChoices = choiceImageIds(quiz);
  const toUpload = images.filter(
    (img) => wanted.has(img.id) || forChoices.has(img.id)
  );
  if (toUpload.length === 0) {
    return withoutStimulusIds(withChoiceUrls(quiz, new Map()));
  }

  const stimulusIdByImageId = new Map<string, string>();
  const urlByImageId = new Map<string, string>();
  const stimuli: QuizStimulus[] = [];
  const uploaded: string[] = [];

  try {
    for (const image of toUpload) {
      const { driveFileId, url, width, height } = await uploader.upload(image);
      uploaded.push(driveFileId);
      urlByImageId.set(image.id, driveImageUrl(driveFileId));
      if (!wanted.has(image.id)) continue;
      const stimulus: QuizStimulus = {
        id: crypto.randomUUID(),
        type: 'image',
        url,
        driveFileId,
        label: image.name,
        ...(width && height ? { width, height } : {}),
      };
      stimuli.push(stimulus);
      stimulusIdByImageId.set(image.id, stimulus.id);
    }
  } catch (error) {
    await Promise.all(
      uploaded.map((id) => uploader.remove(id).catch(() => undefined))
    );
    throw error;
  }

  const keep = existingIds(quiz);
  const withChoices = withChoiceUrls(quiz, urlByImageId);
  const withUploads: QuizData = {
    ...withChoices,
    stimuli: [...(quiz.stimuli ?? []), ...stimuli],
    questions: withChoices.questions.map((q) => ({
      ...q,
      stimulusIds: (q.stimulusIds ?? []).map(
        (id) => stimulusIdByImageId.get(id) ?? id
      ),
    })),
  };
  for (const id of stimulusIdByImageId.values()) keep.add(id);
  return pruneStimuli(withUploads, keep);
}
