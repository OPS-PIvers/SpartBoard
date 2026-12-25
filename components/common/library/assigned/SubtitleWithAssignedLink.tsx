import React from 'react';
import { AssignedRowLink, type AssignedLink } from './AssignedRowLink';

export const SubtitleWithAssignedLink: React.FC<{
  link: AssignedLink | undefined;
  children: React.ReactElement;
}> = ({ link, children }) =>
  link ? (
    <span className="flex min-w-0 items-center gap-2">
      {children}
      <AssignedRowLink link={link} />
    </span>
  ) : (
    children
  );
