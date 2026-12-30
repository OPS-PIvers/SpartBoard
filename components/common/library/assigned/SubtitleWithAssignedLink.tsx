import React from 'react';
import { AssignedRowLink, type AssignedLink } from './AssignedRowLink';

export const SubtitleWithAssignedLink: React.FC<{
  link: AssignedLink | undefined;
  children: React.ReactElement;
}> = ({ link, children }) =>
  link ? (
    <span className="flex min-w-0 items-center gap-2">
      <span className="min-w-0 truncate">{children}</span>
      <span className="flex max-w-[60%] shrink-0">
        <AssignedRowLink link={link} />
      </span>
    </span>
  ) : (
    children
  );
