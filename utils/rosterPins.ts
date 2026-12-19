import { Student } from '@/types';
import { quizPinKeySegment } from '@/utils/quizResponseKey';

const LINKED_PIN_DIGITS = 6;

export const LEGACY_FORMER_PINS_AT = Date.UTC(2026, 10, 15);

const needsNewLinkedPin = (s: Student): boolean =>
  !!s.classLinkSourcedId &&
  !!s.pin &&
  s.pin.replace(/[^a-z0-9]/gi, '').length < LINKED_PIN_DIGITS;

function randomLinkedPin(): string {
  const range = 10 ** LINKED_PIN_DIGITS;
  const limit = 2 ** 32 - (2 ** 32 % range);
  for (;;) {
    const [n] = crypto.getRandomValues(new Uint32Array(1));
    if (n < limit) return String(n % range).padStart(LINKED_PIN_DIGITS, '0');
  }
}

const withNewPin = (s: Student, pin: string): Student => ({
  ...s,
  pin,
  formerPins: [...new Set([...(s.formerPins ?? []), s.pin])],
  formerPinsAt: Date.now(),
});

export function assignPins(
  students: Student[],
  { randomForLinked = true }: { randomForLinked?: boolean } = {}
): Student[] {
  const replacing = (s: Student) => randomForLinked && needsNewLinkedPin(s);
  const used = new Set(
    students
      .flatMap((s) => [...(s.pin ? [s.pin] : []), ...(s.formerPins ?? [])])
      .map(quizPinKeySegment)
  );
  let next = 1;
  const takeNextAvailablePin = (): string => {
    let candidate = String(next).padStart(2, '0');
    while (used.has(quizPinKeySegment(candidate))) {
      next += 1;
      candidate = String(next).padStart(2, '0');
    }
    used.add(quizPinKeySegment(candidate));
    next += 1;
    return candidate;
  };
  const takeRandomPin = (): string => {
    for (let tries = 0; tries < 1000; tries++) {
      const candidate = randomLinkedPin();
      if (!used.has(quizPinKeySegment(candidate))) {
        used.add(quizPinKeySegment(candidate));
        return candidate;
      }
    }
    return takeNextAvailablePin();
  };

  return students.map((s) => {
    if (replacing(s)) return withNewPin(s, takeRandomPin());
    if (s.pin) return s;
    return {
      ...s,
      pin:
        s.classLinkSourcedId && randomForLinked
          ? takeRandomPin()
          : takeNextAvailablePin(),
    };
  });
}
