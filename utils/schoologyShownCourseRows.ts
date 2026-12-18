import type { ToolColumnSectionInfo } from '@/utils/schoologyToolColumns';

export const shownCourseRows = (
  sections: ToolColumnSectionInfo[],
  weightingOff: ReadonlySet<string>
): { s: ToolColumnSectionInfo; courseKey: string }[] =>
  sections
    .filter((s) => s.needsCategory || weightingOff.has(s.contextId))
    .map((s, i) => ({ s, courseKey: `row-${i + 1}` }));
