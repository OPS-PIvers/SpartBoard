import React, { useContext } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import { tourFieldAttr } from '@/config/tourAnchors';
import { useQuiz } from '@/hooks/useQuiz';
import { useVideoActivity } from '@/hooks/useVideoActivity';
import { useGuidedLearning } from '@/hooks/useGuidedLearning';
import { useFlashcardSets } from '@/hooks/useFlashcardSets';
import { useMiniAppSync } from '@/components/widgets/MiniApp/hooks/useMiniAppSync';
import { Select } from '@/components/common/Select';
import { isSandboxId } from '@/utils/tourSandbox';
import type { ActivityPartKind } from '@/config/professionalLearningModules';

interface Item {
  id: string;
  title: string;
}

interface Props {
  partId: string;
  value: string;
  onChange: (item: Item) => void;
}

const own = (list: readonly Item[]): Item[] =>
  list.filter((x) => !isSandboxId(x.id));

const ItemSelect: React.FC<Props & { items: Item[] }> = ({
  partId,
  value,
  onChange,
  items,
}) => {
  const missing = value !== '' && !items.some((i) => i.id === value);
  return (
    <Select
      value={value}
      onChange={(id) => {
        const item = items.find((i) => i.id === id);
        if (item) onChange(item);
      }}
      aria-label="Activity"
      className="min-w-0 flex-1"
      anchor={tourFieldAttr('learning.part-item', 'learning', partId)}
    >
      <option value="" disabled>
        {items.length > 0
          ? 'Select an activity'
          : 'Nothing in your Library yet'}
      </option>
      {missing && (
        <option value={value} disabled>
          Not in your Library
        </option>
      )}
      {items.map((i) => (
        <option key={i.id} value={i.id}>
          {i.title || 'Untitled'}
        </option>
      ))}
    </Select>
  );
};

const QuizItems: React.FC<Props & { uid?: string }> = ({ uid, ...p }) => {
  const { quizzes } = useQuiz(uid);
  return <ItemSelect {...p} items={own(quizzes)} />;
};
const VideoItems: React.FC<Props & { uid?: string }> = ({ uid, ...p }) => {
  const { activities } = useVideoActivity(uid);
  return <ItemSelect {...p} items={own(activities)} />;
};
const GuidedItems: React.FC<Props & { uid?: string }> = ({ uid, ...p }) => {
  const { sets } = useGuidedLearning(uid);
  return <ItemSelect {...p} items={own(sets)} />;
};
const FlashcardItems: React.FC<Props & { uid?: string }> = ({ uid, ...p }) => {
  const { sets } = useFlashcardSets(uid);
  return <ItemSelect {...p} items={own(sets)} />;
};
const noToast = () => undefined;
const MiniAppItems: React.FC<Props> = (p) => {
  const { library } = useMiniAppSync(noToast);
  return <ItemSelect {...p} items={own(library)} />;
};

/** Picks one of the author's own Library items of a kind; only that kind's list loads. */
export const LibraryItemSelect: React.FC<
  Props & { kind: ActivityPartKind }
> = ({ kind, ...p }) => {
  const uid = useContext(AuthContext)?.user?.uid;
  switch (kind) {
    case 'quiz':
      return <QuizItems uid={uid} {...p} />;
    case 'video-activity':
      return <VideoItems uid={uid} {...p} />;
    case 'guided-learning':
      return <GuidedItems uid={uid} {...p} />;
    case 'flashcards':
      return <FlashcardItems uid={uid} {...p} />;
    case 'mini-app':
      return <MiniAppItems {...p} />;
  }
};
