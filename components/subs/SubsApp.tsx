import React, { lazy, Suspense, useEffect, useState } from 'react';
import { SubsAuthGate } from './SubsAuthGate';
import { BuildingPickerScreen } from './BuildingPickerScreen';
import { TeacherDirectoryScreen } from './TeacherDirectoryScreen';
import { SubBoardScreen } from './SubBoardScreen';
import { SubCollectionBoardScreen } from './SubCollectionBoardScreen';
import { SubShareLinkScreen } from './SubShareLinkScreen';
import { parseSubsDeepLink } from './subsDeepLink';
import { useAuth } from '@/context/useAuth';
import { LazyChunkErrorBoundary } from '@/components/common/LazyChunkErrorBoundary';

const SubsTourLayer = lazy(() => import('./tours/SubsTourLayer'));

type SubsView =
  | { kind: 'building-picker' }
  | { kind: 'directory'; buildingId: string }
  | { kind: 'board'; buildingId: string; shareId: string }
  // A single Board opened from inside a shared Collection. `shareId` is the
  // Collection's `/shared_collections/{shareId}` id; `boardId` is the Board
  // sub-doc id. SubCollectionBoardScreen loads + renders it.
  | {
      kind: 'collection-board';
      buildingId: string;
      shareId: string;
      boardId: string;
    }
  // Entered from a /subs/s/... link, before the share has been read and the
  // building is known.
  | { kind: 'share-link'; shareId: string; boardId?: string };

function storageKeyFor(uid: string | null | undefined): string {
  return `spart_subs_view_${uid ?? 'anon'}`;
}

function clearDeepLinkFromUrl(): void {
  if (typeof window === 'undefined') return;
  if (parseSubsDeepLink(window.location.pathname)) {
    window.history.replaceState({}, '', '/subs');
  }
}

export const SubsApp: React.FC = () => (
  <SubsAuthGate>
    <SubsContent />
    <SubsTours />
  </SubsAuthGate>
);

const SubsTours: React.FC = () => {
  return (
    <LazyChunkErrorBoundary fallback={() => null}>
      <Suspense fallback={null}>
        <SubsTourLayer />
      </Suspense>
    </LazyChunkErrorBoundary>
  );
};

const SubsContent: React.FC = () => {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const storageKey = storageKeyFor(uid);

  const [view, setView] = useState<SubsView>(() => {
    if (typeof window === 'undefined') return { kind: 'building-picker' };
    const link = parseSubsDeepLink(window.location.pathname);
    if (link) {
      return {
        kind: 'share-link',
        shareId: link.shareId,
        ...(link.boardId !== undefined && { boardId: link.boardId }),
      };
    }
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) return { kind: 'building-picker' };
      const parsed = JSON.parse(raw) as SubsView;
      if (
        parsed.kind === 'directory' &&
        typeof (parsed as { buildingId?: unknown }).buildingId === 'string'
      ) {
        return parsed;
      }
    } catch {
      // ignore corrupt localStorage; start fresh
    }
    return { kind: 'building-picker' };
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (view.kind === 'directory') {
      window.localStorage.setItem(storageKey, JSON.stringify(view));
    } else if (view.kind === 'building-picker') {
      window.localStorage.removeItem(storageKey);
    }
  }, [view, storageKey]);

  return (
    <>
      {view.kind === 'building-picker' && (
        <BuildingPickerScreen
          onPick={(buildingId) => setView({ kind: 'directory', buildingId })}
        />
      )}

      {view.kind === 'directory' && (
        <TeacherDirectoryScreen
          buildingId={view.buildingId}
          onPickBoard={(shareId) =>
            setView({ kind: 'board', buildingId: view.buildingId, shareId })
          }
          onPickCollectionBoard={(shareId, boardId) =>
            setView({
              kind: 'collection-board',
              buildingId: view.buildingId,
              shareId,
              boardId,
            })
          }
          onChangeBuilding={() => setView({ kind: 'building-picker' })}
        />
      )}

      {view.kind === 'board' && (
        <SubBoardScreen
          shareId={view.shareId}
          buildingId={view.buildingId}
          onBackToDirectory={() =>
            setView({ kind: 'directory', buildingId: view.buildingId })
          }
          onChangeBuilding={() => setView({ kind: 'building-picker' })}
        />
      )}

      {view.kind === 'share-link' && (
        <SubShareLinkScreen
          shareId={view.shareId}
          {...(view.boardId !== undefined && { boardId: view.boardId })}
          onExitToDirectory={(buildingId) => {
            clearDeepLinkFromUrl();
            setView({ kind: 'directory', buildingId });
          }}
          onChangeBuilding={() => {
            clearDeepLinkFromUrl();
            setView({ kind: 'building-picker' });
          }}
        />
      )}

      {view.kind === 'collection-board' && (
        <SubCollectionBoardScreen
          shareId={view.shareId}
          boardId={view.boardId}
          buildingId={view.buildingId}
          onBackToDirectory={() =>
            setView({ kind: 'directory', buildingId: view.buildingId })
          }
          onChangeBuilding={() => setView({ kind: 'building-picker' })}
        />
      )}
    </>
  );
};
