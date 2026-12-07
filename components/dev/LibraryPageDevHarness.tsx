// DEV-only: the Library page on fixtures (/library-page-dev; ?empty=1 for no rubrics, ?section=quizzes|banks, ?open=quiz|bank).
import React, { useMemo, useState } from 'react';
import type { QuestionBankData, QuizData, Rubric } from '@/types';
import type { UseRubricsResult } from '@/hooks/useRubrics';
import type { Toast } from '@/types';
import { LibraryPage } from '@/components/libraryPage/LibraryPage';
import { QuizEditorModal } from '@/components/widgets/QuizWidget/components/QuizEditorModal';
import { BankEditorModal } from '@/components/widgets/QuizWidget/components/BankEditorModal';
import { QuizView } from './LibraryManagersDevHarness';
import { ToastContainer } from '@/components/common/ToastContainer';
import { DialogContainer } from '@/components/common/DialogContainer';
import { DialogProvider } from '@/context/DialogContext';
import { AuthProvider } from '@/context/AuthContext';
import {
  DashboardContext,
  type DashboardContextValue,
} from '@/context/DashboardContextValue';

const DAY = 86_400_000;
const NOW = Date.now();

const levels = (id: string, names: string[]) =>
  names.map((label, i) => ({
    id: `${id}-l${i}`,
    label,
    points: i + 1,
    description: '',
  }));

const FOUR = ['Beginning', 'Developing', 'Proficient', 'Advanced'];

const criteria = (id: string, names: string[], descriptions: string[][]) =>
  names.map((name, i) => ({
    id: `${id}-c${i}`,
    name,
    levels: levels(`${id}-c${i}`, FOUR).map((l, j) => ({
      ...l,
      description: descriptions[i]?.[j] ?? '',
    })),
  }));

const ESSAY: Rubric = {
  id: 'r1',
  title: 'Argument Essay',
  createdAt: NOW - 40 * DAY,
  updatedAt: NOW - 2 * DAY,
  criteria: criteria(
    'r1',
    ['Claim', 'Evidence', 'Reasoning', 'Counterclaim', 'Conventions'],
    [
      [
        'Claim is missing or unclear.',
        'Claim is stated but vague.',
        'Claim is clear and arguable.',
        'Claim is precise and sets up the whole essay.',
      ],
      [
        'Little or no evidence.',
        'Some evidence, loosely tied to the claim.',
        'Relevant evidence supports the claim.',
        'Strong, varied evidence from several sources.',
      ],
      [
        'Evidence is not explained.',
        'Some explanation of the evidence.',
        'Explains how the evidence supports the claim.',
        'Insightful reasoning that links every piece of evidence.',
      ],
      [
        'No counterclaim.',
        'Counterclaim is named.',
        'Counterclaim is named and answered.',
        'Counterclaim is answered with evidence.',
      ],
      [
        'Errors make the essay hard to read.',
        'Several errors distract the reader.',
        'Few errors.',
        'Nearly error free.',
      ],
    ]
  ),
};

const simple = (
  id: string,
  title: string,
  names: string[],
  days: number
): Rubric => ({
  id,
  title,
  createdAt: NOW - (days + 30) * DAY,
  updatedAt: NOW - days * DAY,
  criteria: criteria(id, names, []),
});

const RUBRICS: Rubric[] = [
  {
    ...simple(
      'r0',
      'AP Speaking - Project Presentation Rubric',
      ['Delivery', 'Content', 'Vocabulary', 'Grammar', 'Visuals'],
      0
    ),
  },
  ESSAY,
  simple(
    'r2',
    'Lab Report',
    ['Question', 'Hypothesis', 'Procedure', 'Data', 'Conclusion', 'Sources'],
    5
  ),
  simple(
    'r3',
    'Unit 1 & 2 DBQ Scoring Guide',
    ['Thesis', 'Context', 'Evidence', 'Analysis'],
    31
  ),
  simple(
    'r4',
    '3rd grade opinion writing',
    ['Opinion', 'Reasons', 'Linking words', 'Ending', 'Spelling'],
    41
  ),
  simple(
    'r5',
    'Socratic Seminar Participation (Semester 2)',
    ['Speaking', 'Listening', 'Text references'],
    60
  ),
  simple(
    'r6',
    'Group Project Teamwork',
    ['Shares work', 'Meets deadlines'],
    75
  ),
];

