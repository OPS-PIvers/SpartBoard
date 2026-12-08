// Each assignment kind's icon and name, for the Assignments hub and the Library page.
import {
  Blocks,
  Compass,
  FileQuestion,
  Film,
  LayoutGrid,
  Layers3,
  NotebookPen,
} from 'lucide-react';
import type { AssignmentKind } from '@/types';

export const KIND_META: Record<
  AssignmentKind,
  { icon: typeof FileQuestion; labelKey: string; fallback: string }
> = {
  quiz: {
    icon: FileQuestion,
    labelKey: 'assignmentsHub.kind.quiz',
    fallback: 'Quiz',
  },
  'video-activity': {
    icon: Film,
    labelKey: 'assignmentsHub.kind.videoActivity',
    fallback: 'Video Activity',
  },
  'guided-learning': {
    icon: Compass,
    labelKey: 'assignmentsHub.kind.guidedLearning',
    fallback: 'Guided Learning',
  },
  'mini-app': {
    icon: Blocks,
    labelKey: 'assignmentsHub.kind.miniApp',
    fallback: 'Mini App',
  },
  flashcards: {
    icon: Layers3,
    labelKey: 'assignmentsHub.kind.flashcards',
    fallback: 'Flashcards',
  },
  writing: {
    icon: NotebookPen,
    labelKey: 'assignmentsHub.kind.writing',
    fallback: 'Writing',
  },
  'activity-wall': {
    icon: LayoutGrid,
    labelKey: 'assignmentsHub.kind.activityWall',
    fallback: 'Activity Wall',
  },
};
