import type {
  AiCustomQuestion,
  AiLevelContent,
  AiLevelId,
  AiQuestion,
  AiQuestionPhase,
  AiResponsibleUseBuildingConfig,
  AiScalePresetId,
  AiTaskGroup,
  AiTerm,
} from '@/types';
import {
  AI_SCALE_PRESETS,
  DEFAULT_AI_QUESTION_PHASES,
  DEFAULT_AI_SCALE_PRESET,
  DEFAULT_AI_TASK_GROUPS,
  DEFAULT_AI_TERMS,
} from '@/config/aiResponsibleUseContent';

export interface ResolvedAiContent {
  preset: AiScalePresetId;
  levels: AiLevelContent[];
  showPolicyLine: boolean;
  taskGroups: AiTaskGroup[];
  terms: AiTerm[];
  questionPhases: AiQuestionPhase[];
}

const isPresetId = (value: unknown): value is AiScalePresetId =>
  value === 'ops-4' || value === 'oms-3';

const definedOnly = <T extends object>(patch: T): Partial<T> =>
  Object.fromEntries(
    Object.entries(patch).filter(([, v]) => v !== undefined)
  ) as Partial<T>;

export function resolveAiContent(
  building: AiResponsibleUseBuildingConfig | undefined
): ResolvedAiContent {
  const preset = isPresetId(building?.preset)
    ? building.preset
    : DEFAULT_AI_SCALE_PRESET;
  const levels = AI_SCALE_PRESETS[preset].levels.map((level) => {
    const override = building?.levelOverrides?.[level.id];
    return override
      ? { ...level, ...definedOnly(override), id: level.id }
      : level;
  });
  return {
    preset,
    levels,
    showPolicyLine: building?.showPolicyLine === true,
    taskGroups: building?.taskGroups?.length
      ? building.taskGroups
      : DEFAULT_AI_TASK_GROUPS,
    terms: building?.terms?.length ? building.terms : DEFAULT_AI_TERMS,
    questionPhases: building?.questionPhases?.length
      ? building.questionPhases
      : DEFAULT_AI_QUESTION_PHASES,
  };
}

export function findAiLevel(
  levels: AiLevelContent[],
  id: AiLevelId | null | undefined
): AiLevelContent | null {
  if (!id) return null;
  return levels.find((l) => l.id === id) ?? null;
}

export interface FlatAiQuestion extends AiQuestion {
  phase: AiQuestionPhase;
}

export function flattenAiQuestions(
  phases: AiQuestionPhase[],
  phaseId?: string | null
): FlatAiQuestion[] {
  return phases
    .filter((p) => !phaseId || p.id === phaseId)
    .flatMap((phase) => phase.questions.map((q) => ({ ...q, phase })));
}

export function pickRandomQuestionId(
  questions: FlatAiQuestion[],
  currentId: string | null | undefined,
  random: () => number = Math.random
): string | null {
  if (questions.length === 0) return null;
  const pool =
    questions.length > 1
      ? questions.filter((q) => q.id !== currentId)
      : questions;
  return pool[Math.floor(random() * pool.length)]?.id ?? null;
}

export function withCustomAiContent(
  content: ResolvedAiContent,
  customTerms: AiTerm[] = [],
  customQuestions: AiCustomQuestion[] = []
): ResolvedAiContent {
  const terms = customTerms.filter((t) => t.term?.trim());
  const questions = customQuestions.filter((q) => q.text?.trim());
  const phaseIds = new Set(content.questionPhases.map((p) => p.id));
  const phaseOf = (q: AiCustomQuestion) =>
    phaseIds.has(q.phaseId) ? q.phaseId : content.questionPhases[0]?.id;
  return {
    ...content,
    terms: [...content.terms, ...terms],
    questionPhases: content.questionPhases.map((phase) => ({
      ...phase,
      questions: [
        ...phase.questions,
        ...questions.filter((q) => phaseOf(q) === phase.id),
      ],
    })),
  };
}

export function nextAiQuestionId(
  questions: FlatAiQuestion[],
  currentId: string | null | undefined
): string | null {
  if (questions.length === 0) return null;
  const index = questions.findIndex((q) => q.id === currentId);
  return questions[(index + 1) % questions.length].id;
}

export const AI_ROTATE_DEFAULT_SEC = 60;

export const clampAiRotateSec = (value: number | undefined): number =>
  Number.isFinite(value)
    ? Math.min(600, Math.max(30, value as number))
    : AI_ROTATE_DEFAULT_SEC;

export type BoldSegment = { text: string; bold: boolean };

export function parseBoldSpans(text: string): BoldSegment[] {
  return text
    .split(/(\*\*[^*]+\*\*)/)
    .filter((part) => part.length > 0)
    .map((part) =>
      part.startsWith('**') && part.endsWith('**') && part.length > 4
        ? { text: part.slice(2, -2), bold: true }
        : { text: part, bold: false }
    );
}
