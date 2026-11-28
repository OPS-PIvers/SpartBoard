import type {
  AiLevelContent,
  AiQuestionPhase,
  AiScalePreset,
  AiScalePresetId,
  AiTaskGroup,
  AiTerm,
} from '@/types';

// Verbatim from the district "OPS Responsible AI Use Guidelines" doc; source typos are kept on purpose.

export const AI_POLICY_LINE =
  "Any work created or significantly altered with AI that is submitted as the student's own original work or to misrepresent the students' skills-based proficiency without proper citation falls under building policy for Academic Dishonesty.";

const FREE_VALUE =
  'We value **authentic skill development** and **meaningful human connections** through independent demonstration and social collaboration.';
const ASSISTED_VALUE =
  'We value **student independence** and **original thinking** with the use of supportive tools and strategic scaffolds for age appropriate development.';
const ENHANCED_VALUE =
  'We value **transparent** and **authentic** demonstrations of learning while maintaining academic integrity.';
const EMPOWERED_VALUE =
  'We value **extending learning** opportunities for all students beyond their current proficiency in order to develop new competencies.';

const LEVEL_BASE = {
  free: {
    id: 'free',
    title: 'AI Free',
    subtitle: 'Intentional student-only skill demonstration',
    headerColor: '#F4A3A8',
    bodyColor: '#FDE3E4',
    icon: 'Ban',
  },
  assisted: {
    id: 'assisted',
    title: 'AI Assisted',
    subtitle: 'Student uses AI for tasks unrelated to assessed skill',
    headerColor: '#FF9A4D',
    bodyColor: '#FFE1CC',
    icon: 'Lightbulb',
  },
  enhanced: {
    id: 'enhanced',
    title: 'AI Enhanced',
    subtitle: 'Student uses AI to help demonstrate assessed skill',
    headerColor: '#F7E27A',
    bodyColor: '#FFF8D6',
    icon: 'Sparkles',
  },
  empowered: {
    id: 'empowered',
    title: 'AI Empowered',
    subtitle: 'Student uses AI for skill replacement as enrichment',
    headerColor: '#A8DDA0',
    bodyColor: '#E6F6E2',
    icon: 'Rocket',
  },
} as const satisfies Record<
  string,
  Pick<
    AiLevelContent,
    'id' | 'title' | 'subtitle' | 'headerColor' | 'bodyColor' | 'icon'
  >
>;

const OPS_LEVELS: AiLevelContent[] = [
  {
    ...LEVEL_BASE.free,
    valueStatement: FREE_VALUE,
    studentValue:
      'We value you showing your thinking skills and building connections through working on your own and with others.',
    expectation: 'Student should not use AI for any steps in this activity',
  },
  {
    ...LEVEL_BASE.assisted,
    valueStatement: ASSISTED_VALUE,
    studentValue:
      'We value your individual learning journey with AI as a supporting tool, not a replacement for your thinking.',
    expectation:
      'Student can use AI for brainstorming, idea generation, and spelling or grammar revision.\n\nStudent is able to demonstrate proficiency without AI assistance.',
  },
  {
    ...LEVEL_BASE.enhanced,
    valueStatement: ENHANCED_VALUE,
    studentValue:
      'We value honesty about how AI helped you learn or demonstrate your learning while maintaining the integrity of your work.',
    expectation:
      'Student can use AI to help demonstrate the skill or content-knowledge being assessed\n\nStudent is able to cite or explain how AI assisted in demonstrating proficiency.',
  },
  {
    ...LEVEL_BASE.empowered,
    valueStatement: EMPOWERED_VALUE,
    studentValue:
      'We value using AI to help you reach beyond what you already know and develop new abilities.',
    expectation:
      'Student uses AI to complete a task that extends beyond the classroom activity and/or may be beyond the current level of proficiency in order to create additional learning opportunities.',
  },
];

