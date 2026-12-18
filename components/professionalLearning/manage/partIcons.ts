import {
  CalendarCheck,
  Link2,
  MessageSquareText,
  Upload,
  type LucideIcon,
} from 'lucide-react';
import { KIND_META } from '@/components/assignmentsHub/kindMeta';
import type { PartKind } from '@/config/professionalLearningModules';

/** The icon beside each kind of Part, matching the Library's for activities. */
export const PART_ICONS: Record<PartKind, LucideIcon> = {
  quiz: KIND_META.quiz.icon,
  'video-activity': KIND_META['video-activity'].icon,
  'guided-learning': KIND_META['guided-learning'].icon,
  'mini-app': KIND_META['mini-app'].icon,
  flashcards: KIND_META.flashcards.icon,
  link: Link2,
  upload: Upload,
  reflection: MessageSquareText,
  event: CalendarCheck,
};
