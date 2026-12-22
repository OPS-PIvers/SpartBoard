import {
  QUIZ_ASSIGNMENT_POOL_CAP,
  type QuestionBankData,
  type QuestionBankMetadata,
  type QuestionTargetTag,
  type QuizBankSlot,
  type QuizData,
  type QuizOrderEntry,
  type QuizQuestion,
  type QuizSessionBankSlot,
  type QuizStimulus,
} from '@/types';
import { withoutPartFields } from '@/utils/quizPartEditing';

export type BankContent = Pick<
  QuestionBankData,
  'id' | 'title' | 'questions' | 'stimuli' | 'targets'
> & {
  syncOwnerUid?: string;
  districtItemId?: string;
};

export function bankSlotKey(
  slot: Pick<QuizBankSlot, 'bankId' | 'syncGroupId'>
): string {
  return slot.syncGroupId ?? slot.bankId;
}

export function mergeTargets(
  own: QuestionTargetTag[] | undefined,
  inherited: QuestionTargetTag[] | undefined
): QuestionTargetTag[] | undefined {
  const seen = new Set<string>();
  const out: QuestionTargetTag[] = [];
  for (const tag of [...(own ?? []), ...(inherited ?? [])]) {
    if (seen.has(tag.id)) continue;
    seen.add(tag.id);
    out.push({ ...tag });
  }
  return out.length > 0 ? out : undefined;
}

export function effectiveQuestionTargets(
  question: QuizQuestion,
  bank: Pick<BankContent, 'targets'>
): QuestionTargetTag[] {
  return mergeTargets(question.targets, bank.targets) ?? [];
}

export function bankTargetIndex(
  bank: Pick<BankContent, 'questions' | 'targets'>
): Pick<QuestionBankMetadata, 'targetIds' | 'targetCounts'> {
  const counts: Record<string, number> = {};
  for (const q of bank.questions) {
    for (const tag of effectiveQuestionTargets(q, bank)) {
      counts[tag.id] = (counts[tag.id] ?? 0) + 1;
    }
  }
  return { targetIds: Object.keys(counts).sort(), targetCounts: counts };
}

export function eligibleBankQuestions(
  bank: Pick<BankContent, 'questions' | 'targets'>,
  targetFilter?: string[],
  poolIds?: string[],
  dokFilter?: number[]
): QuizQuestion[] {
  const pool = poolIds && poolIds.length > 0 ? new Set(poolIds) : null;
  const inPool = pool ? bank.questions.filter((q) => pool.has(q.id)) : null;
  let questions = inPool ?? bank.questions;
  if (dokFilter && dokFilter.length > 0) {
    const levels = new Set(dokFilter);
    questions = questions.filter((q) => q.dok != null && levels.has(q.dok));
  }
  if (!targetFilter || targetFilter.length === 0) return questions;
  const wanted = new Set(targetFilter);
  return questions.filter((q) =>
    effectiveQuestionTargets(q, bank).some((t) => wanted.has(t.id))
  );
}

export const randomSlotPool = (slot: QuizBankSlot): string[] | undefined =>
  slot.mode === 'random' ? slot.questionIds : undefined;

export interface CopiedBankQuestions {
  questions: QuizQuestion[];
  stimuli: QuizStimulus[];
}