const OMS_LEVELS: AiLevelContent[] = [
  {
    ...LEVEL_BASE.free,
    valueStatement: FREE_VALUE,
    when: 'Student **may not use AI** at any point before, during, or after the learning process.',
    iCan: [
      'I can explain my steps, thinking, or attempts throughout the process to demonstrate how my ideas evolved.',
      'I ask questions that go beyond "How do I do this?" to "What if we tried it this way?" or "How does this connect to..."?',
      'I support my unique opinions with facts and data to ensure my work reflects my own voice, experiences, and research.',
      'I can explain what was easy, what was hard, and what I want to improve next time.',
      'I can connect my ideas with those of other students to create something better than we could have done alone.',
    ],
  },
  {
    ...LEVEL_BASE.assisted,
    valueStatement: ASSISTED_VALUE,
    when: 'Student may use AI **after the learning process** with instructor-approved uses.',
    iCan: [
      'I can be clear and honest about when and how I use AI to support my learning process.',
      'I can determine when and when not to accept AI-generated information.',
      'I can check AI-edited materials with other sources and my own knowledge.',
      'I can clearly identify my own unique perspective, experience, and voice in everything that I create.',
      'I can use AI for secondary tasks (like formatting and spelling) so I can focus my energy on the core skill.',
    ],
  },
  {
    ...LEVEL_BASE.enhanced,
    valueStatement: ENHANCED_VALUE,
    when: 'Student may use AI **before**, **during, or after the learning process** with instructor-approved uses.',
    iCan: [
      'I can use AI to brainstorm, outline, or explain complex concepts and explain how core ideas and created work remain my own.',
      'I can clearly explain which parts of my work were generated by my own brain and which parts were assisted by a tool.',
      'I can describe the specific instructions I gave AI why I chose those prompts to help my learning.',
      'I can explain how AI helped me understand the topic better, rather than just using it to finish the task faster.',
      'I can discuss any part of my work in detail, showing that I fully understand the material regardless of the tools I used.',
    ],
  },
];

export const AI_SCALE_PRESETS: Record<AiScalePresetId, AiScalePreset> = {
  'ops-4': { id: 'ops-4', label: 'OPS 4-level scale', levels: OPS_LEVELS },
  'oms-3': { id: 'oms-3', label: 'OMS Three Pillars', levels: OMS_LEVELS },
};

export const DEFAULT_AI_SCALE_PRESET: AiScalePresetId = 'ops-4';

// Group headers are placeholders until the district confirms them (plan §8).
const tasks = (groupId: string, labels: string[]) =>
  labels.map((label, i) => ({ id: `${groupId}-${i + 1}`, label }));

export const DEFAULT_AI_TASK_GROUPS: AiTaskGroup[] = [
  {
    id: 'writing',
    label: 'Writing',
    tasks: tasks('writing', [
      'Topic/genre selection',
      'Outline',
      'Research',
      'Grammar/ Spell-check',
      'Draft',
      'Feedback',
      'Revise',
    ]),
  },
  {
    id: 'projects',
    label: 'Projects & presentations',
    tasks: tasks('projects', [
      'Brainstorm',
      'Plan',
      'Research',
      'Creation',
      'Feedback',
      'Speech or discussion preparation',
      'Slide creation',
    ]),
  },
  {
    id: 'learning',
    label: 'Learning support',
    tasks: tasks('learning', [
      'Explain a topic',
      'Tutor',
      'Give examples/ non-examples',
      'Review',
      'Level text',
      'Summarize reading',
      'Translate',
    ]),
  },
  {
    id: 'organization',
    label: 'Organization',
    tasks: tasks('organization', [
      'Break down tasks',
      'Timeline development',
      'Organize & Summarize notes',
    ]),
  },
  {
    id: 'creative',
    label: 'Creative / media',
    tasks: tasks('creative', [
      'Idea generation',
      'Image generation',
      'Media generation (audio, slides, music, video, etc)',
    ]),
  },
];

export const AI_TASK_LIST_HINT =
  "Please keep in mind that if you only tell students what they can't do, they won't know what they can do.";

export const AI_TERMS_PILLARS = [
  'Use AI as a Strategic Scaffold',
  'Discerning Judgement',
  'Practice Attribution',
] as const;

// Definitions are drafts awaiting district review (PT-341) before the widget opens to teachers.
export const DEFAULT_AI_TERMS: AiTerm[] = [
  {
    id: 'prompt',
    term: 'Prompt',
    definition:
      'The instructions or question you type to tell AI what you want.',
  },
  {
    id: 'context',
    term: 'Context (engineering)',
    definition:
      "The background information you give AI (who it's for, the goal, examples) so its answer fits your situation.",
  },
  {
    id: 'iterate',
    term: 'Iterate',
    definition:
      'To try, look at the result, and improve your prompt or work again and again.',
  },
  {
    id: 'character-consistency',
    term: 'Character consistency',
    definition:
      'Keeping a character, style, or voice the same every time AI creates something new.',
  },
  {
    id: 'steer',
    term: 'Steer',
    definition:
      'To guide AI toward what you want by adding details, corrections, or limits.',
  },
  {
    id: 'tasks',
    term: 'Tasks (individual steps)',
    definition: 'The small single steps a bigger job is broken into.',
  },
  {
    id: 'phases',
    term: 'Phases (groups of tasks)',
    definition:
      'Groups of related steps that together finish one part of a project.',
  },
  {
    id: 'attribution',
    term: 'Attribution',
    definition:
      'Saying clearly which parts of your work AI helped with and how.',
  },
  {
    id: 'transparency',
    term: 'Transparency',
    definition: 'Being open and honest about how you used AI.',
  },
  {
    id: 'bias',
    term: 'Bias',
    definition:
      "When AI's answers unfairly favor or leave out certain people, ideas, or viewpoints because of the data it learned from.",
  },
  {
    id: 'generic',
    term: 'Generic',
    definition:
      'Plain, predictable, "could be about anything" output that lacks your own ideas or voice.',
  },
  {
    id: 'align',
    term: 'Align',
    definition:
      'To check that the AI output matches your goal, your assignment, and your values.',
  },
  {
    id: 'outcome',
    term: 'Outcome',
    definition: 'The final result you are trying to create or reach.',
  },
  {
    id: 'mock-up',
    term: 'Mock up & prototype',
    definition:
      'A rough early version of an idea used to test and improve it before making the final product.',
  },
];

