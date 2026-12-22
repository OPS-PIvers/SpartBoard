import type {
  QuizAnswerImage,
  QuizImageOnlyAnswer,
  QuizPublicQuestion,
  QuizQuestion,
} from '@/types';

const normalize = (text: string) => text.trim();

export function imageForLabel(
  images: readonly QuizAnswerImage[] | undefined,
  label: string
): string {
  const key = normalize(label);
  const url = images?.find((img) => normalize(img.text) === key)?.url;
  return typeof url === 'string' && url.startsWith('https://') ? url : '';
}

export function imagesForLabels(
  labels: readonly string[],
  images: readonly QuizAnswerImage[] | undefined
): string[] | undefined {
  if (!images || images.length === 0) return undefined;
  const out = labels.map((label) => imageForLabel(images, label));
  return out.some(Boolean) ? out : undefined;
}

export function answerImagesFromRows(
  rows: readonly { text: string; image?: string }[]
): QuizAnswerImage[] | undefined {
  const seen = new Set<string>();
  const out: QuizAnswerImage[] = [];
  for (const row of rows) {
    const key = normalize(row.text);
    if (!key || !row.image || seen.has(key)) continue;
    seen.add(key);
    out.push({ text: row.text, url: row.image });
  }
  return out.length > 0 ? out : undefined;
}

export function pastedImage(
  data: Pick<DataTransfer, 'files' | 'types'>
): File | null {
  if (data.types.includes('text/plain')) return null;
  return (
    Array.from(data.files).find((f) => f.type.startsWith('image/')) ?? null
  );
}

const LABEL_CHARS = 'ACDEFGHJKMNPQRTUVWXY34679';

export function newImageOnlyLabel(
  taken: Iterable<string>,
  random: () => number = Math.random
): string {
  const used = new Set(Array.from(taken, (t) => t.trim().toLowerCase()));
  for (;;) {
    let code = '';
    for (let i = 0; i < 3; i++)
      code += LABEL_CHARS[Math.floor(random() * LABEL_CHARS.length)];
    const label = `Picture ${code}`;
    if (!used.has(label.toLowerCase())) return label;
  }
}

export function imageOnlyFor(
  list: readonly QuizImageOnlyAnswer[] | undefined,
  text: string
): QuizImageOnlyAnswer | undefined {
  if (!list || list.length === 0) return undefined;
  const key = normalize(text);
  return key ? list.find((a) => normalize(a.text) === key) : undefined;
}

export function imageOnlyAnswersFromRows(
  rows: readonly { text: string; imageOnly: boolean; alt?: string }[]
): QuizImageOnlyAnswer[] | undefined {
  const seen = new Set<string>();
  const out: QuizImageOnlyAnswer[] = [];
  for (const row of rows) {
    const key = normalize(row.text);
    if (!row.imageOnly || !key || seen.has(key)) continue;
    seen.add(key);
    const alt = row.alt?.trim();
    out.push(alt ? { text: row.text, alt } : { text: row.text });
  }
  return out.length > 0 ? out : undefined;
}

export function publicImageOnlyAnswers(
  list: readonly QuizImageOnlyAnswer[] | undefined,
  shown: readonly { labels: readonly string[]; images?: readonly string[] }[]
): QuizImageOnlyAnswer[] | undefined {
  if (!list || list.length === 0) return undefined;
  const out = list.filter((entry) =>
    shown.some(({ labels, images }) =>
      labels.some(
        (label, i) =>
          normalize(label) === normalize(entry.text) && !!images?.[i]
      )
    )
  );
  return out.length > 0
    ? [...out]
        .sort((a, b) => (a.text < b.text ? -1 : a.text > b.text ? 1 : 0))
        .map((e) =>
          e.alt?.trim() ? { text: e.text, alt: e.alt.trim() } : { text: e.text }
        )
    : undefined;
}

export interface AnswerPicture {
  url: string;
  alt?: string;
}

type PictureFields = Pick<
  QuizQuestion,
  | 'type'
  | 'correctAnswer'
  | 'imageOnlyAnswers'
  | 'answerImages'
  | 'matchingTermImages'
  | 'orderingImages'
>;

export function imageOnlyPictures(
  q: PictureFields
): Map<string, AnswerPicture> {
  const map = new Map<string, AnswerPicture>();
  if (!q.imageOnlyAnswers?.length) return map;
  const items = q.type === 'Ordering' ? q.correctAnswer.split('|') : [];
  for (const entry of q.imageOnlyAnswers) {
    const label = entry.text.trim();
    let url: string;
    if (q.type === 'Ordering') {
      const i = items.findIndex((t) => normalize(t) === label);
      const candidate = i >= 0 ? q.orderingImages?.[i] : undefined;
      url =
        typeof candidate === 'string' && candidate.startsWith('https://')
          ? candidate
          : '';
    } else {
      url =
        imageForLabel(q.answerImages, label) ||
        imageForLabel(q.matchingTermImages, label);
    }
    if (url) map.set(label, entry.alt ? { url, alt: entry.alt } : { url });
  }
  return map;
}

