import { Button } from '@/components/common/Button';
import { TextField } from '@/components/common/TextField';
import React, { useState } from 'react';
import { Modal } from '@/components/common/Modal';
import { X } from 'lucide-react';
import type { QuestionBankMetadata, QuizQuestion, QuizStimulus } from '@/types';
import { inputClass, labelClass } from './quizEditorFieldStyles';
import { referencedStimuli } from './bankSlotHelpers';
import type { QuizEditorBankApi } from './QuizEditorModal';
import { tourTypeAttr } from '@/config/tourAnchors';
import { IconButton } from '@/components/common/IconButton';

export interface SaveToBankModalProps {
  bankApi: QuizEditorBankApi;
  questions: QuizQuestion[];
  /** Quiz stimuli; only those the questions reference are sent along. */
  stimuli: QuizStimulus[];
  onClose: () => void;
  onSaved: (meta: QuestionBankMetadata) => void;
}

const NEW_BANK = '__new__';

export const SaveToBankModal: React.FC<SaveToBankModalProps> = ({
  bankApi,
  questions,
  stimuli,
  onClose,
  onSaved,
}) => {
  const personal = bankApi.sources.filter((s) => s.kind === 'personal');
  const [choice, setChoice] = useState<string>(personal[0]?.bankId ?? NEW_BANK);
  const [newTitle, setNewTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isNew = choice === NEW_BANK;
  const canSave =
    questions.length > 0 && !saving && (!isNew || newTitle.trim().length > 0);

  const submit = async () => {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
      const meta = await bankApi.appendQuestionsToBank(
        isNew ? { newTitle: newTitle.trim() } : { bankId: choice },
        questions,
        referencedStimuli(questions, stimuli)
      );
      onSaved(meta);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save to bank.');
    } finally {
      setSaving(false);
    }
  };

  const n = questions.length;

  return (
    <Modal
      isOpen
      onClose={onClose}
      variant="bare"
      zIndex="z-modal-deep"
      maxWidth="max-w-md"
      captureEscape
      ariaLabel="Save to question bank"
      className="max-h-[85vh]! rounded-xl bg-white shadow-2xl border border-slate-200"
    >
      <div className="flex max-h-[85vh] min-h-0 flex-col">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
          <h4 className="text-sm font-bold text-slate-900">
            Save {n} {n === 1 ? 'question' : 'questions'} to a bank
          </h4>
          <IconButton
            icon={<X className="w-4 h-4" />}
            label="Close"
            variant="muted"
            size="xs"
            shape="tight"
            {...tourTypeAttr('quiz-banks.save-close', 'quiz')}
            onClick={onClose}
          />
        </div>

        <div className="flex-1 overflow-y-auto custom-scrollbar px-4 py-3 space-y-3">
          <p className="text-xs text-slate-600">
            Questions are copied to the bank.
          </p>
          {personal.length > 0 && (
            <div>
              <label className={labelClass} htmlFor="save-to-bank-target">
                Bank
              </label>
              <select
                id="save-to-bank-target"
                {...tourTypeAttr('quiz-banks.save-target', 'quiz')}
                value={choice}
                onChange={(e) => setChoice(e.target.value)}
                className={`${inputClass} appearance-none`}
              >
                {personal.map((s) => (
                  <option key={s.bankId} value={s.bankId}>
                    {s.title} ({s.questionCount})
                  </option>
                ))}
                <option value={NEW_BANK}>New bank…</option>
              </select>
            </div>
          )}
          {isNew && (
            <div>
              <label className={labelClass} htmlFor="save-to-bank-title">
                New bank title
              </label>
              <TextField
                id="save-to-bank-title"
                anchor={tourTypeAttr('quiz-banks.save-title', 'quiz')}
                autoFocus
                value={newTitle}
                onChange={setNewTitle}
                placeholder="e.g. Unit 4: Cells"
              />
            </div>
          )}
          {error && (
            <p className="p-2.5 bg-brand-red-lighter/40 border border-brand-red-primary/20 rounded-lg text-xs text-brand-red-dark font-bold">
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-slate-200">
          <Button
            type="button"
            {...tourTypeAttr('quiz-banks.save-cancel', 'quiz')}
            onClick={onClose}
            variant="quiet"
            textCase="sentence"
          >
            Cancel
          </Button>
          <Button
            type="button"
            {...tourTypeAttr('quiz-banks.save-submit', 'quiz')}
            onClick={() => void submit()}
            disabled={!canSave}
            textCase="sentence"
          >
            {saving ? 'Saving…' : 'Save to bank'}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
