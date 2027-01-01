import type {
  QuizCalculatorKind,
  QuizData,
  QuizQuestion,
  QuizStimulus,
  QuizStimulusType,
} from '@/types';
import { extractYouTubeId } from '@/utils/youtube';

export function isDocShapedStimulus(type: QuizStimulusType): boolean {
  return (
    type === 'pdf' ||
    type === 'gdoc-embed' ||
    type === 'text' ||
    type === 'word-bank' ||
    type === 'calculator'
  );
}

export function isPlayLimitedType(type: QuizStimulusType): boolean {
  return type === 'audio' || type === 'video' || type === 'youtube';
}

export const STIMULUS_TYPE_LABELS: Record<QuizStimulusType, string> = {
  image: 'Image',
  pdf: 'PDF',
  audio: 'Audio',
  video: 'Video',
  youtube: 'YouTube',
  'gdoc-embed': 'Doc/Slides embed',
  text: 'Text',
  'word-bank': 'Word bank',
  calculator: 'Calculator',
};

const DESMOS_PATHS: Record<QuizCalculatorKind, string> = {
  graphing: 'testing/minnesota/graphing',
  scientific: 'testing/minnesota/scientific',
  'four-function': 'testing/minnesota/fourfunction',
};

export const CALCULATOR_KINDS: readonly {
  value: QuizCalculatorKind;
  label: string;
}[] = [
  { value: 'graphing', label: 'Graphing' },
  { value: 'scientific', label: 'Scientific' },
  { value: 'four-function', label: 'Four function' },
];

export function desmosCalculatorUrl(
  kind: QuizCalculatorKind | undefined
): string {
  const path =
    kind && Object.hasOwn(DESMOS_PATHS, kind)
      ? DESMOS_PATHS[kind]
      : DESMOS_PATHS.graphing;
  return `https://www.desmos.com/${path}`;
}

export function driveImageUrl(fileId: string): string {
  return `https://lh3.googleusercontent.com/d/${fileId}`;
}

export function drivePreviewUrl(fileId: string): string {
  return `https://drive.google.com/file/d/${fileId}/preview`;
}

export function driveMediaUrl(fileId: string): string | null {
  const key = import.meta.env.VITE_FIREBASE_API_KEY as string | undefined;
  if (!key) return null;
  return `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
    fileId
  )}?alt=media&key=${encodeURIComponent(key)}`;
}

export function drivePdfExportUrl(fileId: string): string | null {
  const key = import.meta.env.VITE_FIREBASE_API_KEY as string | undefined;
  if (!key) return null;
  return `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
    fileId
  )}/export?mimeType=application%2Fpdf&key=${encodeURIComponent(key)}`;
}

const GDOC_FILE_ID =
  /docs\.google\.com\/(?:a\/[^/]+\/)?(?:document|presentation|spreadsheets)\/(?:u\/\d+\/)?d\/(?!e\/)([\w-]{10,})/i;

export function stimulusDocFileId(s: QuizStimulus): string | null {
  if (s.type !== 'gdoc-embed') return null;
  return s.driveFileId ?? GDOC_FILE_ID.exec(s.url)?.[1] ?? null;
}

export function stimulusMediaUrl(s: QuizStimulus): string {
  if (s.type === 'text' || s.type === 'word-bank' || s.type === 'calculator')
    return '';
  if (s.driveFileId) {
    if (s.type === 'image') return driveImageUrl(s.driveFileId);
    return driveMediaUrl(s.driveFileId) ?? s.url;
  }
  return s.url;
}

export function sanitizeStimulusPointers<
  T extends {
    stimulusIds?: string[];
    modifiedStimulusIds?: string[];
    modifiedLevel2?: { stimulusIds?: string[] };
    passageRef?: { stimulusId: string };
  },
>(questions: T[], stimuli: QuizStimulus[] | undefined): T[] {
  const valid = new Set((stimuli ?? []).map((s) => s.id));
  let changed = false;
  const next = questions.map((q) => {
    let out = q;
    const ref = q.passageRef;
    if (ref && !valid.has(ref.stimulusId)) {
      changed = true;
      out = { ...out, passageRef: undefined };
    }
    for (const key of ['stimulusIds', 'modifiedStimulusIds'] as const) {
      const ids = q[key];
      if (!ids || ids.length === 0) continue;
      const kept = ids.filter((id) => valid.has(id));
      if (kept.length === ids.length) continue;
      changed = true;
      out = { ...out, [key]: kept.length > 0 ? kept : undefined };
    }
    const level2 = q.modifiedLevel2?.stimulusIds;
    if (level2?.length) {
      const kept = level2.filter((id) => valid.has(id));
      if (kept.length !== level2.length) {
        changed = true;
        out = {
          ...out,
          modifiedLevel2: {
            ...out.modifiedLevel2,
            stimulusIds: kept.length > 0 ? kept : undefined,
          },
        };
      }
    }
    return out;
  });
  return changed ? next : questions;
}

