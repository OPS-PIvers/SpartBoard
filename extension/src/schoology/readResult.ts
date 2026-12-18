import { readableText } from '@/utils/quizDocumentImport/cartridgeHtml';
import type {
  ExtractedOption,
  ExtractedQuestion,
  ExtractedQuiz,
} from '@/utils/quizDocumentImport/types';

export interface SchoologyQuizSettings {
  shuffleQuestions?: boolean;
  timeLimitMinutes?: number;
  attempts?: number;
}

export interface SchoologyRead {
  quiz: ExtractedQuiz;
  imageUrls: string[];
  unsupported: number[];
  settings: SchoologyQuizSettings;
  folderPath?: string[];
}

export class SchoologyReadError extends Error {
  readonly transport: boolean;
  constructor(detail: string, transport = false) {
    super(`Couldn't read this quiz: ${detail}`);
    this.name = 'SchoologyReadError';
    this.transport = transport;
  }
}

export interface HtmlContent {
  text: string;
  imageUrls: string[];
}

export function htmlContent(html: string, origin?: string): HtmlContent {
  if (!/[<&]/.test(html)) return { text: html.trim(), imageUrls: [] };
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const imageUrls = Array.from(doc.getElementsByTagName('img'))
    .map((img) => {
      const src = img.getAttribute('src') ?? '';
      const lazy = img.getAttribute('data-src');
      return lazy && (!src || src.startsWith('data:')) ? lazy : src;
    })
    .filter(Boolean)
    .map((src) => absoluteUrl(src, origin));
  return { text: readableText(doc.body), imageUrls };
}

export function absoluteUrl(src: string, origin?: string): string {
  if (!origin) return src;
  try {
    return new URL(src, origin).toString();
  } catch {
    return src;
  }
}

export function partImages(
  parts: readonly HtmlContent[],
  where: string
): { imageUrls: string[]; warnings: string[] } {
  const imageUrls = parts.flatMap((p) => p.imageUrls);
  return {
    imageUrls,
    warnings:
      imageUrls.length > 0
        ? [`Images in the ${where} were added to the question.`]
        : [],
  };
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export const asOptions = (texts: readonly string[]): ExtractedOption[] =>
  texts.map((text, index) => ({ letter: LETTERS[index] ?? '', text }));

export function placeholderQuestion(
  number: number,
  content: HtmlContent,
  schoologyType: string,
  points?: number
): ExtractedQuestion {
  return {
    number,
    text: content.text,
    type: 'free-response',
    options: [],
    correctAnswer: '',
    imageIds: content.imageUrls,
    ...(points !== undefined ? { points } : {}),
    warnings: [
      `Schoology's "${schoologyType}" question has no match in SpartBoard, so it came in as a written question. Rebuild it or delete it.`,
    ],
  };
}

export function matchingKey(pairs: readonly (readonly [string, string])[]): {
  answer: string;
  warnings: string[];
} {
  const kept: string[] = [];
  const warnings: string[] = [];
  for (const [term, match] of pairs) {
    if (!term || !match) continue;
    if (/[:|]/.test(term) || match.includes('|')) {
      warnings.push(
        `The pair "${term}" contains a colon or a pipe, which this quiz uses to separate pairs, so it was left out. Add it in the editor.`
      );
      continue;
    }
    kept.push(`${term}:${match}`);
  }
  return { answer: kept.join('|'), warnings };
}

export const orderingKey = (items: readonly string[]): string =>
  items.map((item) => item.replace(/\|/g, '/').trim()).join('|');

export function finishRead(
  title: string,
  questions: ExtractedQuestion[],
  unsupported: number[],
  settings: SchoologyQuizSettings,
  warnings: string[] = []
): SchoologyRead {
  const imageUrls = [...new Set(questions.flatMap((q) => q.imageIds))];
  return {
    quiz: { title, questions, images: [], warnings },
    imageUrls,
    unsupported,
    settings,
  };
}
