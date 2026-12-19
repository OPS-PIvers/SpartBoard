import React from 'react';
import type { ProjectsConfig } from '@/types';
import {
  ProjectsManager,
  type ProjectsLibrarySources,
} from '@/components/widgets/Projects/components/ProjectsManager';
import { useLibraryPageHost } from './useLibraryPageHost';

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
