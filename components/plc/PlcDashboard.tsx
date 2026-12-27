import React from 'react';
import {
  TeamDashboard,
  type TeamDashboardProps,
} from './teams/shell/TeamDashboard';

interface PlcDashboardProps extends Pick<
  TeamDashboardProps,
  'plc' | 'activeSection' | 'onClose'
> {
  meetingId?: string | null;
  assessmentId?: string | null;
  docId?: string | null;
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