export function copyBankQuestions(
  bank: BankContent,
  questionIds: readonly string[],
  newId: () => string = () => crypto.randomUUID()
): CopiedBankQuestions {
  const wanted = new Set(questionIds);
  const stimulusIdMap = new Map<string, string>();
  const stimuli: QuizStimulus[] = [];
  const questions: QuizQuestion[] = [];
  for (const q of bank.questions) {
    if (!wanted.has(q.id)) continue;
    const copy: QuizQuestion = { ...withoutPartFields(q), id: newId() };
    const targets = mergeTargets(q.targets, bank.targets);
    if (targets) copy.targets = targets;
    else delete copy.targets;
    const remap = (ids: readonly string[]): string[] => {
      const mapped: string[] = [];
      for (const sid of ids) {
        const source = bank.stimuli?.find((s) => s.id === sid);
        if (!source) continue;
        let mappedId = stimulusIdMap.get(sid);
        if (!mappedId) {
          mappedId = newId();
          stimulusIdMap.set(sid, mappedId);
          stimuli.push({ ...source, id: mappedId });
        }
        mapped.push(mappedId);
      }
      return mapped;
    };
    if (q.modifiedLevel2?.stimulusIds?.length) {
      const mapped = remap(q.modifiedLevel2.stimulusIds);
      const { stimulusIds: _ids, ...level2 } = q.modifiedLevel2;
      copy.modifiedLevel2 = mapped.length
        ? { ...level2, stimulusIds: mapped }
        : level2;
    }
    for (const key of ['stimulusIds', 'modifiedStimulusIds'] as const) {
      const ids = q[key];
      if (!ids || ids.length === 0) continue;
      const mapped = remap(ids);
      if (mapped.length > 0) copy[key] = mapped;
      else delete copy[key];
    }
    if (q.passageRef) {
      const [mapped] = remap([q.passageRef.stimulusId]);
      if (mapped) copy.passageRef = { ...q.passageRef, stimulusId: mapped };
      else delete copy.passageRef;
    }
    questions.push(copy);
  }
  return { questions, stimuli };
}

export function randomBankSlots(
  quiz: Pick<QuizData, 'bankSlots'>
): QuizBankSlot[] {
  return (quiz.bankSlots ?? []).filter((s) => s.mode === 'random');
}

export function quizHasBankSlots(quiz: Pick<QuizData, 'bankSlots'>): boolean {
  return randomBankSlots(quiz).length > 0;
}

export function quizOrder(
  quiz: Pick<QuizData, 'questions' | 'bankSlots' | 'order'> &
    Partial<Pick<QuizData, 'sections'>>
): QuizOrderEntry[] {
  const questionIds = new Set(quiz.questions.map((q) => q.id));
  const slotIds = new Set(randomBankSlots(quiz).map((s) => s.id));
  const sectionIds = new Set((quiz.sections ?? []).map((s) => s.id));
  const seen = new Set<string>();
  const out: QuizOrderEntry[] = [];
  for (const entry of quiz.order ?? []) {
    const known =
      entry.kind === 'question'
        ? questionIds.has(entry.id)
        : entry.kind === 'section'
          ? sectionIds.has(entry.id)
          : slotIds.has(entry.id);
    const key = `${entry.kind}:${entry.id}`;
    if (!known || seen.has(key)) continue;
    seen.add(key);
    out.push({ kind: entry.kind, id: entry.id });
  }
  for (const q of quiz.questions) {
    if (!seen.has(`question:${q.id}`)) out.push({ kind: 'question', id: q.id });
  }
  for (const s of randomBankSlots(quiz)) {
    if (!seen.has(`slot:${s.id}`)) out.push({ kind: 'slot', id: s.id });
  }
  return out;
}

export function quizMaxPointsWithSlots(
  quiz: Pick<QuizData, 'questions' | 'bankSlots'>
): number {
  let total = 0;
  for (const q of quiz.questions) total += q.points ?? 1;
  for (const s of randomBankSlots(quiz))
    total += (s.count ?? 0) * (s.points ?? 1);
  return total;
}

export interface BankSlotProblem {
  slotId: string;
  bankTitle: string;
  message: string;
}

