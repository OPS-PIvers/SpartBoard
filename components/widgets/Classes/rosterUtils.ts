import { Student } from '@/types';
import { quizPinKeySegment } from '@/utils/quizResponseKey';

export const splitNames = (
  fullNames: string
): { firsts: string[]; lasts: string[] } => {
  const lines = fullNames.split('\n');
  const newFirsts: string[] = [];
  const newLasts: string[] = [];

  lines.forEach((line) => {
    const trimmed = line.trim();
    if (trimmed) {
      const lastSpaceIndex = trimmed.lastIndexOf(' ');
      if (lastSpaceIndex > 0) {
        newFirsts.push(trimmed.substring(0, lastSpaceIndex));
        newLasts.push(trimmed.substring(lastSpaceIndex + 1));
      } else {
        newFirsts.push(trimmed);
        newLasts.push('');
      }
    } else {
      newFirsts.push('');
      newLasts.push('');
    }
  });

  return { firsts: newFirsts, lasts: newLasts };
};

export const findDuplicatePins = (students: Student[]): Set<string> => {
  const seen = new Map<string, string[]>();
  for (const s of students) {
    if (s.pin) {
      const seat = quizPinKeySegment(s.pin);
      seen.set(seat, [...(seen.get(seat) ?? []), s.pin]);
    }
  }
  const dupes = new Set<string>();
  for (const pins of seen.values()) {
    if (pins.length > 1) pins.forEach((pin) => dupes.add(pin));
  }
  for (const s of students) {
    for (const pin of s.formerPins ?? []) {
      const seat = quizPinKeySegment(pin);
      if (s.pin && seat === quizPinKeySegment(s.pin)) continue;
      seen.get(seat)?.forEach((p) => dupes.add(p));
    }
  }
  return dupes;
};