export function allQuestionStimulusIds(
  q: Pick<QuizQuestion, 'stimulusIds' | 'modifiedStimulusIds'> & {
    modifiedLevel2?: { stimulusIds?: string[] };
  }
): string[] {
  return [
    ...(q.stimulusIds ?? []),
    ...(q.modifiedStimulusIds ?? []),
    ...(q.modifiedLevel2?.stimulusIds ?? []),
  ];
}

export function projectSessionStimuli(
  quiz: Pick<QuizData, 'questions' | 'stimuli'>
): QuizStimulus[] {
  const referenced = new Set<string>();
  for (const q of quiz.questions) {
    for (const id of allQuestionStimulusIds(q)) referenced.add(id);
  }
  const seen = new Set<string>();
  const out: QuizStimulus[] = [];
  for (const s of quiz.stimuli ?? []) {
    if (!referenced.has(s.id) || seen.has(s.id)) continue;
    seen.add(s.id);
    const {
      readAloudText: _t,
      readAloudSource: _src,
      paperPlacement: _paper,
      ...rest
    } = s;
    out.push({ ...rest, label: '' });
  }
  return out;
}

export function stimulusSpokenText(s: QuizStimulus): string {
  if (s.type === 'text')
    return s.passage && !s.passage.readAloud ? '' : (s.text?.trim() ?? '');
  return s.type === 'image' || s.type === 'pdf'
    ? (s.readAloudText?.trim() ?? '')
    : '';
}

export function readAloudTextByStimulusId(
  quiz: Pick<QuizData, 'questions' | 'stimuli'>
): Record<string, string> {
  const referenced = new Set<string>();
  for (const q of quiz.questions) {
    for (const id of allQuestionStimulusIds(q)) referenced.add(id);
  }
  const out: Record<string, string> = {};
  for (const s of quiz.stimuli ?? []) {
    if (!referenced.has(s.id) || out[s.id] !== undefined) continue;
    const text = stimulusSpokenText(s);
    if (text) out[s.id] = text;
  }
  return out;
}

export function resolveStimuli(
  stimulusIds: string[] | undefined,
  stimuli: QuizStimulus[] | undefined
): QuizStimulus[] {
  if (!stimulusIds || stimulusIds.length === 0 || !stimuli?.length) return [];
  const byId = new Map(stimuli.map((s) => [s.id, s]));
  const out: QuizStimulus[] = [];
  for (const id of stimulusIds) {
    const s = byId.get(id);
    if (s) out.push(s);
  }
  return out;
}

export const stimulusAltText = (
  s: Pick<QuizStimulus, 'alt' | 'tabLabel'>
): string =>
  [s.alt, s.tabLabel].map((text) => text?.trim()).find(Boolean) ??
  'Question stimulus';

export function stimulusPlayKey(attemptIndex: number, stimulusId: string) {
  return `a${attemptIndex}:${stimulusId}`;
}

export const promptAudioPlayId = (questionId: string) => `prompt-${questionId}`;

export function splitStimuliForLayout(stimuli: QuizStimulus[]): {
  docShaped: QuizStimulus[];
  inline: QuizStimulus[];
} {
  const docShaped: QuizStimulus[] = [];
  const inline: QuizStimulus[] = [];
  for (const s of stimuli) {
    if (isDocShapedStimulus(s.type)) docShaped.push(s);
    else inline.push(s);
  }
  return { docShaped, inline };
}

export function detectStimulusTypeFromFile(
  file: File
): QuizStimulusType | null {
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('audio/')) return 'audio';
  if (file.type.startsWith('video/')) return 'video';
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name))
    return 'pdf';
  if (/\.(png|jpe?g|gif|webp|bmp|avif|svg)$/i.test(file.name)) return 'image';
  if (/\.(mp3|wav|m4a|ogg)$/i.test(file.name)) return 'audio';
  if (/\.(mp4|webm|mov)$/i.test(file.name)) return 'video';
  return null;
}

