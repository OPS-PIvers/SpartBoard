import React, { useContext } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import { excludedStudentCount } from './excludedStudentCount';

export const ExcludedStudentCount: React.FC<{ assignment: unknown }> = ({
  assignment,
}) => {
  const enabled =
    useContext(AuthContext)?.canAccessFeature?.('excluded-student-count') ===
    true;
  const count = excludedStudentCount(assignment);
  if (!enabled || count === 0) return null;
  return (
    <span data-testid="excluded-student-count" className="font-semibold">
      {count === 1 ? '1 student skipped' : `${count} students skipped`}
    </span>
  );
};