export function validateBankSlots(
  quiz: Pick<QuizData, 'questions' | 'bankSlots'>,
  banks: ReadonlyMap<string, BankContent>
): BankSlotProblem[] {
  const problems: BankSlotProblem[] = [];
  let poolTotal = quiz.questions.length;
  for (const slot of randomBankSlots(quiz)) {
    const bank = banks.get(bankSlotKey(slot));
    const count = slot.count ?? 0;
    if (!bank) {
      problems.push({
        slotId: slot.id,
        bankTitle: slot.bankTitle,
        message: `"${slot.bankTitle}" could not be loaded. Re-add the slot from a bank you still have access to.`,
      });
      continue;
    }
    if (count < 1) {
      problems.push({
        slotId: slot.id,
        bankTitle: slot.bankTitle,
        message: `"${slot.bankTitle}" draws 0 questions. Set how many to draw or remove the slot.`,
      });
      continue;
    }
    const eligible = eligibleBankQuestions(
      bank,
      slot.targetFilter,
      randomSlotPool(slot),
      slot.dokFilter
    ).length;
    if (eligible < count) {
      const filtered =
        (slot.targetFilter?.length ?? 0) > 0 ||
        (slot.dokFilter?.length ?? 0) > 0;
      problems.push({
        slotId: slot.id,
        bankTitle: slot.bankTitle,
        message: filtered
          ? `"${slot.bankTitle}" has ${eligible} question${eligible === 1 ? '' : 's'} matching the ${slot.targetFilter?.length ? 'target' : 'DOK'} filter but the slot draws ${count}. Lower the count, widen the filter, or tag more questions.`
          : `"${slot.bankTitle}" has ${eligible} question${eligible === 1 ? '' : 's'} but the slot draws ${count}. Lower the count or add questions to the bank.`,
      });
    }
    poolTotal += eligible;
  }
  if (poolTotal > QUIZ_ASSIGNMENT_POOL_CAP) {
    problems.push({
      slotId: '',
      bankTitle: '',
      message: `This assignment would carry ${poolTotal} questions (fixed plus every eligible bank question). The limit is ${QUIZ_ASSIGNMENT_POOL_CAP}; narrow a slot's target filter or use a smaller bank.`,
    });
  }
  return problems;
}

export class BankSlotResolutionError extends Error {
  readonly problems: BankSlotProblem[];
  constructor(problems: BankSlotProblem[]) {
    super(problems.map((p) => p.message).join('\n'));
    this.name = 'BankSlotResolutionError';
    this.problems = problems;
  }
}

export interface ResolvedQuizAssignment {
  questions: QuizQuestion[];
  stimuli: QuizStimulus[];
  sessionSlots: QuizSessionBankSlot[];
  totalQuestions: number;
}

