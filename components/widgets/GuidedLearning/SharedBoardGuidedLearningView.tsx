import React, { Suspense } from 'react';

import { useAuth } from '@/context/useAuth';
import { useGuidedLearning } from '@/hooks/useGuidedLearning';
import { SharedBoardItemPanel } from '@/components/sharedBoard/SharedBoardItemGate';
import {
  hasSharedBoardCopy,
  sharedBoardCopyId,
  type SharedBoardGuidedLearningPayload,
  type SharedBoardItemDoc,
} from '@/utils/sharedBoardItems';
import type { GuidedLearningSet } from '@/types';
import { Spinner } from '@/components/common/Spinner';
import { lazyNamed } from '@/utils/lazyNamed';

const GuidedLearningPlayer = lazyNamed(
  () => import('./components/GuidedLearningPlayer'),
  'GuidedLearningPlayer'
);

export const SharedBoardGuidedLearningView: React.FC<{
  item: SharedBoardItemDoc<SharedBoardGuidedLearningPayload>;
  onCopied: (copyId: string) => void;
}> = ({ item, onCopied }) => {
  const { user } = useAuth();
  const { saveSet } = useGuidedLearning(user?.uid);
  const set = item.payload.set as GuidedLearningSet;

  const copy = async (): Promise<string> => {
    if (!user) throw new Error('Sign in to copy this guided activity.');
    const copyId = sharedBoardCopyId(item.itemId);
    if (await hasSharedBoardCopy(user.uid, 'guidedLearning', copyId)) {
      return copyId;
    }
    const now = Date.now();
    const { isBuilding: _isBuilding, helpCenter: _helpCenter, ...rest } = set;
    await saveSet({
      ...rest,
      id: copyId,
      authorUid: user.uid,
      createdAt: now,
      updatedAt: now,
    });
    return copyId;
  };

  return (
    <SharedBoardItemPanel
      label="guided activity"
      onCopy={copy}
      onCopied={onCopied}
    >
      <Suspense
        fallback={
          <div className="flex h-full items-center justify-center">
            <Spinner
              size="ml"
              tone="muted"
              style={{
                width: 'min(32px, 8cqmin)',
                height: 'min(32px, 8cqmin)',
              }}
            />
          </div>
        }
      >
        <GuidedLearningPlayer set={set} revealAnswers />
      </Suspense>
    </SharedBoardItemPanel>
  );
};
