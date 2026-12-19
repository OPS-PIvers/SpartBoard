import React from 'react';

import { useSubShareTarget } from './useSubShareTarget';
import { SubBoardScreen, ExpiredOrErrorPanel } from './SubBoardScreen';
import { SubCollectionBoardScreen } from './SubCollectionBoardScreen';
import { PageLoader } from '@/components/common/PageLoader';

interface SubShareLinkScreenProps {
  shareId: string;
  boardId?: string;
  onExitToDirectory: (buildingId: string) => void;
  onChangeBuilding: () => void;
}

export const SubShareLinkScreen: React.FC<SubShareLinkScreenProps> = ({
  shareId,
  boardId,
  onExitToDirectory,
  onChangeBuilding,
}) => {
  const target = useSubShareTarget({
    shareId,
    ...(boardId !== undefined && { boardId }),
  });

  if (target.status === 'loading') {
    return <PageLoader className="bg-slate-50" />;
  }

  if (target.status === 'error') {
    return (
      <div className="h-screen h-dvh overflow-y-auto bg-slate-50">
        <ExpiredOrErrorPanel
          message={target.message}
          hint="Pick your building to see what else is shared with subs today."
          actionLabel="Pick a building"
          onBack={onChangeBuilding}
        />
      </div>
    );
  }

  if (target.status === 'board') {
    return (
      <SubBoardScreen
        shareId={target.shareId}
        buildingId={target.buildingId}
        onBackToDirectory={() => onExitToDirectory(target.buildingId)}
        onChangeBuilding={onChangeBuilding}
      />
    );
  }

  return (
    <SubCollectionBoardScreen
      shareId={target.shareId}
      boardId={target.boardId}
      buildingId={target.buildingId}
      onBackToDirectory={() => onExitToDirectory(target.buildingId)}
      onChangeBuilding={onChangeBuilding}
    />
  );
};