export function resolveQuizAssignment(
  quiz: Pick<QuizData, 'questions' | 'stimuli' | 'bankSlots' | 'order'>,
  banks: ReadonlyMap<string, BankContent>
): ResolvedQuizAssignment {
  const problems = validateBankSlots(quiz, banks);
  if (problems.length > 0) throw new BankSlotResolutionError(problems);

  const slotsById = new Map(randomBankSlots(quiz).map((s) => [s.id, s]));
  const questionsById = new Map(quiz.questions.map((q) => [q.id, q]));
  const questions: QuizQuestion[] = [];
  const stimuli: QuizStimulus[] = [...(quiz.stimuli ?? [])];
  const stimulusIds = new Set(stimuli.map((s) => s.id));
  const quizStimulusIds = new Set(stimulusIds);
  const sessionSlots: QuizSessionBankSlot[] = [];
  const usedIds = new Set<string>();
  let fixedSeen = 0;

  for (const entry of quizOrder(quiz)) {
    if (entry.kind === 'question') {
      const q = questionsById.get(entry.id);
      if (!q || usedIds.has(q.id)) continue;
      usedIds.add(q.id);
      questions.push(q);
      fixedSeen += 1;
      continue;
    }
    const slot = slotsById.get(entry.id);
    if (!slot) continue;
    const bank = banks.get(bankSlotKey(slot));
    if (!bank) continue;
    const points = slot.points ?? 1;
    const slotStimulusIds = (slot.stimulusIds ?? []).filter((sid) =>
      quizStimulusIds.has(sid)
    );
    const poolQuestionIds: string[] = [];
    for (const source of eligibleBankQuestions(
      bank,
      slot.targetFilter,
      randomSlotPool(slot),
      slot.dokFilter
    )) {
      if (usedIds.has(source.id)) continue;
      usedIds.add(source.id);
      const frozen: QuizQuestion = { ...withoutPartFields(source), points };
      const targets = mergeTargets(source.targets, bank.targets);
      if (targets) frozen.targets = targets;
      else delete frozen.targets;
      const keep = (ids: readonly string[]): string[] => {
        const kept: string[] = [];
        for (const sid of ids) {
          const stim = bank.stimuli?.find((s) => s.id === sid);
          if (!stim) continue;
          if (!stimulusIds.has(sid)) {
            stimulusIds.add(sid);
            stimuli.push({ ...stim });
          }
          kept.push(sid);
        }
        return kept;
      };
      for (const key of ['stimulusIds', 'modifiedStimulusIds'] as const) {
        const ids = source[key];
        if (!ids || ids.length === 0) continue;
        const kept = keep(ids);
        if (kept.length > 0) frozen[key] = kept;
        else delete frozen[key];
      }
      if (source.modifiedLevel2?.stimulusIds?.length) {
        const kept = keep(source.modifiedLevel2.stimulusIds);
        const { stimulusIds: _ids, ...level2 } = source.modifiedLevel2;
        frozen.modifiedLevel2 = kept.length
          ? { ...level2, stimulusIds: kept }
          : level2;
      }
      if (slotStimulusIds.length > 0) {
        const own = frozen.stimulusIds ?? [];
        frozen.stimulusIds = [
          ...slotStimulusIds.filter((sid) => !own.includes(sid)),
          ...own,
        ];
        const modified = frozen.modifiedStimulusIds;
        if (modified?.length)
          frozen.modifiedStimulusIds = [
            ...slotStimulusIds.filter((sid) => !modified.includes(sid)),
            ...modified,
          ];
        const level2 = frozen.modifiedLevel2?.stimulusIds;
        if (frozen.modifiedLevel2 && level2?.length)
          frozen.modifiedLevel2 = {
            ...frozen.modifiedLevel2,
            stimulusIds: [
              ...slotStimulusIds.filter((sid) => !level2.includes(sid)),
              ...level2,
            ],
          };
      }
      questions.push(frozen);
      poolQuestionIds.push(frozen.id);
    }
    sessionSlots.push({
      id: slot.id,
      count: slot.count ?? 0,
      points,
      poolQuestionIds,
      position: fixedSeen,
      ...(slot.dealing === 'balanced' ? { dealing: 'balanced' as const } : {}),
    });
  }

  const totalQuestions =
    fixedSeen + sessionSlots.reduce((sum, s) => sum + s.count, 0);
  return { questions, stimuli, sessionSlots, totalQuestions };
}

export function resolvedFromSession(
  questions: QuizQuestion[],
  stimuli: QuizStimulus[],
  sessionSlots: QuizSessionBankSlot[]
): ResolvedQuizAssignment {
  const pooled = new Set(sessionSlots.flatMap((s) => s.poolQuestionIds));
  return {
    questions,
    stimuli,
    sessionSlots,
    totalQuestions:
      questions.filter((q) => !pooled.has(q.id)).length +
      sessionSlots.reduce((sum, s) => sum + s.count, 0),
  };
}

function secureIndex(n: number): number {
  if (n <= 1) return 0;
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  let x: number;
  do {
    crypto.getRandomValues(buf);
    x = buf[0];
  } while (x >= limit);
  return x % n;
}

export type RandomIndex = (n: number) => number;

