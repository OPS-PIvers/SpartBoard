export function multiAnswerCorrectOptions(correctAnswer: string): string[] {
  return (correctAnswer ?? '').split('|').filter((s) => s.trim().length > 0);
}

export function multiAnswerOptions(q: {
  correctAnswer: string;
  incorrectAnswers: string[];
}): string[] {
  return [
    ...multiAnswerCorrectOptions(q.correctAnswer),
    ...(q.incorrectAnswers ?? []).filter((s) => s && s.trim().length > 0),
  ];
}

export function parseMultiAnswer(answer: string): string[] {
  return (answer ?? '').split('|').filter((s) => s.length > 0);
}

export function encodeMultiAnswer(
  selected: Iterable<string>,
  displayOrder: readonly string[]
): string {
  const chosen = new Set(selected);
  return displayOrder.filter((o) => chosen.has(o)).join('|');
}

export interface MultiAnswerScore {
  fraction: number;
  exact: boolean;
  rightPicked: number;
  wrongPicked: number;
}

export function extraPickFraction(
  rightTotal: number,
  rightPicked: number,
  wrongPicked: number,
  wrongTotal: number
): number {
  if (rightTotal === 0) return 0;
  if (wrongTotal > 0 && rightPicked === rightTotal && wrongPicked >= wrongTotal)
    return 0;
  const extra = Math.max(0, rightPicked + wrongPicked - rightTotal);
  return Math.max(0, (rightPicked - extra) / rightTotal);
}

export function scoreMultiAnswer(
  correctAnswer: string,
  incorrectAnswers: readonly string[],
  studentAnswer: string,
  normalize: (s: string) => string,
  extraPicks = false
): MultiAnswerScore {
  const right = new Set(
    multiAnswerCorrectOptions(correctAnswer).map(normalize)
  );
  const wrongTotal = new Set(
    (incorrectAnswers ?? [])
      .map(normalize)
      .filter((s) => s.length > 0 && !right.has(s))
  ).size;
  const given = new Set(parseMultiAnswer(studentAnswer).map(normalize));
  given.delete('');
  let rightPicked = 0;
  let wrongPicked = 0;
  for (const g of given) {
    if (right.has(g)) rightPicked++;
    else wrongPicked++;
  }
  if (right.size === 0) {
    return { fraction: 0, exact: false, rightPicked, wrongPicked };
  }
  const exact = rightPicked === right.size && wrongPicked === 0;
  if (extraPicks) {
    const fraction = exact
      ? 1
      : extraPickFraction(right.size, rightPicked, wrongPicked, wrongTotal);
    return { fraction, exact, rightPicked, wrongPicked };
  }
  const wrongDenominator = Math.max(wrongTotal, wrongPicked);
  const penalty = wrongDenominator === 0 ? 0 : wrongPicked / wrongDenominator;
  const fraction = Math.max(0, rightPicked / right.size - penalty);
  return { fraction: exact ? 1 : fraction, exact, rightPicked, wrongPicked };
}
