import React, { useMemo, useState } from 'react';
import { Button } from '@/components/common/Button';
import { Modal } from '@/components/common/Modal';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { ToggleRow } from '@/components/common/ToggleRow';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import { tourTypeAttr } from '@/config/tourAnchors';
import { usePaperTestStimulusFiles } from '@/hooks/usePaperTestStimulusFiles';
import type { QuizData } from '@/types';
import {
  downloadQuizExportCsv,
  printQuizExport,
  quizExportStimuli,
  type QuizExportFormat,
} from '@/utils/quizExport';

interface QuizExportModalProps {
  quiz: QuizData;
  onClose: () => void;
  onError: (message: string) => void;
}

const PDF_HINT =
  'The print window opens. Select Save as PDF as the destination.';

export const QuizExportModal: React.FC<QuizExportModalProps> = ({
  quiz,
  onClose,
  onError,
}) => {
  const [format, setFormat] = useState<QuizExportFormat>('pdf');
  const [answerKey, setAnswerKey] = useState(true);
  const stimuli = useMemo(() => quizExportStimuli(quiz), [quiz]);
  const { files, loading } = usePaperTestStimulusFiles(stimuli);
  const waiting = format === 'pdf' && loading;

  const handleExport = () => {
    try {
      if (format === 'csv') downloadQuizExportCsv(quiz, { answerKey });
      else printQuizExport(quiz, files, { answerKey });
      onClose();
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Couldn’t export. Try again.'
      );
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Export quiz"
      accent={LIBRARY_HEADER_ACCENTS.quiz}
      maxWidth="max-w-md"
      footer={
        <div className="flex items-center justify-center gap-2">
          <Button
            variant="outline"
            textCase="sentence"
            onClick={onClose}
            {...tourTypeAttr('quiz-export.cancel', 'quiz')}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            textCase="sentence"
            onClick={handleExport}
            disabled={waiting}
            isLoading={waiting}
            {...tourTypeAttr('quiz-export.export', 'quiz')}
          >
            {waiting ? 'Loading pictures' : 'Export'}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="truncate text-sm font-semibold text-slate-800">
          {quiz.title}
        </p>
        <div className="flex flex-col gap-2">
          <SegmentedControl<QuizExportFormat>
            value={format}
            onChange={setFormat}
            role="radiogroup"
            ariaLabel="Format"
            fullWidth
            options={[
              {
                value: 'pdf',
                label: 'PDF',
                anchor: tourTypeAttr('quiz-export.pdf', 'quiz'),
              },
              {
                value: 'csv',
                label: 'CSV',
                anchor: tourTypeAttr('quiz-export.csv', 'quiz'),
              },
            ]}
          />
          {format === 'pdf' && (
            <p className="text-xs text-slate-600">{PDF_HINT}</p>
          )}
        </div>
        <ToggleRow
          label="Include answer key"
          checked={answerKey}
          onChange={setAnswerKey}
          anchor={tourTypeAttr('quiz-export.answer-key', 'quiz')}
        />
      </div>
    </Modal>
  );
};
