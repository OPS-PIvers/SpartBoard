import { tourAttr } from '@/config/tourAnchors';
import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { FolderOpen } from 'lucide-react';
import { useDroppable } from '@dnd-kit/core';
import type { Collection, Dashboard } from '@/types';
import { CollectionTreeNode } from './CollectionTreeNode';
import { PinnedSection } from './PinnedSection';
import { useDropMode } from './dropIndicator';
import { buildChildrenByParent } from './collectionTreeUtils';
import { SectionLabel } from '@/components/common/SectionLabel';

interface CollectionTreeProps {
  collections: Collection[];
  boards: Dashboard[];
  selectedCollectionId: string | null;
  onSelectCollection: (id: string | null) => void;
  onOpenBoard: (id: string) => void;
}

export const CollectionTree: React.FC<CollectionTreeProps> = ({
  collections,
  boards,
  selectedCollectionId,
  onSelectCollection,
  onOpenBoard,
}) => {
  const { t } = useTranslation();

  const childrenByParent = useMemo(
    () => buildChildrenByParent(collections),
    [collections]
  );

  const boardsByCollection = useMemo(() => {
    const m = new Map<string | null, Dashboard[]>();
    for (const b of boards) {
      const key = b.collectionId ?? null;
      const bucket = m.get(key) ?? [];
      bucket.push(b);
      m.set(key, bucket);
    }
    return m;
  }, [boards]);

  const rootCollections = childrenByParent.get(null) ?? [];
  const pinnedBoards = useMemo(
    () => boards.filter((b) => b.isPinned),
    [boards]
  );
  const isRootSelected = selectedCollectionId === null;

  const { setNodeRef: setRootDropRef } = useDroppable({
    id: 'collection:root',
  });
  const isOverRoot = useDropMode('collection:root') === 'into';

  return (
    <div className="w-72 shrink-0 border-r border-slate-200 bg-white overflow-y-auto custom-scrollbar flex flex-col">
      <PinnedSection
        pinnedBoards={pinnedBoards}
        selectedCollectionId={selectedCollectionId}
        onSelectCollection={onSelectCollection}
        onOpenBoard={onOpenBoard}
      />

      <div className="px-2 pt-3 pb-2 flex-1">
        <div className="flex items-center gap-1.5 px-2 mb-1.5">
          <FolderOpen className="w-3 h-3 text-slate-500" />
          <SectionLabel as="span" block={false}>
            {t('boardsModal.allBoards', { defaultValue: 'Boards' })}
          </SectionLabel>
        </div>

        {/* Root selector — clicking shows all root-level Boards in the grid.
            Also a drop zone: dragging a board/collection here moves it to root. */}
        <div
          ref={setRootDropRef}
          className={`flex items-center gap-1.5 px-2 py-1 rounded-md text-sm cursor-pointer transition-colors mb-1 ${
            isOverRoot
              ? 'bg-brand-blue-lighter ring-2 ring-brand-blue-primary'
              : ''
          } ${
            isRootSelected
              ? 'bg-brand-blue-lighter text-brand-blue-primary font-bold'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
          role="button"
          tabIndex={0}
          onClick={() => onSelectCollection(null)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            onSelectCollection(null);
          }}
          {...tourAttr('boards-modal.tree-all-boards')}
        >
          <span className="flex-1 truncate">
            {t('boardsModal.rootLabel', {
              defaultValue: 'All Boards',
            })}
          </span>
          <span className="text-xxs text-slate-500">{boards.length}</span>
        </div>

        {rootCollections.map((node) => (
          <CollectionTreeNode
            key={node.id}
            node={node}
            childrenByParent={childrenByParent}
            boardsByCollection={boardsByCollection}
            selectedCollectionId={selectedCollectionId}
            onSelectCollection={onSelectCollection}
            depth={0}
          />
        ))}
      </div>
    </div>
  );
};
