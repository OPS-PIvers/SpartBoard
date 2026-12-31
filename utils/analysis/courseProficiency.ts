import {
  parseScale,
  withCourseProficiency,
  type ProficiencyScale,
  type CourseProficiency,
  type GradebookScaleChoice,
  type ProficiencyMethod,
} from '@/functions/src/shared/gradebookCore';

export interface CourseProficiencyValue {
  scale: GradebookScaleChoice;
  method: ProficiencyMethod;
  saved: boolean;
}

export function courseProficiencyFor(
  rosterId: string,
  saved: ReadonlyMap<string, CourseProficiency>,
  configForClass: (rosterId: string) => {
    body: { scale: GradebookScaleChoice; method: ProficiencyMethod };
  }
): CourseProficiencyValue {
  const own = saved.get(rosterId) ?? null;
  const { scale, method } = withCourseProficiency(
    configForClass(rosterId).body,
    own
  );
  return { scale, method, saved: own !== null };
}

export function courseRosterIds(
  rosterId: string,
  courses: readonly { name: string; rosterIds: string[] }[],
  eligible: ReadonlySet<string>
): { rosterIds: string[]; courseName: string | null } {
  const course = courses.find((c) => c.rosterIds.includes(rosterId)) ?? null;
  if (!course) return { rosterIds: [rosterId], courseName: null };
  return {
    rosterIds: [
      ...new Set([
        rosterId,
        ...course.rosterIds.filter((id) => eligible.has(id)),
      ]),
    ],
    courseName: course.name,
  };
}

export const buildAnalysisPath = (rosterId?: string): string =>
  rosterId ? `/analysis?class=${encodeURIComponent(rosterId)}` : '/analysis';

export function scaleForChoice(
  choice: GradebookScaleChoice,
  options: readonly { value: string; scale: ProficiencyScale | null }[],
  district: ProficiencyScale
): ProficiencyScale {
  if (choice.source === 'custom') return parseScale(choice.scale) ?? district;
  const key = choice.source === 'plc' ? `plc:${choice.plcId}` : 'district';
  return options.find((o) => o.value === key)?.scale ?? district;
}