export const AI_QUESTIONS_HEADING = 'Important Questions to Ask Myself:';

export const DEFAULT_AI_QUESTION_PHASES: AiQuestionPhase[] = [
  {
    id: 'intent',
    title: 'Intent & Goal Setting',
    subtitle: 'Before You Prompt',
    color: '#B8900A',
    questions: [
      {
        id: 'intent-1',
        text: 'What specific task am I asking AI to support, and why? Am I seeking brainstorming, structural feedback, or technical assistance?',
      },
      {
        id: 'intent-2',
        label: 'Value-Add',
        text: 'What unique perspective, emotion, or core direction do I need to supply before inviting AI into the process?',
      },
      {
        id: 'intent-3',
        label: 'Tool Fit',
        text: 'Is generative AI the best partner for this step, or would sketching on paper, searching a library, or talking to a team member yield a better result?',
      },
    ],
  },
  {
    id: 'prompt',
    title: 'Prompt Strategy & Iteration',
    subtitle: 'During Interactivity',
    color: '#8C7DBE',
    questions: [
      {
        id: 'prompt-1',
        label: 'Pre-Steering',
        text: 'What generic tropes or clichés will AI likely default to, and how can I write my prompt to avoid them?',
      },
      {
        id: 'prompt-2',
        label: 'Coaching',
        text: 'Am I treating AI like a search engine or an answer generator, or am I guiding it like a peer in a creative workspace?',
      },
      {
        id: 'prompt-3',
        label: 'Refinement',
        text: 'How did altering my prompt change the output, and what did that shift teach me about my own request?',
      },
    ],
  },
  {
    id: 'discernment',
    title: 'Discernment & Critical Evaluation',
    subtitle: 'Analyzing Output',
    color: '#8C7DBE',
    questions: [
      {
        id: 'discernment-1',
        label: 'Verification',
        text: 'Which facts, claims, or citations in this response need independent verification before I rely on them?',
      },
      {
        id: 'discernment-2',
        label: 'Anchoring Check',
        text: 'Am I favoring this idea simply because AI generated it first, or is it genuinely the strongest option for my project?',
      },
      {
        id: 'discernment-3',
        label: 'Quality Filter',
        text: 'Where is the output surface-level or predictable, and where does it actually offer a useful spark?',
      },
    ],
  },
  {
    id: 'ownership',
    title: 'Ownership & Voice',
    subtitle: 'Transforming Output',
    color: '#A9BDEB',
    questions: [
      {
        id: 'ownership-1',
        label: 'Voice Alignment',
        text: "Does this work sound like an authentic expression of my team's vision, or does it sound like standard machine-generated prose?",
      },
      {
        id: 'ownership-2',
        label: 'Transformation',
        text: 'What deliberate additions, edits, or human nuances did I make to transform the raw output into a finished product?',
      },
      {
        id: 'ownership-3',
        label: 'Defense',
        text: 'If challenged on any portion of this work, can I explain the reasoning behind the choice in my own words?',
      },
    ],
  },
  {
    id: 'reflection',
    title: 'Self-Reflection & Growth',
    subtitle: 'Post-Task',
    color: '#A8C2C4',
    questions: [
      {
        id: 'reflection-1',
        label: 'Cognitive Shift',
        text: 'Did using AI force me to think deeper about my subject, or did it encourage me to switch on "cognitive autopilot"?',
      },
      {
        id: 'reflection-2',
        label: 'Efficiency vs. Depth',
        text: 'Where did AI save me time, and did that saved time go back into higher-level creative or critical thinking?',
      },
      {
        id: 'reflection-3',
        label: 'Skill Transfer',
        text: 'What prompt adjustment or evaluation habit worked best today that I should carry into my next collaborative project?',
      },
    ],
  },
];
