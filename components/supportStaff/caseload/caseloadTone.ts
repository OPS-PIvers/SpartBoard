import {
  AlertCircle,
  CheckCircle2,
  CircleDot,
  type LucideIcon,
} from 'lucide-react';
import type { WidgetType } from '@/types';
import type { GradebookKind } from '@/utils/gradebook/gradebookCore';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import type { CaseloadSection } from '@/utils/supportStaff/caseload';

const KIND_WIDGET: Record<GradebookKind, WidgetType> = {
  quiz: 'quiz',
  'video-activity': 'video-activity',
  'guided-learning': 'guided-learning',
  flashcards: 'flashcards',
  projects: 'projects',
  'mini-app': 'miniApp',
  'activity-wall': 'activity-wall',
  writing: 'writing',
};

/** Each kind's library color, so a row's icon matches the widget it came from. */
export const kindAccent = (kind: GradebookKind): string =>
  LIBRARY_HEADER_ACCENTS[KIND_WIDGET[kind]] ?? '#334155';

export const SECTION_TONE: Record<
  CaseloadSection,
  { icon: LucideIcon; text: string; count: string }
> = {
  open: {
    icon: CircleDot,
    text: 'text-brand-blue-primary',
    count: 'bg-brand-blue-lighter text-brand-blue-dark',
  },
  expired: {
    icon: AlertCircle,
    text: 'text-red-700',
    count: 'bg-red-100 text-red-800',
  },
  completed: {
    icon: CheckCircle2,
    text: 'text-emerald-700',
    count: 'bg-emerald-100 text-emerald-800',
  },
};

/** Score badge colors: 80+ green, 60 to 79 amber, under 60 red; ungraded writing stays neutral. */
export const scoreTone = (percent: number, awaitingGrade: boolean): string => {
  if (awaitingGrade)
    return 'border border-dashed border-slate-400 bg-white text-slate-700';
  if (percent >= 80) return 'bg-emerald-100 text-emerald-800';
  if (percent >= 60) return 'bg-amber-100 text-amber-800';
  return 'bg-red-100 text-red-800';
};