export function detectStimulusTypeFromUrl(url: string): QuizStimulusType {
  if (extractYouTubeId(url)) return 'youtube';
  if (/docs\.google\.com\/(document|presentation)\//.test(url))
    return 'gdoc-embed';
  if (/\.pdf(\?|#|$)/i.test(url)) return 'pdf';
  if (/\.(png|jpe?g|gif|webp|bmp|avif|svg)(\?|#|$)/i.test(url)) return 'image';
  if (/\.(mp3|wav|m4a|ogg)(\?|#|$)/i.test(url)) return 'audio';
  if (/\.(mp4|webm|mov)(\?|#|$)/i.test(url)) return 'video';
  return 'gdoc-embed';
}

export function questionsUsingStimulus(
  questions: readonly Pick<QuizQuestion, 'id' | 'stimulusIds'>[],
  stimulusId: string
): number[] {
  const out: number[] = [];
  questions.forEach((q, i) => {
    if (q.stimulusIds?.includes(stimulusId)) out.push(i);
  });
  return out;
}

export function questionsUsingModifiedStimulus(
  questions: readonly Pick<
    QuizQuestion,
    'modifiedStimulusIds' | 'modifiedLevel2'
  >[],
  stimulusId: string
): number[] {
  const out: number[] = [];
  questions.forEach((q, i) => {
    if (
      q.modifiedStimulusIds?.includes(stimulusId) ||
      q.modifiedLevel2?.stimulusIds?.includes(stimulusId)
    )
      out.push(i);
  });
  return out;
}

const LEGACY_DEFAULT_LABELS: Partial<Record<QuizStimulusType, string>> = {
  text: 'Passage',
};

export function isDefaultStimulusLabel(
  type: QuizStimulusType,
  label: string
): boolean {
  return (
    label === STIMULUS_TYPE_LABELS[type] ||
    label === LEGACY_DEFAULT_LABELS[type]
  );
}

export function stimulusDisplayName(
  s: Pick<
    QuizStimulus,
    'label' | 'text' | 'url' | 'type' | 'driveFileId' | 'passage'
  >
): string {
  const typeLabel = STIMULUS_TYPE_LABELS[s.type];
  const label = s.label.trim();
  if (label && !isDefaultStimulusLabel(s.type, label)) return label;
  const title = s.passage?.title?.trim();
  if (title) return clip(title);
  const text = s.text?.replace(/\s+/g, ' ').trim();
  if (text) return clip(text);
  if (s.driveFileId || /^data:/i.test(s.url)) return typeLabel;
  if (/(^|\.)(google\.com|youtube\.com|youtu\.be)$/i.test(hostOf(s.url)))
    return typeLabel;
  const tail = s.url.split(/[?#]/)[0]?.split('/').filter(Boolean).pop() ?? '';
  if (!/\.[a-z0-9]{2,5}$/i.test(tail)) return typeLabel;
  try {
    return clip(decodeURIComponent(tail));
  } catch {
    return clip(tail);
  }
}

export function stimulusPickerTitle(
  s: QuizStimulus,
  all: readonly QuizStimulus[]
): string {
  const typeLabel = STIMULUS_TYPE_LABELS[s.type];
  const label = s.label.trim();
  if (
    s.type === 'word-bank' &&
    (!label || isDefaultStimulusLabel(s.type, label))
  ) {
    const words = (s.text ?? '')
      .split('\n')
      .map((w) => w.trim())
      .filter(Boolean);
    if (words.length > 0) return clip(words.join(', '));
  }
  const name = stimulusDisplayName(s);
  if (name !== typeLabel) return name;
  const unnamed = all.filter(
    (o) => o.type === s.type && stimulusDisplayName(o) === typeLabel
  );
  if (unnamed.length < 2) return typeLabel;
  return `${typeLabel} ${unnamed.findIndex((o) => o.id === s.id) + 1}`;
}

export const isEmptyTextStimulus = (s: QuizStimulus): boolean =>
  (s.type === 'text' || s.type === 'word-bank') &&
  !s.text?.trim() &&
  !s.passage?.blocks.some((b) => b.kind === 'image');

const clip = (text: string) => {
  if (text.length <= 60) return text;
  const cut = text.slice(0, 60);
  const space = cut.lastIndexOf(' ');
  return `${space > 40 ? cut.slice(0, space) : cut}…`;
};

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}
