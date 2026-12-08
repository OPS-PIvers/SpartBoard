import type { AiInputKind } from '@/config/aiModels';

export type AiTier = 'advanced' | 'standard';

export interface AiIntegration {
  id: string;
  label: string;
  description: string;
  group: string;
  tier: AiTier;
  inputs: readonly AiInputKind[];
  /** Runs when the AI tab names no model and allows this one; absent = the tier's Gemini model. */
  defaultModel?: string;
  /** Never switched to Gemini on its own; with no usable model the call fails. */
  noFallback?: true;
}

// Every server model call names one of these ids; tiers and inputs must match functions/src/aiIntegrations.ts (aiIntegrationsParity test).
export const AI_INTEGRATIONS: readonly AiIntegration[] = [
  {
    id: 'quiz',
    label: 'Quiz generation',
    description: 'Drafts quiz questions from a topic in the quiz editor.',
    group: 'Quizzes',
    tier: 'standard',
    inputs: ['text'],
  },
  {
    id: 'quiz-document-import',
    label: 'Quiz import from a document',
    description:
      'Reads a PDF or Word test into quiz questions. Word files always use Gemini.',
    group: 'Quizzes',
    tier: 'standard',
    inputs: ['pdf', 'docx'],
  },
  {
    id: 'quiz-stimulus-ocr',
    label: 'OCR: read-aloud passages',
    description:
      'Reads the text of a scanned reading passage so a quiz can read it aloud.',
    group: 'Quizzes',
    tier: 'standard',
    inputs: ['pdf', 'image'],
  },
  {
    id: 'quiz-translation',
    label: 'Quiz translation',
    description: 'Translates a quiz into a student’s language.',
    group: 'Quizzes',
    tier: 'advanced',
    inputs: ['text'],
  },
  {
    id: 'speech-to-text-transcribe',
    label: 'Speech to text transcription',
    description:
      'Turns each phrase a student dictates into text when the paid engine is on. Always uses Gemini.',
    group: 'Quizzes',
    tier: 'standard',
    inputs: ['audio'],
  },
  {
    id: 'speech-to-text-tidy',
    label: 'Speech to text tidy-up',
    description:
      'Adds punctuation and capitals to dictated text without changing a word.',
    group: 'Quizzes',
    tier: 'standard',
    inputs: ['text'],
  },
  {
    id: 'response-translation',
    label: 'Student answer translation',
    description: 'Translates a student’s written answer into English.',
    group: 'Quizzes',
    tier: 'standard',
    inputs: ['text'],
  },
  {
    id: 'paper-handwriting',
    label: 'OCR: handwritten answers',
    description:
      'Reads handwritten answers from scanned paper quizzes. Its tier comes from the Handwritten Answers setting.',
    group: 'Quizzes',
    tier: 'standard',
    inputs: ['image'],
  },
  {
    id: 'video-activity',
    label: 'Video activity questions',
    description:
      'Watches a YouTube video and writes questions. Always uses Gemini.',
    group: 'Video',
    tier: 'standard',
    inputs: ['video'],
  },
  {
    id: 'video-transcription',
    label: 'Video audio transcription',
    description:
      'The alternate video path that listens to the audio. Always uses Gemini.',
    group: 'Video',
    tier: 'standard',
    inputs: ['video'],
  },
  {
    id: 'video-activity-recommend',
    label: 'Video recommendations',
    description: 'Suggests a YouTube video for a topic.',
    group: 'Video',
    tier: 'standard',
    inputs: ['text'],
  },
  {
    id: 'guided-learning',
    label: 'Guided Learning from images',
    description: 'Builds a guided learning activity from uploaded images.',
    group: 'Guided Learning',
    tier: 'advanced',
    inputs: ['image'],
  },
  {
    id: 'guided-learning-step-text',
    label: 'Guided Learning step text',
    description:
      'Writes the text for each recorded step in the recorder and live tours.',
    group: 'Guided Learning',
    tier: 'advanced',
    inputs: ['image'],
  },
  {
    id: 'web-tour-writing',
    label: 'Web tour writing',
    description:
      'Writes step titles and tips for a recorded web tour from its pictures.',
    group: 'Guided Learning',
    tier: 'advanced',
    inputs: ['image'],
    defaultModel: 'claude-sonnet-5-5',
    noFallback: true,
  },
  {
    id: 'help-center-details',
    label: 'Help Center details',
    description:
      'Writes the title, description and settings for a tour in Admin Settings > Help Center.',
    group: 'Guided Learning',
    tier: 'standard',
    inputs: ['text'],
    defaultModel: 'claude-sonnet-5-5',
  },
  {
    id: 'plc-meeting-transcribe',
    label: 'PLC meeting transcription',
    description:
      'Turns a meeting recording into a transcript. Always uses Gemini.',
    group: 'PLC',
    tier: 'advanced',
    inputs: ['audio'],
  },
  {
    id: 'plc-meeting-summary',
    label: 'PLC meeting notes',
    description: 'Writes meeting notes and action items from the transcript.',
    group: 'PLC',
    tier: 'advanced',
    inputs: ['text'],
  },
  {
    id: 'plc-goal-coach',
    label: 'PLC goal coach',
    description: 'Checks a team goal against the SMART goal rubric.',
    group: 'PLC',
    tier: 'standard',
    inputs: ['text'],
  },
  {
    id: 'flashcards',
    label: 'Flashcards generation',
    description: 'Drafts flashcards from a topic in the set editor.',
    group: 'Import',
    tier: 'standard',
    inputs: ['text'],
  },
  {
    id: 'flashcards-import',
    label: 'Flashcards from an import',
    description: 'Makes flashcards from an imported page or document.',
    group: 'Import',
    tier: 'standard',
    inputs: ['text'],
  },
  {
    id: 'activity-wall-import',
    label: 'Activity Wall from an import',
    description:
      'Writes an Activity Wall prompt from an imported page or document.',
    group: 'Import',
    tier: 'standard',
    inputs: ['text'],
  },
  {
    id: 'rubric-import',
    label: 'Rubric import',
    description:
      'Reads a rubric from a PDF, Word file, picture or page. Word files always use Gemini.',
    group: 'Import',
    tier: 'standard',
    inputs: ['text', 'pdf', 'docx', 'image'],
  },
  {
    id: 'mini-app',
    label: 'Mini apps',
    description: 'Writes the code for a mini app from a description.',
    group: 'Board and widgets',
    tier: 'advanced',
    inputs: ['text'],
  },
  {
    id: 'poll',
    label: 'Smart poll',
    description: 'Drafts a poll question and options from a topic.',
    group: 'Board and widgets',
    tier: 'standard',
    inputs: ['text'],
  },
  {
    id: 'dashboard-layout',
    label: 'Magic Layout',
    description: 'Picks and places widgets for a lesson description.',
    group: 'Board and widgets',
    tier: 'standard',
    inputs: ['text'],
  },
  {
    id: 'instructional-routine',
    label: 'Instructional routines',
    description: 'Drafts a classroom routine and its steps.',
    group: 'Board and widgets',
    tier: 'standard',
    inputs: ['text'],
  },
  {
    id: 'ocr',
    label: 'OCR: camera and drawings',
    description: 'Reads text from a drawing, webcam picture or image.',
    group: 'Board and widgets',
    tier: 'standard',
    inputs: ['image'],
  },
];
