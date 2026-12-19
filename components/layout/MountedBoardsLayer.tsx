import { type FC, useMemo } from 'react';
import type { Dashboard, LiveSession, LiveStudent } from '@/types';
import { useMountedBoardCache } from '@/hooks/useMountedBoardCache';
import { BoardCanvas, type BoardCanvasProps } from './BoardCanvas';

export interface MountedBoardsLayerProps {
  activeId: string | null;
  dashboards: Dashboard[];
  isMinimized: boolean;
  animationClass: string;
  sessions?: Map<string, LiveSession>;
  students: LiveStudent[];
  emptyStudents: LiveStudent[];
  updateSessionConfig: BoardCanvasProps['updateSessionConfig'];
  updateSessionBackground: BoardCanvasProps['updateSessionBackground'];
  startSession: BoardCanvasProps['startSession'];
  endSession: BoardCanvasProps['endSession'];
  removeStudent: BoardCanvasProps['removeStudent'];
  toggleFreezeStudent: BoardCanvasProps['toggleFreezeStudent'];
  toggleGlobalFreeze: BoardCanvasProps['toggleGlobalFreeze'];
  updateWidget: BoardCanvasProps['updateWidget'];
  removeWidget: BoardCanvasProps['removeWidget'];
  duplicateWidget: BoardCanvasProps['duplicateWidget'];
  bringToFront: BoardCanvasProps['bringToFront'];
  addToast: BoardCanvasProps['addToast'];
  updateDashboardSettings: BoardCanvasProps['updateDashboardSettings'];
}

export const MountedBoardsLayer: FC<MountedBoardsLayerProps> = ({
  activeId,
  dashboards,
  isMinimized,
  animationClass,
  sessions,
  students,
  emptyStudents,
  updateSessionConfig,
  updateSessionBackground,
  startSession,
  endSession,
  removeStudent,
  toggleFreezeStudent,
  toggleGlobalFreeze,
  updateWidget,
  removeWidget,
  duplicateWidget,
  bringToFront,
  addToast,
  updateDashboardSettings,
}) => {
  const pinnedIds = useMemo(() => {
    const s = new Set<string>();
    if (sessions) {
      for (const [boardId] of sessions) s.add(boardId);
    }
    return s;
  }, [sessions]);

  const lruMounted = useMountedBoardCache(activeId, dashboards, pinnedIds);
  const mounted = useMemo(
    () =>
      [...lruMounted].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    [lruMounted]
  );

  return (
    <div className="relative w-full h-full" data-board-surface>
      {mounted.map((db) => (
        <BoardCanvas
          key={db.id}
          dashboard={db}
          isActive={db.id === activeId}
          isMinimized={isMinimized}
          animationClass={animationClass}
          session={sessions?.get(db.id) ?? null}
          students={students}
          emptyStudents={emptyStudents}
          updateSessionConfig={updateSessionConfig}
          updateSessionBackground={updateSessionBackground}
          startSession={startSession}
          endSession={endSession}
          removeStudent={removeStudent}
          toggleFreezeStudent={toggleFreezeStudent}
          toggleGlobalFreeze={toggleGlobalFreeze}
          updateWidget={updateWidget}
          removeWidget={removeWidget}
          duplicateWidget={duplicateWidget}
          bringToFront={bringToFront}
          addToast={addToast}
          updateDashboardSettings={updateDashboardSettings}
        />
      ))}
    </div>
  );
};
