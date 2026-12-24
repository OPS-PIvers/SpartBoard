import React from 'react';
import { useExcludedStudentCount } from './excludedStudentCount';

export const ExcludedStudentCount: React.FC<{ assignment: unknown }> = ({
  assignment,
}) => {
  const count = useExcludedStudentCount(assignment);
  if (count === 0) return null;
  return (
    <span data-testid="excluded-student-count" className="font-semibold">
      {count === 1 ? '1 student skipped' : `${count} students skipped`}
    </span>
  );
};