export function secureShuffle<T>(
  items: readonly T[],
  randomIndex: RandomIndex = secureIndex
): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function drawServedQuestionIds(
  publicQuestionIds: readonly string[],
  slots: readonly QuizSessionBankSlot[],
  randomIndex: RandomIndex = secureIndex,
  dealtBySlot?: ReadonlyMap<string, readonly string[]>
): string[] {
  const pooled = new Set(slots.flatMap((s) => s.poolQuestionIds));
  const fixed = publicQuestionIds.filter((id) => !pooled.has(id));
  const bySlotPosition = new Map<number, string[]>();
  for (const slot of slots) {
    const dealt = dealtBySlot?.get(slot.id);
    const drawn = dealt
      ? [...dealt]
      : secureShuffle(slot.poolQuestionIds, randomIndex).slice(0, slot.count);
    const at = Math.min(Math.max(slot.position, 0), fixed.length);
    bySlotPosition.set(at, [...(bySlotPosition.get(at) ?? []), ...drawn]);
  }
  const out: string[] = [];
  for (let i = 0; i <= fixed.length; i++) {
    const inserted = bySlotPosition.get(i);
    if (inserted) out.push(...inserted);
    if (i < fixed.length) out.push(fixed[i]);
  }
  return out;
}

export function orderServedQuestions<T extends { id: string }>(
  publicQuestions: readonly T[],
  servedIds: readonly string[]
): T[] {
  const byId = new Map(publicQuestions.map((q) => [q.id, q]));
  const out: T[] = [];
  for (const id of servedIds) {
    const q = byId.get(id);
    if (q) out.push(q);
  }
  return out;
}

export function quizServedQuestionCount(
  quiz: Pick<QuizData, 'questions' | 'bankSlots'>
): number {
  return randomBankSlots(quiz).reduce(
    (sum, slot) => sum + (slot.count ?? 0),
    quiz.questions.length
  );
}

export function sampleQuizDraw<
  T extends Pick<QuizData, 'questions' | 'stimuli' | 'bankSlots' | 'order'>,
>(
  quiz: T,
  banks: ReadonlyMap<string, BankContent>,
  randomIndex?: RandomIndex
): T {
  if (!quizHasBankSlots(quiz)) return quiz;
  const resolved = resolveQuizAssignment(quiz, banks);
  const servedIds = drawServedQuestionIds(
    resolved.questions.map((q) => q.id),
    resolved.sessionSlots,
    randomIndex
  );
  return {
    ...quiz,
    questions: orderServedQuestions(resolved.questions, servedIds),
    stimuli: resolved.stimuli,
    bankSlots: undefined,
    order: undefined,
  };
}

export function isValidDraw(
  publicQuestionIds: readonly string[],
  slots: readonly QuizSessionBankSlot[],
  servedIds: readonly string[]
): boolean {
  const pooled = new Set(slots.flatMap((s) => s.poolQuestionIds));
  const fixed = publicQuestionIds.filter((id) => !pooled.has(id));
  const served = new Set(servedIds);
  if (served.size !== servedIds.length) return false;
  if (!fixed.every((id) => served.has(id))) return false;
  let expected = fixed.length;
  for (const slot of slots) {
    const pool = new Set(slot.poolQuestionIds);
    const hits = servedIds.filter((id) => pool.has(id)).length;
    if (hits !== slot.count) return false;
    expected += slot.count;
  }
  return servedIds.length === expected;
}

export function describeBankSlot(
  slot: QuizBankSlot,
  eligibleCount: number | null
): string {
  const parts = [
    `${slot.dealing === 'balanced' ? 'Even split' : 'Random'} · ${slot.count ?? 0}`,
  ];
  if (eligibleCount != null) parts[0] += ` of ${eligibleCount}`;
  if (slot.targetFilter && slot.targetFilter.length > 0) {
    parts.push(
      `${slot.targetFilter.length} target${slot.targetFilter.length === 1 ? '' : 's'}`
    );
  }
  if (slot.dokFilter && slot.dokFilter.length > 0)
    parts.push(`DOK ${slot.dokFilter.join(', ')}`);
  const pts = slot.points ?? 1;
  parts.push(`${pts} pt${pts === 1 ? '' : 's'}`);
  return parts.join(' · ');
}

export const bankLoadErrorMessage = (err: unknown): string =>
  err instanceof BankSlotResolutionError
    ? err.problems.map((p) => p.message).join(' ')
    : 'Could not load the question banks for this quiz.';
