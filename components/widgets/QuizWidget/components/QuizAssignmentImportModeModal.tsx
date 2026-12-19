import React from 'react';
import { Cloud, Copy, X } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import type { SharedAssignmentImportMode } from '@/hooks/useQuizAssignments';
import { StatusBadge } from '@/components/common/StatusBadge';
import { IconButton } from '@/components/common/IconButton';

interface QuizAssignmentImportModeModalProps {
  quizTitle: string;
  originatorName?: string;
  onPick: (mode: SharedAssignmentImportMode) => void;
  onClose: () => void;
}

interface ModeOptionProps {
  mode: SharedAssignmentImportMode;
  title: string;
  body: string;
  Icon: React.ComponentType<{ className?: string }>;
  recommended?: boolean;
  onPick: (mode: SharedAssignmentImportMode) => void;
}

const ModeOption: React.FC<ModeOptionProps> = ({
  mode,
  title,
  body,
  Icon,
  recommended,
  onPick,
}) => {
  return (
    // no-tour-anchor: one card per import mode, rendered from a list
    <button
      type="button"
      onClick={() => onPick(mode)}
      className="w-full text-left rounded-xl border border-slate-200 bg-white px-4 py-4 transition-all hover:border-brand-blue-primary hover:shadow-md focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40"
    >
      <div className="flex items-start gap-3">
        <div className="shrink-0 w-10 h-10 rounded-lg bg-brand-blue-lighter/40 text-brand-blue-primary flex items-center justify-center">
          <Icon className="w-5 h-5" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="font-bold text-slate-900 text-sm">{title}</h3>
            {recommended && (
              <StatusBadge tone="success">Recommended for PLCs</StatusBadge>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-600 leading-relaxed">{body}</p>
        </div>
      </div>
    </button>
  );
};

export const QuizAssignmentImportModeModal: React.FC<
  QuizAssignmentImportModeModalProps
> = ({ quizTitle, originatorName, onPick, onClose }) => {
  return (
    <Modal
      isOpen
      onClose={onClose}
      ariaLabel="Choose how to import this assignment"
      maxWidth="max-w-md"
      contentClassName=""
      customHeader={
        <div className="flex items-start justify-between gap-3 px-5 py-3.5 bg-emerald-700 text-white rounded-t-2xl">
          <div className="flex items-start gap-3">
            <div className="shrink-0 w-9 h-9 rounded-lg bg-white/15 text-white flex items-center justify-center">
              <Cloud className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                Import shared assignment
              </h2>
              <p className="text-xs text-white/80 mt-0.5 truncate max-w-[20rem]">
                {quizTitle}
                {originatorName ? ` · from ${originatorName}` : ''}
              </p>
            </div>
          </div>
          <IconButton
            icon={<X className="w-5 h-5" />}
            label="Close"
            variant="on-dark"
            size="xs"
            shape="square"
            className="shrink-0"
            onClick={onClose}
          />
        </div>
      }
    >
      <div className="px-5 pb-5 pt-4 space-y-3">
        <ModeOption
          mode="sync"
          title="Synced"
          body="Stays linked to the source. Edits by anyone in the group reach everyone."
          Icon={Cloud}
          recommended
          onPick={onPick}
        />
        <ModeOption
          mode="copy"
          title="Make a copy"
          body="A private copy. Edits by others won't reach it."
          Icon={Copy}
          onPick={onPick}
        />
      </div>
    </Modal>
  );
};
