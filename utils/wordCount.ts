import { countWritingWords } from '@/functions/src/shared/writingResponseState';

export const countWords = (html: string): number => countWritingWords(html);

let lastHtml: string | null = null;
let lastCount = 0;

export const countWordsCached = (html: string): number => {
  if (html !== lastHtml) {
    lastCount = countWords(html);
    lastHtml = html;
  }
  return lastCount;
};
