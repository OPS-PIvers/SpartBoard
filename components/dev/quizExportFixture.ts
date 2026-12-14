// A quiz with every question type, a shared passage, a section and a bank draw, for the Export quiz harness.
import type { QuizData, QuizQuestion } from '@/types';

const q = (
  over: Partial<QuizQuestion> & Pick<QuizQuestion, 'id' | 'type' | 'text'>
): QuizQuestion => ({
  timeLimit: 0,
  correctAnswer: '',
  incorrectAnswers: [],
  ...over,
});

export const QUIZ_EXPORT_FIXTURE: QuizData = {
  id: 'export-fixture',
  title: 'Unit 4: Cells and Energy',
  createdAt: 0,
  updatedAt: 0,
  stimuli: [
    {
      id: 'passage',
      type: 'text',
      url: '',
      label: 'Passage',
      tabLabel: 'The Powerhouse',
      text: 'Every cell needs energy to live. Mitochondria take in sugar and oxygen and release energy the cell can use. This process is called cellular respiration. Cells that work hard, like muscle cells, can have thousands of mitochondria.\n\nPlant cells also have chloroplasts. Chloroplasts capture light energy and make sugar during photosynthesis.',
    },
    {
      id: 'bank',
      type: 'word-bank',
      url: '',
      label: 'Word bank',
      text: 'nucleus\nribosome\ncell membrane\nvacuole',
    },
    {
      id: 'video',
      type: 'youtube',
      url: 'https://www.youtube.com/watch?v=URUJD5NEXC8',
      label: 'Video',
      tabLabel: 'Cell tour video',
    },
  ],
  sections: [
    {
      id: 's1',
      title: 'Part 1: Reading',
      directions: 'Read The Powerhouse, then answer questions 1 to 3.',
    },
    { id: 's2', title: 'Part 2: Vocabulary' },
  ],
  bankSlots: [
    {
      id: 'slot',
      bankId: 'b',
      bankTitle: 'Organelles review',
      mode: 'random',
      count: 3,
    },
  ],
  order: [
    { kind: 'section', id: 's1' },
    { kind: 'question', id: 'q1' },
    { kind: 'question', id: 'q2' },
    { kind: 'question', id: 'q3' },
    { kind: 'section', id: 's2' },
    { kind: 'question', id: 'q4' },
    { kind: 'question', id: 'q5' },
    { kind: 'question', id: 'q6' },
    { kind: 'question', id: 'q7' },
    { kind: 'slot', id: 'slot' },
  ],
  questions: [
    q({
      id: 'q1',
      type: 'MC',
      text: 'What do mitochondria release for the cell?',
      correctAnswer: 'Energy',
      incorrectAnswers: ['Light', 'Water', 'DNA'],
      explanation:
        'The passage says mitochondria release energy the cell can use.',
      stimulusIds: ['passage'],
    }),
    q({
      id: 'q2',
      type: 'MA',
      text: 'Which does cellular respiration use? Select every one.',
      correctAnswer: 'Sugar|Oxygen',
      incorrectAnswers: ['Light', 'Carbon dioxide'],
      stimulusIds: ['passage'],
    }),
    q({
      id: 'q3',
      type: 'free-response',
      text: 'Why would a muscle cell need **more** mitochondria than a skin cell? Use the passage.',
      explanation: 'Strong answers say muscle cells use more energy.',
      stimulusIds: ['passage', 'bank'],
    }),
    q({
      id: 'q4',
      type: 'Matching',
      text: 'Match each part to its job.',
      correctAnswer:
        'Nucleus:Holds DNA|Ribosome:Builds proteins|Chloroplast:Makes sugar from light',
      matchingDistractors: ['Stores water'],
    }),
    q({
      id: 'q5',
      type: 'Ordering',
      text: 'Put the levels of organization in order, smallest first.',
      correctAnswer: 'Cell|Tissue|Organ|Organ system',
    }),
    q({
      id: 'q6',
      type: 'FIB',
      text: 'The ____ controls what enters and leaves the cell.',
      correctAnswer: 'cell membrane',
      alternateAnswers: ['membrane'],
      blankType: 'drag',
      wordBank: ['cell membrane', 'nucleus', 'vacuole'],
    }),
    q({
      id: 'q7',
      type: 'MC',
      text: 'In the video, which organelle is called the control center?',
      correctAnswer: 'Nucleus',
      incorrectAnswers: ['Vacuole', 'Ribosome', 'Cell wall'],
      stimulusIds: ['video'],
    }),
  ],
};
