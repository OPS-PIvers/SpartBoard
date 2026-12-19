import { iterateGraphemes } from '@/utils/graphemes';

export const clipText = (text: string, max: number): string => {
  if (text.length <= max) return text;
  let end = 0;
  for (const cluster of iterateGraphemes(text)) {
    if (end + cluster.length > max) break;
    end += cluster.length;
  }
  return text.slice(0, end);
};
