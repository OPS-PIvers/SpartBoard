import React from 'react';

import { Plc } from '@/types';
import type { PlcSectionId } from './sections';
import { TeamDashboard } from './teams/shell/TeamDashboard';

interface PlcDashboardProps {
  plc: Plc;
  activeSection: PlcSectionId;
  meetingId?: string | null;
  assessmentId?: string | null;
  docId?: string | null;
  onClose: () => void;
}

export const PlcDashboard: React.FC<PlcDashboardProps> = ({
  plc,
  activeSection,
  meetingId = null,
  assessmentId = null,
  docId = null,
  onClose,
}) => (
  <TeamDashboard
    plc={plc}
    activeSection={activeSection}
    meetingId={meetingId}
    assessmentId={assessmentId}
    docId={docId}
    onClose={onClose}
  />
);
