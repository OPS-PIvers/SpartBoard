import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  Lock,
  UserRound,
} from 'lucide-react';
import {
  OverflowMenu,
  type OverflowMenuItem,
} from '@/components/common/OverflowMenu';
import type { ReviewRow } from '@/utils/quizReviewStep';
import { PartLabel } from './QuizItemParts';
import { questionName } from './questionName';
import { tourAttr } from '@/config/tourAnchors';

type IconProps = { size?: number; className?: string };
const AnsweredIcon: React.FC<IconProps> = ({ className, ...p }) => (
  <CheckCircle2 {...p} className={`${className ?? ''} text-emerald-600`} />
);
const OpenIcon: React.FC<IconProps> = ({ className, ...p }) => (
  <Circle {...p} className={`${className ?? ''} text-amber-500`} />
);
const LockedIcon: React.FC<IconProps> = ({ className, ...p }) => (
  <Lock {...p} className={`${className ?? ''} text-slate-400`} />
);

const TeacherIcon: React.FC<IconProps> = ({ className, ...p }) => (
  <UserRound {...p} className={`${className ?? ''} text-slate-500`} />
);

const arrowCls =
  'touch-target-expand inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 shadow-xs transition-colors hover:border-slate-400 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue-primary [-webkit-tap-highlight-color:transparent]';

export const QuizQuestionNav: React.FC<{
  index: number;
  total: number;
  part?: string;
  getRows: () => ReviewRow[];
  canReach: (index: number) => boolean;
  onJump: (index: number) => void;
  disabled?: boolean;
}> = ({ index, total, part, getRows, canReach, onJump, disabled = false }) => {
  const { t } = useTranslation();
  const [menuOpen, setMenuOpen] = useState(false);
  const statusText = (row: ReviewRow) => {
    const status =
      row.status === 'answered'
        ? t('quizReview.answered', 'Answered')
        : row.status === 'locked'
          ? t('quizReview.locked', 'Locked')
          : row.status === 'teacher'
            ? t('quizReview.teacherScored', 'Your teacher scores this one.')
            : t('quizReview.unanswered', 'Not answered');
    return row.marked
      ? `${status} · ${t('quizReview.markedShort', 'marked for review')}`
      : status;
  };
  const rowItems = (): OverflowMenuItem[] =>
    getRows().map((row) => ({
      id: row.id,
      label: questionName(t, row),
      description: statusText(row),
      icon:
        row.status === 'answered'
          ? AnsweredIcon
          : row.status === 'locked'
            ? LockedIcon
            : row.status === 'teacher'
              ? TeacherIcon
              : OpenIcon,
      checked: row.index === index,
      disabled: disabled || !canReach(row.index),
      onClick: () => onJump(row.index),
    }));
  const openItems = menuOpen ? rowItems() : [];
  if (menuOpen && openItems.length === 0) setMenuOpen(false);
  const items: OverflowMenuItem[] = menuOpen
    ? openItems
    : [{ id: 'closed', label: '', onClick: () => undefined }];
  const positionLabel = t(
    'quizStudent.nav.questionOf',
    'Question {{n}} of {{total}}',
    {
      n: index + 1,
      total,
    }
  );
  const canBack = !disabled && index > 0 && canReach(index - 1);
  const canForward = !disabled && index < total - 1 && canReach(index + 1);
  return (
    <div className="flex items-center gap-2">
      <button
        {...tourAttr('student.quiz.previous')}
        type="button"
        onClick={() => onJump(index - 1)}
        disabled={!canBack}
        aria-label={t('quizStudent.nav.previous')}
        className={arrowCls}
      >
        <ChevronLeft className="h-5 w-5" aria-hidden />
      </button>
      <OverflowMenu
        items={items}
        open={menuOpen}
        onOpenChange={setMenuOpen}
        ariaLabel={
          part
            ? `${positionLabel} ${t('quizItemParts.label', 'Part {{letter}}', { letter: part })}`
            : positionLabel
        }
        placement="bottom-start"
        triggerAnchor={tourAttr('student.quiz.question-list')}
        triggerClassName="inline-flex h-11 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-base font-bold text-slate-800 shadow-xs transition-colors hover:border-slate-400 hover:bg-slate-50 [-webkit-tap-highlight-color:transparent]"
        triggerContent={
          <>
            <span className="whitespace-nowrap">{positionLabel}</span>
            <PartLabel letter={part} />
            <ChevronDown className="h-4 w-4 shrink-0" aria-hidden />
          </>
        }
      />
      <button
        {...tourAttr('student.quiz.forward')}
        type="button"
        onClick={() => onJump(index + 1)}
        disabled={!canForward}
        aria-label={t(
          'quizStudent.nav.nextQuestionLabel',
          'Go to the next question'
        )}
        className={arrowCls}
      >
        <ChevronRight className="h-5 w-5" aria-hidden />
      </button>
    </div>
  );
};