export type PictureTextPart =
  | { kind: 'text'; text: string }
  | { kind: 'picture'; label: string; picture: AnswerPicture };

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function splitPictureLabels(
  text: string,
  pictures: ReadonlyMap<string, AnswerPicture>
): PictureTextPart[] {
  if (pictures.size === 0 || !text) return [{ kind: 'text', text }];
  const labels = [...pictures.keys()].sort((a, b) => b.length - a.length);
  const re = new RegExp(`(${labels.map(escapeRegExp).join('|')})`, 'g');
  const parts: PictureTextPart[] = [];
  for (const piece of text.split(re)) {
    if (!piece) continue;
    const picture = pictures.get(piece);
    parts.push(
      picture
        ? { kind: 'picture', label: piece, picture }
        : { kind: 'text', text: piece }
    );
  }
  return parts;
}

export function describePictureLabels(
  text: string,
  pictures: ReadonlyMap<string, AnswerPicture>
): string {
  return splitPictureLabels(text, pictures)
    .map((p) =>
      p.kind === 'text'
        ? p.text
        : p.picture.alt
          ? `${p.label} (${p.picture.alt})`
          : p.label
    )
    .join('');
}

export function studentImageOnly(
  q: Pick<QuizPublicQuestion, 'imageOnlyAnswers'>,
  text: string,
  image: string | undefined
): QuizImageOnlyAnswer | undefined {
  return image ? imageOnlyFor(q.imageOnlyAnswers, text) : undefined;
}

export function publicImageOnlyPictures(
  q: Pick<
    QuizPublicQuestion,
    | 'imageOnlyAnswers'
    | 'choices'
    | 'choiceImages'
    | 'matchingLeft'
    | 'matchingLeftImages'
    | 'matchingRight'
    | 'matchingRightImages'
    | 'orderingItems'
    | 'orderingImages'
    | 'categoryCards'
    | 'categoryCardImages'
  >
): Map<string, AnswerPicture> {
  const map = new Map<string, AnswerPicture>();
  if (!q.imageOnlyAnswers?.length) return map;
  const lists: [string[] | undefined, string[] | undefined][] = [
    [q.choices, q.choiceImages],
    [q.matchingLeft, q.matchingLeftImages],
    [q.matchingRight, q.matchingRightImages],
    [q.orderingItems, q.orderingImages],
    [q.categoryCards, q.categoryCardImages],
  ];
  for (const entry of q.imageOnlyAnswers) {
    const label = entry.text.trim();
    for (const [labels, images] of lists) {
      const i = labels?.findIndex((l) => l.trim() === label) ?? -1;
      const url = i >= 0 ? images?.[i] : undefined;
      if (url) {
        map.set(label, entry.alt ? { url, alt: entry.alt } : { url });
        break;
      }
    }
  }
  return map;
}

export interface ChoicePicture {
  url: string;
  alt?: string;
  only?: true;
}

export function choicePicturesFor(
  q: Pick<QuizQuestion, 'answerImages' | 'imageOnlyAnswers'>,
  choices: readonly string[]
): (ChoicePicture | null)[] | undefined {
  const out = choices.map((c): ChoicePicture | null => {
    const url = imageForLabel(q.answerImages, c);
    if (!url) return null;
    const only = imageOnlyFor(q.imageOnlyAnswers, c);
    if (!only) return { url };
    return only.alt ? { url, alt: only.alt, only: true } : { url, only: true };
  });
  return out.some(Boolean) ? out : undefined;
}

export function choicePictureFields(
  q: Pick<QuizQuestion, 'answerImages' | 'imageOnlyAnswers'> | undefined,
  choices: readonly string[]
): { choicePictures?: (ChoicePicture | null)[] } {
  const pictures = q ? choicePicturesFor(q, choices) : undefined;
  return pictures ? { choicePictures: pictures } : {};
}

const httpsOnly = (url: string | undefined): string =>
  typeof url === 'string' && url.startsWith('https://') ? url : '';

function picturesFor(
  imageOnly: readonly QuizImageOnlyAnswer[] | undefined,
  labels: readonly string[],
  urlOf: (label: string) => string
): (ChoicePicture | null)[] | undefined {
  const out = labels.map((label): ChoicePicture | null => {
    const url = urlOf(label);
    if (!url) return null;
    const only = imageOnlyFor(imageOnly, label);
    if (!only) return { url };
    return only.alt ? { url, alt: only.alt, only: true } : { url, only: true };
  });
  return out.some(Boolean) ? out : undefined;
}

export function groupPictureFields(
  q: Pick<
    QuizQuestion,
    | 'type'
    | 'correctAnswer'
    | 'answerImages'
    | 'matchingTermImages'
    | 'orderingImages'
    | 'imageOnlyAnswers'
  >,
  options: readonly string[],
  terms?: readonly string[]
): {
  choicePictures?: (ChoicePicture | null)[];
  termPictures?: (ChoicePicture | null)[];
} {
  const items = (q.correctAnswer ?? '').split('|').map((t) => t.trim());
  const choicePictures =
    q.type === 'Ordering'
      ? picturesFor(q.imageOnlyAnswers, options, (label) =>
          httpsOnly(q.orderingImages?.[items.indexOf(label.trim())])
        )
      : picturesFor(q.imageOnlyAnswers, options, (label) =>
          imageForLabel(q.answerImages, label)
        );
  const termPictures =
    q.type === 'Matching' && terms
      ? picturesFor(q.imageOnlyAnswers, terms, (label) =>
          imageForLabel(q.matchingTermImages, label)
        )
      : undefined;
  return {
    ...(choicePictures ? { choicePictures } : {}),
    ...(termPictures ? { termPictures } : {}),
  };
}

export const ANSWER_IMAGE_DRIVE_TIME = '2020-01-01T00:00:00.000Z';
