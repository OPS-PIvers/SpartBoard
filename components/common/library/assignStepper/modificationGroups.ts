import type {
  ClassRoster,
  QuizQuestion,
  QuizSupport,
  StudentOverride,
} from '@/types';
import { toOverrideEditorQuestions } from '../toOverrideEditorQuestions';
import {
  modificationLevelFields,
  modificationLevelOf,
} from '@/functions/src/shared/quizModificationLevels';
import { translateHiddenOptionIdsToText } from '@/utils/quizHiddenOptions';
import type { ClassStudentRow } from '@/utils/studentTargetRef';
import type { OverrideEditorQuestion } from '../OverrideEditorRow';
import type { AssignClassesValue } from './assignClassesValue';
import {
  resolveStudentTargetRef,
  studentTargetRefKey,
} from '@/utils/studentTargetRef';

export type AnswerChoicesRule = 'all' | 'drop-one' | 'two';
export type TimeRule = 'standard' | 1.5 | 2 | 'unlimited';

export interface ModificationGroup {
  id: string;
  studentKeys: string[];
  answerChoices: AnswerChoicesRule;
  time: TimeRule;
  readAloud: boolean;
  speechToText: boolean;
  language?: string;
  supports?: QuizSupport[];
  modifiedQuestions?: boolean;
  modificationLevel?: 2;
  questionIds?: string[];
  printed?: boolean;
  anyBrowser?: boolean;
  carried?: CarriedRules;
}

const CARRIED_FIELDS = [
  'blockCopyPaste',
  'tabWarningThreshold',
  'tabAwayLimit',
  'rubricOverrideByQuestion',
  'spellingHelp',
] as const satisfies readonly (keyof StudentOverride)[];

export type CarriedRules = Pick<
  StudentOverride,
  (typeof CARRIED_FIELDS)[number]
>;

export const MAX_SUPPORTS = 5;

let groupSeq = 0;
export const newModificationGroup = (): ModificationGroup => ({
  id: `group-${Date.now().toString(36)}-${(groupSeq += 1)}`,
  studentKeys: [],
  answerChoices: 'all',
  time: 'standard',
  readAloud: false,
  speechToText: false,
});

const TIME_FROM_STANDING: Record<string, TimeRule> = {
  '1.5': 1.5,
  '2': 2,
  unlimited: 'unlimited',
};

export function groupFromStanding(
  standing: StudentOverride,
  studentKeys: string[]
): ModificationGroup {
  const carried: CarriedRules = {};
  for (const field of CARRIED_FIELDS)
    if (standing[field] !== undefined)
      Object.assign(carried, { [field]: standing[field] });
  return {
    ...newModificationGroup(),
    studentKeys,
    answerChoices: standingAnswerChoicesRule(standing),
    time:
      standing.timeMultiplier === undefined
        ? 'standard'
        : (TIME_FROM_STANDING[String(standing.timeMultiplier)] ?? 'standard'),
    readAloud: standing.readAloud === true,
    speechToText: standing.speechToText === true,
    ...(standing.language ? { language: standing.language } : {}),
    ...(standing.supports?.length
      ? { supports: standing.supports.slice(0, MAX_SUPPORTS) }
      : {}),
    ...modificationLevelFields(modificationLevelOf(standing)),
    ...(standing.questionIds?.length
      ? { questionIds: [...standing.questionIds] }
      : {}),
    ...(standing.skipSchoolProfile === true ? { anyBrowser: true } : {}),
    ...(Object.keys(carried).length > 0 ? { carried } : {}),
  };
}

const sortedJson = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v as Record<string, unknown>).sort(([a], [b]) =>
            a.localeCompare(b)
          )
        )
      : v
  );

export function standingGroupsFor(
  rows: ClassStudentRow[],
  seeded: ReadonlySet<string>
): ModificationGroup[] {
  const buckets = new Map<
    string,
    { standing: StudentOverride; keys: string[] }
  >();
  for (const row of rows) {
    if (!row.defaultOverride || seeded.has(row.key)) continue;
    const id = sortedJson(row.defaultOverride);
    const bucket = buckets.get(id);
    if (bucket) bucket.keys.push(row.key);
    else buckets.set(id, { standing: row.defaultOverride, keys: [row.key] });
  }
  return [...buckets.values()].map((b) =>
    groupFromStanding(b.standing, b.keys)
  );
}

export const isBlankGroup = (g: ModificationGroup): boolean =>
  g.studentKeys.length === 0 &&
  g.answerChoices === 'all' &&
  g.time === 'standard' &&
  !g.readAloud &&
  !g.speechToText &&
  !g.language &&
  !g.supports?.length &&
  !g.modifiedQuestions &&
  !g.questionIds?.length &&
  !g.printed &&
  !g.anyBrowser &&
  !g.carried;

