import { createContext, useContext } from 'react';
import type { PlcSectionId } from '@/components/plc/sections';
import type { ResolvedTeamLayout } from '@/utils/teamLayout';

export interface TeamNav {
  navigate: (section: PlcSectionId) => void;
  openDoc: (docId: string) => void;
  close: () => void;
  openLayoutEditor: () => void;
  assessmentId: string | null;
  docId: string | null;
  meetingId: string | null;
  section?: PlcSectionId;
  layout: ResolvedTeamLayout | null;
}

const NOOP_NAV: TeamNav = {
  navigate: () => undefined,
  openDoc: () => undefined,
  close: () => undefined,
  openLayoutEditor: () => undefined,
  assessmentId: null,
  docId: null,
  meetingId: null,
  layout: null,
};

export const TeamNavContext = createContext<TeamNav>(NOOP_NAV);

export function useTeamNav(): TeamNav {
  return useContext(TeamNavContext);
}
