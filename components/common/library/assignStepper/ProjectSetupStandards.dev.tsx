// DEV-only: the Projects Set up groups dialog with its Standards field, for /assign-stepper-dev.

import React, { useState } from 'react';
import type { ClassRoster, ProjectDefinition } from '@/types';
import { ProjectSetupGroupsModal } from '@/components/widgets/Projects/components/ProjectSetupGroupsModal';

const PROJECT: ProjectDefinition = {
  id: 'dev-project',
  title: 'Ecosystem poster',
  steps: [{ id: 'step-1', title: 'Research' }],
  createdAt: 0,
  updatedAt: 0,
};

const ROSTERS = [
  {
    id: 'r1',
    name: 'Period 1',
    classlinkClassId: 'CL-1',
    students: [],
  },
] as unknown as ClassRoster[];

const Preview: React.FC = () => {
  const [open, setOpen] = useState(true);
  return open ? (
    <ProjectSetupGroupsModal
      isOpen
      project={PROJECT}
      rosters={ROSTERS}
      existingGroups={[]}
      pendingImport={null}
      onCommit={() => Promise.resolve({ groupsWritten: 6, membersResolved: 0 })}
      onClose={() => setOpen(false)}
    />
  ) : (
    <button // no-tour-anchor: dev-only mockup page, not on the teacher board
      type="button"
      onClick={() => setOpen(true)}
    >
      Open
    </button>
  );
};

const ProjectSetupStandardsDev = {
  title: 'Project set up groups',
  render: Preview,
};

export default ProjectSetupStandardsDev;
