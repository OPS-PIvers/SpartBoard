// Library page > Projects: the Projects widget's own library; a project opens as a page.
import React from 'react';
import type { ProjectsConfig } from '@/types';
import {
  ProjectsManager,
  type ProjectsLibrarySources,
} from '@/components/widgets/Projects/components/ProjectsManager';
import { useLibraryPageHost } from './useLibraryPageHost';

/** `sources` replaces the live library, for the dev page. */
export const ProjectsSection: React.FC<{
  sources?: ProjectsLibrarySources;
}> = ({ sources }) => {
  const host = useLibraryPageHost<ProjectsConfig, ProjectsLibrarySources>(
    {},
    sources
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col [container-type:size]">
      <ProjectsManager libraryPage={host} />
    </div>
  );
};
