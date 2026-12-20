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

export const mergeNames = (firsts: string, lasts: string): string[] => {
  const fList = firsts.split('\n');
  const lList = lasts.split('\n');
  const merged: string[] = [];

  const maxLength = Math.max(fList.length, lList.length);
  for (let i = 0; i < maxLength; i++) {
    const first = fList[i] ? fList[i].trim() : '';
    const last = lList[i] ? lList[i].trim() : '';
    if (first || last) {
      merged.push([first, last].filter(Boolean).join(' '));
    } else {
      merged.push('');
    }
  }
  return merged;
};

export const generateStudentsList = (
  firsts: string,
  lasts: string,
  existingStudents: Student[] = [],
  pins?: string
): Student[] => {
  const fList = firsts.split('\n');
  const lList = lasts.split('\n');
  const pList = pins?.split('\n');

  const parsed = fList
    .map((f, lineIndex) => {
      const first = f.trim();
      const last = lList[lineIndex] ? lList[lineIndex].trim() : '';
      return { first, last, lineIndex };
    })
    .filter((entry) => entry.first || entry.last);

  const byName = new Map<string, Student[]>();
  for (const s of existingStudents) {
    const key = `${s.firstName} ${s.lastName}`;
    const bucket = byName.get(key);
    if (bucket) bucket.push(s);
    else byName.set(key, [s]);
  }

  const matched = new Array<Student | undefined>(parsed.length).fill(undefined);
  const consumed = new Set<Student>();
  parsed.forEach((entry, idx) => {
    const key = `${entry.first} ${entry.last}`;
    const candidate = byName.get(key)?.shift();
    if (candidate) {
      matched[idx] = candidate;
      consumed.add(candidate);
    }
  });

  const leftoverExisting = existingStudents.filter((s) => !consumed.has(s));
  let leftoverCursor = 0;
  parsed.forEach((_entry, idx) => {
    if (matched[idx] !== undefined) return;
    matched[idx] = leftoverExisting[leftoverCursor];
    leftoverCursor++;
  });

  return parsed.map((entry, idx) => {
    const existing = matched[idx];
    const id = existing ? existing.id : crypto.randomUUID();
    const pin = pList
      ? (pList[entry.lineIndex]?.trim() ?? existing?.pin ?? '')
      : (existing?.pin ?? '');

    const student: Student = {
      id,
      firstName: entry.first,
      lastName: entry.last,
      pin,
    };
    if (existing?.formerPins && existing.formerPins.length > 0) {
      student.formerPins = existing.formerPins;
      if (existing.formerPinsAt) student.formerPinsAt = existing.formerPinsAt;
    }
    if (existing?.classLinkSourcedId !== undefined) {
      student.classLinkSourcedId = existing.classLinkSourcedId;
    }
    return student;
  });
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
