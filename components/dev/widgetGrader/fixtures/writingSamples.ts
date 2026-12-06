// Sample Writing assignments and folders, shared by the grader fixtures and the Playground Writing views.
import type {
  LibraryFolder,
  Rubric,
  RubricCriterion,
  WritingAssignmentDefinition,
} from '@/types';

const T0 = Date.UTC(2026, 8, 1, 14, 0);
const DAY = 86_400_000;

export const WRITING_SAMPLE_FOLDERS: LibraryFolder[] = [
  {
    id: 'wf-narrative',
    name: 'Narrative unit',
    parentId: null,
    order: 0,
    createdAt: T0,
    color: 'amber',
  },
  {
    id: 'wf-argument',
    name: 'Argument unit',
    parentId: null,
    order: 1,
    createdAt: T0,
    color: 'blue',
  },
  {
    id: 'wf-science',
    name: 'Science writing',
    parentId: null,
    order: 2,
    createdAt: T0,
    color: 'green',
  },
];

const LEVELS = ['Beginning', 'Developing', 'Proficient', 'Advanced'];

const criterion = (
  id: string,
  name: string,
  descriptions: [string, string, string, string]
): RubricCriterion => ({
  id,
  name,
  levels: LEVELS.map((label, i) => ({
    id: `${id}-${i + 1}`,
    label,
    points: i + 1,
    description: descriptions[i],
  })),
});

export const WRITING_SAMPLE_RUBRIC: Rubric = {
  id: 'r-argument',
  title: 'Argument essay',
  criteria: [
    criterion('claim', 'Claim', [
      'No clear position.',
      'Position is stated but unclear.',
      'Clear position on the question.',
      'Clear, precise position that sets up the essay.',
    ]),
    criterion('evidence', 'Evidence', [
      'No evidence from the article.',
      'One piece of evidence, loosely connected.',
      'Two pieces of relevant evidence.',
      'Well-chosen evidence, quoted and cited.',
    ]),
    criterion('reasoning', 'Reasoning', [
      'Evidence is not explained.',
      'Some explanation of the evidence.',
      'Explains how the evidence supports the claim.',
      'Explains the evidence and answers a counterclaim.',
    ]),
    criterion('conventions', 'Conventions', [
      'Errors make it hard to read.',
      'Several errors distract the reader.',
      'Few errors.',
      'Almost no errors.',
    ]),
  ],
  createdAt: T0,
  updatedAt: T0,
};

const PASSAGE =
  'Many schools are moving the start of the day later. Researchers found that teenagers fall asleep later at night, so early classes cut into the sleep they need. Some families worry that later starts push sports and jobs into the evening.';

const assignment = (
  i: number,
  id: string,
  title: string,
  prompt: string,
  extra: Partial<WritingAssignmentDefinition> = {}
): WritingAssignmentDefinition => ({
  id,
  title,
  prompt,
  stimuli: [],
  minWords: 150,
  maxWords: 600,
  grading: { mode: 'points', points: 20 },
  folderId: null,
  order: i,
  createdAt: T0 - i * DAY,
  updatedAt: T0 - i * DAY,
  ...extra,
});

export const WRITING_SAMPLE_ASSIGNMENTS: WritingAssignmentDefinition[] = [
  assignment(
    0,
    'writing-0',
    'Personal narrative',
    'Write about a time something **changed how you see the world**. Show the moment with details a reader can picture.',
    { folderId: 'wf-narrative' }
  ),
  assignment(
    1,
    'writing-1',
    'Argument essay: later school start',
    'Should our school start the day later? Take a side and support it with **two pieces of evidence** from the article.',
    {
      folderId: 'wf-argument',
      minWords: 300,
      maxWords: 800,
      enforceWordLimit: true,
      grading: {
        mode: 'rubric',
        rubricId: 'r-argument',
        rubricSnapshot: WRITING_SAMPLE_RUBRIC,
      },
      stimuli: [
        {
          id: 'st-article',
          type: 'text',
          url: '',
          label: 'Article: The case for later starts',
          text: PASSAGE,
        },
        {
          id: 'st-chart',
          type: 'image',
          url: '/playground-samples/mountains.svg',
          label: 'Chart: sleep by age',
        },
      ],
    }
  ),
  assignment(
    2,
    'writing-2',
    'Lab report reflection',
    'Explain what your results showed and one thing you would change next time.',
    { folderId: 'wf-science', minWords: 100, maxWords: 400 }
  ),
  assignment(
    3,
    'writing-3',
    'Book review',
    'Would you recommend your book to a friend? Give **three reasons** without spoiling the ending.',
    { grading: { mode: 'ungraded' } }
  ),
  assignment(
    4,
    'writing-4',
    'Letter to the city council',
    'Write a letter about one change that would make our town better for kids.',
    { folderId: 'wf-argument', grading: { mode: 'points', points: 25 } }
  ),
  assignment(
    5,
    'writing-5',
    'Memory poem',
    'Write a poem of at least 12 lines about a place you remember well.',
    {
      folderId: 'wf-narrative',
      minWords: 60,
      maxWords: 300,
      grading: { mode: 'ungraded' },
    }
  ),
  assignment(
    6,
    'writing-6',
    'Water cycle explainer',
    'Explain the water cycle to a second grader. Use the words **evaporation**, **condensation** and **precipitation**.',
    { folderId: 'wf-science', grading: { mode: 'points', points: 10 } }
  ),
  assignment(
    7,
    'writing-7',
    'Quick write: summer goals',
    'What is one goal you have for this summer, and how will you reach it?',
    { grading: { mode: 'ungraded' } }
  ),
];