const useFixtureRubrics = (initial: Rubric[]): UseRubricsResult => {
  const [rubrics, setRubrics] = useState(initial);
  return useMemo(
    () => ({
      rubrics: [...rubrics].sort((a, b) => b.updatedAt - a.updatedAt),
      loading: false,
      error: null,
      saveRubric: (rubric) => {
        setRubrics((list) => [
          { ...rubric, updatedAt: Date.now() },
          ...list.filter((r) => r.id !== rubric.id),
        ]);
        return Promise.resolve();
      },
      deleteRubric: (id) => {
        setRubrics((list) => list.filter((r) => r.id !== id));
        return Promise.resolve();
      },
      shareRubric: () => Promise.resolve('fixture-share'),
      importSharedRubric: () =>
        Promise.reject(new Error('Not on the dev page')),
    }),
    [rubrics]
  );
};

const mc = (id: string, text: string, right: string, wrong: string[]) => ({
  id,
  type: 'MC' as const,
  text,
  timeLimit: 30,
  correctAnswer: right,
  incorrectAnswers: wrong,
});

const EDITOR_QUESTIONS = [
  mc('q1', 'Which planet is closest to the sun?', 'Mercury', ['Venus', 'Mars']),
  {
    id: 'q2',
    type: 'FIB' as const,
    text: 'The capital of France is ____.',
    timeLimit: 30,
    correctAnswer: 'Paris',
    incorrectAnswers: [],
  },
  mc('q3', 'Which gas do plants take in?', 'Carbon dioxide', [
    'Oxygen',
    'Nitrogen',
  ]),
  {
    id: 'q4',
    type: 'free-response' as const,
    text: 'Explain how you solved problem 3.',
    timeLimit: 0,
    correctAnswer: '',
    incorrectAnswers: [],
  },
];

const EDITOR_QUIZ: QuizData = {
  id: 'dev-library-quiz',
  title: 'Unit 1 checkpoint',
  createdAt: NOW - 20 * DAY,
  updatedAt: NOW - DAY,
  questions: EDITOR_QUESTIONS,
};

const EDITOR_BANK: QuestionBankData = {
  id: 'dev-library-bank',
  title: 'Question bank 1',
  createdAt: NOW - 20 * DAY,
  updatedAt: NOW - DAY,
  questions: EDITOR_QUESTIONS.slice(0, 3),
};

const PAGE = 'fixed inset-0 z-modal flex flex-col bg-white';

const FixtureQuizzes: React.FC<{
  tab: 'library' | 'banks';
  onTabChange: (tab: 'library' | 'banks') => void;
  initialOpen: string | null;
}> = ({ tab, onTabChange, initialOpen }) => {
  const [open, setOpen] = useState<string | null>(initialOpen);
  const backLabel =
    tab === 'banks' ? 'Back to Question banks' : 'Back to Quizzes';
  return (
    <div className="relative min-h-0 flex-1" style={{ containerType: 'size' }}>
      <QuizView
        page={{
          tab,
          onTabChange: (t) => {
            if (t === 'library' || t === 'banks') onTabChange(t);
          },
          onEdit: () => setOpen('quiz'),
          onEditBank: () => setOpen('bank'),
        }}
      />
      {open === 'quiz' && (
        <div className={PAGE}>
          <QuizEditorModal
            isOpen
            quiz={EDITOR_QUIZ}
            asPage={{ backLabel }}
            onClose={() => setOpen(null)}
            onSave={() => Promise.resolve()}
          />
        </div>
      )}
      {open === 'bank' && (
        <div className={PAGE}>
          <BankEditorModal
            isOpen
            bank={EDITOR_BANK}
            asPage={{ backLabel }}
            onClose={() => setOpen(null)}
            onSave={() => Promise.resolve()}
            aiAllowed={false}
          />
        </div>
      )}
    </div>
  );
};

const Page: React.FC = () => {
  const params = new URLSearchParams(window.location.search);
  const empty = params.has('empty');
  const section = params.get('section');
  const source = useFixtureRubrics(empty ? [] : RUBRICS);
  return (
    <LibraryPage
      onClose={() => undefined}
      rubricsSource={source}
      initialSection={
        section === 'quizzes' || section === 'banks' ? section : undefined
      }
      renderQuizzes={(tab, onTabChange) => (
        <FixtureQuizzes
          tab={tab}
          onTabChange={onTabChange}
          initialOpen={params.get('open')}
        />
      )}
    />
  );
};

export const LibraryPageDevHarness: React.FC = () => {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const dashboard = useMemo(
    () =>
      ({
        toasts,
        addToast: (message: string, type: Toast['type'] = 'info') =>
          setToasts((prev) => [
            ...prev,
            { id: String(prev.length + Date.now()), message, type },
          ]),
        removeToast: (id: string) =>
          setToasts((prev) => prev.filter((t) => t.id !== id)),
      }) as unknown as DashboardContextValue,
    [toasts]
  );
  return (
    <DashboardContext.Provider value={dashboard}>
      <DialogProvider>
        <AuthProvider>
          <Page />
          <DialogContainer />
        </AuthProvider>
      </DialogProvider>
      <ToastContainer />
    </DashboardContext.Provider>
  );
};
