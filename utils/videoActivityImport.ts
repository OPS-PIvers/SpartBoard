import type {
  VideoActivityClip,
  VideoActivityNote,
  VideoActivityQuestion,
} from '@/types';
import {
  IMPORT_MAX_VIDEO_STOPS,
  type ImportVideoLeftOut,
  type ImportVideoLesson,
  type ImportVideoStop,
} from '@/functions/src/shared/import/contract';
import { normalizeClip } from './videoActivityClip';
import {
  MAX_MULTI_PER_LIST,
  MAX_SINGLE_OPTIONS,
  questionFromRows,
  type ChoiceRow,
} from './quizChoiceRows';

export interface ImportedVideoContent {
  youtubeUrl: string;
  questions: VideoActivityQuestion[];
  notes: VideoActivityNote[];
  clip?: VideoActivityClip;
  leftOut: string | null;
}

type LeftOutCounts = Partial<
  Record<ImportVideoLeftOut | 'extraChoice', number>
>;

const plural = (n: number, one: string, many: string) =>
  n === 1 ? `1 ${one}` : `${n} ${many}`;

type ListedKind = Exclude<keyof LeftOutCounts, 'overLimit'>;

const limitSentence = (skipped: number) =>
  `${IMPORT_MAX_VIDEO_STOPS} question and note limit reached. ${skipped} ${skipped === 1 ? 'was' : 'were'} skipped.`;

const PHRASES: Record<ListedKind, (n: number) => string> = {
  question: (n) =>
    plural(
      n,
      'question SpartBoard has no kind for',
      'questions SpartBoard has no kind for'
    ),
  voiceover: () => 'voiceover narration',
  feedback: () => 'answer feedback',
  choicePicture: (n) => plural(n, 'picture in a choice', 'pictures in choices'),
  extraChoice: (n) =>
    `${plural(n, 'answer choice', 'answer choices')} past the most a question can hold`,
  cut: (n) =>
    `${plural(n, 'cut', 'cuts')} in the middle of the video (students see that part)`,
};

function listedSentence(counts: LeftOutCounts): string | null {
  const parts = (Object.keys(PHRASES) as ListedKind[])
    .filter((k) => (counts[k] ?? 0) > 0)
    .map((k) => PHRASES[k](counts[k] ?? 0));
  if (!parts.length) return null;
  const list =
    parts.length === 1
      ? parts[0]
      : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  return `Skipped: ${list}.`;
}

export function leftOutSummary(counts: LeftOutCounts): string | null {
  const overLimit = counts.overLimit ?? 0;
  const sentences = [
    overLimit > 0 ? limitSentence(overLimit) : null,
    listedSentence(counts),
  ].filter((s) => s !== null);
  return sentences.length ? sentences.join(' ') : null;
}

type PictureFor = (stop: ImportVideoStop) => { imageDriveFileId?: string };

const base = (stop: ImportVideoStop) => ({
  id: crypto.randomUUID(),
  timeLimit: 0,
  text: stop.text,
  timestamp: stop.time,
});

function fitRows(rows: ChoiceRow[], multi: boolean): ChoiceRow[] {
  const wrongCap = multi
    ? MAX_MULTI_PER_LIST
    : MAX_SINGLE_OPTIONS - rows.filter((r) => r.correct).length;
  let wrong = 0;
  return rows.filter((r) => r.correct || ++wrong <= wrongCap);
}

function questionFrom(
  stop: ImportVideoStop,
  picture: PictureFor
): VideoActivityQuestion | null {
  const image = picture(stop);
  if (stop.kind !== 'choice')
    return stop.kind === 'open'
      ? {
          ...base(stop),
          type: 'SA',
          correctAnswer: '',
          incorrectAnswers: [],
          ...image,
        }
      : null;
  const marked = stop.choices.filter((c) => c.correct).length;
  const multi = marked > 1;
  const { optionOrder, correctAnswer, incorrectAnswers } = questionFromRows(
    fitRows(stop.choices, multi),
    multi
  );
  return {
    ...base(stop),
    type: multi ? 'MA' : 'MC',
    correctAnswer,
    incorrectAnswers,
    ...(optionOrder ? { optionOrder } : {}),
    ...image,
    ...(marked === 0 ? { needsKey: true } : {}),
  };
}

export function videoContentFromLesson(
  video: ImportVideoLesson,
  { pictures = new Map() }: { pictures?: ReadonlyMap<string, string> } = {}
): ImportedVideoContent {
  const picture: PictureFor = (stop) => {
    const id = stop.image ? pictures.get(stop.image) : undefined;
    return id ? { imageDriveFileId: id } : {};
  };
  const extraChoice = video.stops.reduce(
    (n, s) =>
      s.kind === 'choice'
        ? n +
          s.choices.length -
          fitRows(s.choices, s.choices.filter((c) => c.correct).length > 1)
            .length
        : n,
    0
  );
  const questions = video.stops
    .map((s) => questionFrom(s, picture))
    .filter((q): q is VideoActivityQuestion => q !== null);
  const notes: VideoActivityNote[] = video.stops
    .filter((s) => s.kind === 'note')
    .map((s) => ({
      id: crypto.randomUUID(),
      timestamp: s.time,
      text: s.text,
      ...picture(s),
    }));
  const clip = normalizeClip({ start: video.start, end: video.end });
  return {
    youtubeUrl: `https://www.youtube.com/watch?v=${video.youtubeId}`,
    questions,
    notes,
    ...(clip ? { clip } : {}),
    leftOut: leftOutSummary({ ...video.leftOut, extraChoice }),
  };
}
