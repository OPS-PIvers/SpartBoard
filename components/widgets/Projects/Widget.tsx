import React, { useState } from 'react';
import { ClipboardList } from 'lucide-react';
import type {
  ProjectGroupImportEntry,
  ProjectsConfig,
  WidgetData,
} from '@/types';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { useStartingRosterId } from '@/components/common/useWidgetRoster';
import { useProjectLibrary } from '@/hooks/useProjectLibrary';
import { useProjectRun } from '@/hooks/useProjectRun';
import { useInSubShare } from '@/hooks/useShareContent';
import { WidgetLayout } from '@/components/widgets/WidgetLayout';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { ProjectsManager } from './components/ProjectsManager';
import { ProjectBoardView } from './components/ProjectBoardView';
import { ProjectSetupGroupsModal } from './components/ProjectSetupGroupsModal';
import { ProjectGrader } from './components/ProjectGrader';
import { ProjectGroupsManager } from './components/ProjectGroupsManager';
import { classNamesForEntries } from './projectSteps';
import { resolveBoardClassId, rosterForClass } from './boardHelpers';

const resolveView = (config: ProjectsConfig): 'manager' | 'board' =>
  config.view ?? (config.projectId ? 'board' : 'manager');

export const ProjectsWidget: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => {
  const config = widget.config as ProjectsConfig;
  const { updateWidget } = useDashboard();
  const inShare = useInSubShare();

  const [setupProjectId, setSetupProjectId] = useState<string | null>(null);
  const [groupsProjectId, setGroupsProjectId] = useState<string | null>(null);
  const [gradingProjectId, setGradingProjectId] = useState<string | null>(null);

  const update = (updates: Partial<ProjectsConfig>): void =>
    updateWidget(widget.id, { config: { ...config, ...updates } });

  if (inShare && !config.projectId) {
    return (
      <ScaledEmptyState
        icon={ClipboardList}
        title="No project"
        subtitle="This widget had no project open when it was shared."
      />
    );
  }

  const view = inShare ? 'board' : resolveView(config);
  const openBoard = (projectId: string, classId?: string): void =>
    updateWidget(
      widget.id,
      {
        config: {
          ...config,
          view: 'board',
          projectId,
          ...(classId ? { boardClassId: classId } : {}),
        },
      },
      { pickItem: true }
    );
  const openGroups = (projectId: string): void =>
    config.pendingImport
      ? setSetupProjectId(projectId)
      : setGroupsProjectId(projectId);

  return (
    <WidgetLayout
      padding="p-0"
      contentClassName="flex-1 min-h-0"
      content={
        <>
          {view === 'board' && config.projectId ? (
            <ProjectBoardView
              widget={widget}
              projectId={config.projectId}
              onBackToLibrary={() => update({ view: 'manager' })}
              onGrade={() => setGradingProjectId(config.projectId ?? null)}
              onManageGroups={() =>
                config.projectId && openGroups(config.projectId)
              }
            />
          ) : (
            <ProjectsManager
              widget={widget}
              onOpenBoard={openBoard}
              onSetupGroups={openGroups}
              onGrade={setGradingProjectId}
            />
          )}

          {setupProjectId && (
            <SetupGroupsHost
              widget={widget}
              projectId={setupProjectId}
              onDone={openBoard}
              onClose={() => setSetupProjectId(null)}
            />
          )}

          {groupsProjectId && (
            <GroupsManagerHost
              widget={widget}
              projectId={groupsProjectId}
              onClose={() => setGroupsProjectId(null)}
              onSaved={openBoard}
            />
          )}

          {gradingProjectId && (
            <GraderHost
              projectId={gradingProjectId}
              onClose={() => setGradingProjectId(null)}
            />
          )}
        </>
      }
    />
  );
};

const SetupGroupsHost: React.FC<{
  widget: WidgetData;
  projectId: string;
  onDone: (projectId: string, classId?: string) => void;
  onClose: () => void;
}> = ({ widget, projectId, onDone, onClose }) => {
  const config = widget.config as ProjectsConfig;
  const { user } = useAuth();
  const { updateWidget, addToast, rosters } = useDashboard();
  const fallbackRosterId = useStartingRosterId();
  const { projects } = useProjectLibrary(user?.uid);
  const { groups, ensureRun, importGroups } = useProjectRun(
    user?.uid,
    projectId,
    user?.uid
  );

  const project = projects.find((p) => p.id === projectId);
  if (!project) return null;

  const handleCommit = async (
    entries: ProjectGroupImportEntry[]
  ): Promise<{ groupsWritten: number; membersResolved: number }> => {
    await ensureRun(project);
    const result = await importGroups(
      entries,
      undefined,
      classNamesForEntries(entries, rosters)
    );
    if (config.pendingImport) {
      updateWidget(widget.id, { config: { ...config, pendingImport: null } });
    }
    addToast(
      result.membersResolved === 0
        ? `Added ${result.groupsWritten} groups. These students have no sign-in, so you track them yourself.`
        : `Added ${result.groupsWritten} groups, ${result.membersResolved} students.`,
      result.membersResolved === 0 ? 'info' : 'success'
    );
    onDone(projectId, entries[0]?.classId);
    return result;
  };

  return (
    <ProjectSetupGroupsModal
      isOpen
      project={project}
      rosters={rosters}
      existingGroups={groups}
      pendingImport={config.pendingImport}
      defaultRosterId={
        rosterForClass(rosters, config.boardClassId)?.id ?? fallbackRosterId
      }
      onCommit={handleCommit}
      onClose={onClose}
    />
  );
};

const GroupsManagerHost: React.FC<{
  widget: WidgetData;
  projectId: string;
  onClose: () => void;
  onSaved: (projectId: string, classId: string) => void;
}> = ({ widget, projectId, onClose, onSaved }) => {
  const config = widget.config as ProjectsConfig;
  const { user, orgId } = useAuth();
  const { rosters, addToast } = useDashboard();
  const fallbackRosterId = useStartingRosterId();
  const { projects } = useProjectLibrary(user?.uid);
  const { run, groups, loading, ensureRun, importGroups } = useProjectRun(
    user?.uid,
    projectId,
    user?.uid
  );
  const project = projects.find((p) => p.id === projectId);
  const title = run?.title ?? project?.title;
  if (loading || !title) return null;

  const handleSave = async (
    classId: string,
    entries: ProjectGroupImportEntry[],
    deleteGroupIds: string[]
  ): Promise<void> => {
    if (!run) {
      if (!project)
        throw new Error('This project is no longer in your library.');
      await ensureRun(project);
    }
    await importGroups(
      entries,
      deleteGroupIds,
      classNamesForEntries([{ classId }, ...entries], rosters)
    );
    addToast('Groups saved.', 'success');
    onSaved(projectId, classId);
  };

  return (
    <ProjectGroupsManager
      isOpen
      projectTitle={title}
      runId={run?.id ?? null}
      orgId={orgId}
      rosters={rosters}
      groups={groups}
      initialRosterId={
        rosterForClass(
          rosters,
          resolveBoardClassId(config.boardClassId, run?.classIds ?? [])
        )?.id ?? fallbackRosterId
      }
      onSave={handleSave}
      onClose={onClose}
    />
  );
};

const GraderHost: React.FC<{ projectId: string; onClose: () => void }> = ({
  projectId,
  onClose,
}) => {
  const { user, orgId } = useAuth();
  const { run, groups } = useProjectRun(user?.uid, projectId, user?.uid);
  if (!run) return null;
  return (
    <ProjectGrader run={run} groups={groups} orgId={orgId} onClose={onClose} />
  );
};