export function withStandingGroups(
  groups: ModificationGroup[],
  rows: ClassStudentRow[],
  seeded: ReadonlySet<string>
): ModificationGroup[] {
  const added = standingGroupsFor(rows, seeded);
  if (added.length === 0) return groups;
  const onlyStartingGroup = groups.length === 1 && isBlankGroup(groups[0]);
  return onlyStartingGroup ? added : [...groups, ...added];
}

export type StandingByKey = ReadonlyMap<string, StudentOverride | undefined>;

export const standingByKey = (rows: ClassStudentRow[]): StandingByKey =>
  new Map(rows.map((row) => [row.key, row.defaultOverride]));

export function withChangedStanding(
  groups: ModificationGroup[],
  rows: ClassStudentRow[],
  before: StandingByKey
): ModificationGroup[] {
  const shown = overridesFromGroups(groups, rows, new Set());
  const asPreset = (standing: StudentOverride | undefined, key: string) =>
    sortedJson(
      standing
        ? overrideForGroup(groupFromStanding(standing, [key]), undefined)
        : {}
    );
  const changed = rows.filter(
    ({ key, defaultOverride }) =>
      before.has(key) &&
      sortedJson(before.get(key)) !== sortedJson(defaultOverride) &&
      sortedJson(shown[key] ?? {}) === asPreset(before.get(key), key)
  );
  if (changed.length === 0) return groups;
  const moved = new Set(changed.map((row) => row.key));
  const kept = groups
    .map((g) => ({
      ...g,
      studentKeys: g.studentKeys.filter((k) => !moved.has(k)),
    }))
    .filter(
      (g, i) => g.studentKeys.length > 0 || groups[i].studentKeys.length === 0
    );
  const next = withStandingGroups(kept, changed, new Set());
  return next.length > 0 ? next : [newModificationGroup()];
}

export const standingDriveFileIds = (rows: ClassStudentRow[]): Set<string> =>
  new Set(
    rows.flatMap((row) =>
      (row.defaultOverride?.supports ?? []).flatMap((s) =>
        s.kind === 'drive' ? [s.fileId] : []
      )
    )
  );

export function rowsInClasses(
  rows: ClassStudentRow[],
  classes: AssignClassesValue,
  rosters: ClassRoster[]
): ClassStudentRow[] {
  const sent = new Set<string>();
  for (const roster of rosters) {
    if (!classes.classIds.includes(roster.id)) continue;
    const picked = classes.studentsByClass[roster.id];
    if (picked && picked.length > 0) {
      for (const ref of picked) sent.add(studentTargetRefKey(ref));
      continue;
    }
    for (const student of roster.students) {
      const ref = resolveStudentTargetRef(student, roster);
      if (ref) sent.add(studentTargetRefKey(ref));
    }
  }
  return rows.filter((row) => sent.has(row.key));
}

const hashIndex = (seed: string, size: number): number => {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1)
    h = (h * 31 + seed.charCodeAt(i)) | 0;
  return Math.abs(h) % size;
};

