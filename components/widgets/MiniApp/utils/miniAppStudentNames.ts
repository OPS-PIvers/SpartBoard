import {
  formatStudentName,
  type StudentName,
} from '@/hooks/useAssignmentPseudonyms';

export const unnamedStudentNames = (
  ids: string[],
  names: Map<string, StudentName>
): ((id: string) => string) => {
  const unnamed = new Map(
    ids
      .filter((id) => !formatStudentName(names.get(id)))
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
      .map((id, i) => [id, `Student ${i + 1}`])
  );
  return (id) =>
    formatStudentName(names.get(id)) || (unnamed.get(id) ?? 'Student');
};
