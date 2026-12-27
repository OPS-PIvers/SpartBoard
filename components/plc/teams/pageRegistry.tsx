import {
  BarChart3,
  ClipboardList,
  FileText,
  LayoutDashboard,
  Megaphone,
  Library,
  Users2,
} from 'lucide-react';
import { TeamLandingPage } from './landing/TeamLandingPage';
import DataOverviewPage from './data/DataOverviewPage';
import UpdatesPage from './updates/UpdatesPage';
import BuildingHubPage from './building/BuildingHubPage';
import ProgramHubPage from './mentoring/ProgramHubPage';
import WorkspacePage from './mentoring/WorkspacePage';
import TeamNotesDocsPage from './notes/TeamNotesDocsPage';
import DepartmentHubPage from './department/DepartmentHubPage';
import './mentoringBridge';
import {
  TeamAssessmentsPage,
  TeamResourcesPage,
} from './pages/ExistingTeamPages';
import type { TeamPageRegistry } from './types';

export const TEAM_PAGE_REGISTRY: TeamPageRegistry = {
  dataOverview: { icon: BarChart3, Component: DataOverviewPage },
  hub: {
    icon: LayoutDashboard,
    Component: TeamLandingPage,
    byType: { building: BuildingHubPage, department: DepartmentHubPage },
  },
  programHub: { icon: LayoutDashboard, Component: ProgramHubPage },
  assessments: { icon: ClipboardList, Component: TeamAssessmentsPage },
  docs: { icon: FileText, Component: TeamNotesDocsPage, fullBleed: true },
  resources: { icon: Library, Component: TeamResourcesPage },
  updates: { icon: Megaphone, Component: UpdatesPage },
  workspace: { icon: Users2, Component: WorkspacePage },
};