export function randomQuestionPick(
  questions: readonly { id: string }[],
  count: number,
  random: () => number = Math.random
): string[] {
  const ids = questions.map((q) => q.id);
  for (let i = ids.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  const keep = new Set(ids.slice(0, Math.max(1, count)));
  return questions.filter((q) => keep.has(q.id)).map((q) => q.id);
}

export function hiddenOptionIdsForRule(
  questions: OverrideEditorQuestion[],
  rule: AnswerChoicesRule
): Record<string, string[]> | undefined {
  if (rule === 'all') return undefined;
  const out: Record<string, string[]> = {};
  for (const q of questions) {
    const wrong = (q.options ?? []).filter((o) => !o.isCorrect);
    if (wrong.length < 2) continue;
    const pick = hashIndex(q.id, wrong.length);
    out[q.id] =
      rule === 'drop-one'
        ? [wrong[pick].id]
        : wrong.filter((_, i) => i !== pick).map((o) => o.id);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export const standingAnswerChoicesRule = (
  standing: StudentOverride | undefined
): AnswerChoicesRule =>
  standing?.answerChoices === 3
    ? 'drop-one'
    : standing?.answerChoices === 2
      ? 'two'
      : 'all';

export function withQuizAnswerChoices(
  overridesByKey: Record<string, StudentOverride>,
  questions: QuizQuestion[]
): Record<string, StudentOverride> {
  const needed = Object.values(overridesByKey).some(
    (o) => !!o.answerChoices && !o.hiddenOptionIdsByQuestion
  );
  if (!needed || !Array.isArray(questions)) return overridesByKey;
  const editorQuestions = toOverrideEditorQuestions({ questions });
  const pending: Record<string, StudentOverride> = {};
  for (const [key, o] of Object.entries(overridesByKey)) {
    const rule = standingAnswerChoicesRule(o);
    if (rule === 'all' || o.hiddenOptionIdsByQuestion) continue;
    const hidden = hiddenOptionIdsForRule(editorQuestions, rule);
    if (hidden) pending[key] = { ...o, hiddenOptionIdsByQuestion: hidden };
  }
  if (Object.keys(pending).length === 0) return overridesByKey;
  return {
    ...overridesByKey,
    ...translateHiddenOptionIdsToText(questions, pending).overridesByKey,
  };
}

const CHOICE_RANK: Record<AnswerChoicesRule, number> = {
  all: 0,
  'drop-one': 1,
  two: 2,
};

const TIME_RANK = { 1.5: 1, 2: 2, unlimited: 3 } as const;

const moreTime = (
  standing: StudentOverride['timeMultiplier'],
  rule: Exclude<TimeRule, 'standard'>
): Exclude<TimeRule, 'standard'> =>
  standing && TIME_RANK[standing] > TIME_RANK[rule] ? standing : rule;

export function overrideForGroup(
  group: ModificationGroup,
  standing: StudentOverride | undefined,
  questions?: OverrideEditorQuestion[]
): StudentOverride {
  const next: StudentOverride = { ...(standing ?? {}) };
  if (group.time !== 'standard')
    next.timeMultiplier = moreTime(standing?.timeMultiplier, group.time);
  const standingRule = standingAnswerChoicesRule(standing);
  const rule =
    CHOICE_RANK[group.answerChoices] >= CHOICE_RANK[standingRule]
      ? group.answerChoices
      : standingRule;
  if (questions) {
    const hidden = hiddenOptionIdsForRule(questions, rule);
    if (hidden) next.hiddenOptionIdsByQuestion = hidden;
  } else if (rule !== 'all') {
    next.answerChoices = rule === 'drop-one' ? 3 : 2;
  }
  if (group.readAloud) next.readAloud = true;
  if (group.speechToText) next.speechToText = true;
  if (group.language) next.language = group.language;
  if (group.supports?.length) {
    const merged = [...(standing?.supports ?? [])];
    for (const s of group.supports)
      if (!merged.some((m) => JSON.stringify(m) === JSON.stringify(s)))
        merged.push(s);
    next.supports = merged.slice(0, MAX_SUPPORTS);
  }
  Object.assign(next, modificationLevelFields(modificationLevelOf(group)));
  if (group.questionIds?.length) next.questionIds = [...group.questionIds];
  if (group.printed) next.onPaper = true;
  if (group.anyBrowser) next.skipSchoolProfile = true;
  if (group.carried) Object.assign(next, group.carried);
  return next;
}

export function overridesFromGroups(
  groups: ModificationGroup[],
  rows: ClassStudentRow[],
  seeded: ReadonlySet<string>
): Record<string, StudentOverride> {
  const rowByKey = new Map(rows.map((row) => [row.key, row] as const));
  const out: Record<string, StudentOverride> = {};
  for (const group of groups) {
    for (const key of group.studentKeys) {
      if (!rowByKey.has(key)) continue;
      out[key] = overrideForGroup(group, undefined);
    }
  }
  for (const row of rows)
    if (row.defaultOverride && seeded.has(row.key) && !(row.key in out))
      out[row.key] = {};
  return out;
}

export interface PrintedGroupPick {
  group: ModificationGroup;
  number: number;
  students: { rosterId: string; studentId: string }[];
  single?: true;
  blank?: true;
  hiddenChoices?: Record<string, string[]>;
  questionIds?: string[];
}

export function printedGroupPicks(
  groups: ModificationGroup[],
  rows: ClassStudentRow[]
): PrintedGroupPick[] {
  const rowByKey = new Map(rows.map((row) => [row.key, row] as const));
  return groups.flatMap((group, i) => {
    if (!group.printed) return [];
    const students = group.studentKeys.flatMap((key) => {
      const row = rowByKey.get(key);
      return row ? [{ rosterId: row.rosterId, studentId: row.studentId }] : [];
    });
    return students.length > 0 ? [{ group, number: i + 1, students }] : [];
  });
}

export function withGroupStudents(
  groups: ModificationGroup[],
  groupId: string,
  studentKeys: string[]
): ModificationGroup[] {
  const picked = new Set(studentKeys);
  return groups.map((g) =>
    g.id === groupId
      ? { ...g, studentKeys }
      : { ...g, studentKeys: g.studentKeys.filter((k) => !picked.has(k)) }
  );
}

export function groupRuleLabels(
  group: ModificationGroup,
  languageLabel?: (code: string) => string
): string[] {
  const parts: string[] = [];
  if (group.time === 'unlimited') parts.push('no time limit');
  else if (group.time !== 'standard') parts.push(`${group.time}x time`);
  if (group.answerChoices === 'drop-one') parts.push('1 wrong answer removed');
  if (group.answerChoices === 'two') parts.push('2 answer choices');
  if (group.modifiedQuestions)
    parts.push(
      modificationLevelOf(group) === 2
        ? 'modified: Level 2'
        : 'modified questions'
    );
  const fewer = group.questionIds?.length ?? 0;
  if (fewer > 0) parts.push(fewer === 1 ? '1 question' : `${fewer} questions`);
  if (group.readAloud) parts.push('read aloud');
  if (group.speechToText) parts.push('speech to text');
  if (group.language)
    parts.push(languageLabel ? languageLabel(group.language) : group.language);
  const supports = group.supports?.length ?? 0;
  if (supports > 0)
    parts.push(supports === 1 ? '1 support' : `${supports} supports`);
  if (group.printed) parts.push('printed version');
  if (group.anyBrowser) parts.push('any browser');
  return parts;
}

const studentsLabel = (n: number) => (n === 1 ? '1 student' : `${n} students`);

export function formatModificationGroupsValue(
  groups: ModificationGroup[],
  inScopeKeys: Set<string>,
  languageLabel?: (code: string) => string
): string {
  const active = groups
    .map((g) => ({
      ...g,
      studentKeys: g.studentKeys.filter((k) => inScopeKeys.has(k)),
    }))
    .filter((g) => g.studentKeys.length > 0);
  if (active.length === 0) return 'None';
  const total = active.reduce((n, g) => n + g.studentKeys.length, 0);
  if (active.length > 1)
    return `${studentsLabel(total)} in ${active.length} groups`;
  const rules = groupRuleLabels(active[0], languageLabel);
  return rules.length > 0
    ? `${studentsLabel(total)}: ${rules.join(', ')}`
    : studentsLabel(total);
}

const KEPT_ON_EDIT = [
  'rubricOverrideByQuestion',
  'spellingHelp',
  'openAt',
  'closeAt',
  'onPaper',
] as const satisfies readonly (keyof StudentOverride)[];

export function groupRulesOf(
  saved: StudentOverride | undefined
): StudentOverride | undefined {
  if (!saved) return undefined;
  const rules: StudentOverride = { ...saved };
  for (const field of KEPT_ON_EDIT) delete rules[field];
  delete rules.hiddenOptionIdsByQuestion;
  return Object.keys(rules).length > 0 ? rules : undefined;
}

export function editedOverrides(
  saved: Record<string, StudentOverride>,
  baseline: Record<string, StudentOverride>,
  next: Record<string, StudentOverride>
): Record<string, StudentOverride> {
  const out: Record<string, StudentOverride> = { ...saved };
  for (const key of new Set([...Object.keys(baseline), ...Object.keys(next)])) {
    const now = next[key];
    if (sortedJson(baseline[key]) === sortedJson(now)) continue;
    const before = saved[key];
    const merged: StudentOverride = {};
    for (const field of KEPT_ON_EDIT)
      if (before?.[field] !== undefined)
        Object.assign(merged, { [field]: before[field] });
    if (
      before?.hiddenOptionIdsByQuestion &&
      !before.answerChoices &&
      !now?.answerChoices
    )
      merged.hiddenOptionIdsByQuestion = before.hiddenOptionIdsByQuestion;
    Object.assign(merged, now ?? {});
    if (Object.keys(merged).length > 0) out[key] = merged;
    else delete out[key];
  }
  return out;
}

export type ModificationLevelChoice = 'off' | '1' | '2';

export const MODIFICATION_LEVEL_OPTIONS: {
  value: ModificationLevelChoice;
  label: string;
}[] = [
  { value: 'off', label: 'Off' },
  { value: '1', label: 'Level 1' },
  { value: '2', label: 'Level 2' },
];

export const levelChoiceOf = (
  rules: Parameters<typeof modificationLevelOf>[0]
): ModificationLevelChoice => {
  const level = modificationLevelOf(rules);
  return level === 0 ? 'off' : level === 2 ? '2' : '1';
};
