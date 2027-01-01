import React from 'react';
import { Cloud, Copy } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { ModalHeader } from '@/components/common/ModalHeader';
import type { SharedAssignmentImportMode } from '@/hooks/useQuizAssignments';
import { StatusBadge } from '@/components/common/StatusBadge';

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
        <ModalHeader
          accent="#047857"
          leading={
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/15">
              <Cloud className="h-5 w-5" />
            </div>
          }
          title="Import shared assignment"
          subtitle={
            <span className="block break-words">
              {quizTitle}
              {originatorName ? ` · from ${originatorName}` : ''}
            </span>
          }
          onClose={onClose}
        />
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
