import type { McpServer, GetPromptResult } from '@modelcontextprotocol/server';
import { z } from 'zod';

const opt = (description: string) =>
  z.string().optional().describe(description);

export const REVIEW_LOOP =
  'Use the Spartboard skill if you have it. Before saving, show me a short plan (count, question types, depth-of-knowledge mix, and one line: "Align to MN standards? (optional)") and wait for my OK. Then save once, and finish with the 2-3 things I should double-check and where to find it in Spartboard. Don\'t paste the full content back to me.';

const line = (label: string, value: string | undefined) =>
  value?.trim() ? `\n${label}: ${value.trim()}` : '';

const message = (text: string): GetPromptResult => ({
  messages: [{ role: 'user', content: { type: 'text', text } }],
});

export function registerPrompts(server: McpServer): void {
  server.registerPrompt(
    'quiz_from_reading',
    {
      title: 'Quiz from a reading',
      description: 'Make a Spartboard quiz from a text you paste or attach.',
      argsSchema: z.object({
        reading: opt(
          'Paste the reading, or leave blank and attach it in chat.'
        ),
        grade: opt('Grade level, e.g. 7.'),
        questions: opt('How many questions. Default 10.'),
      }),
    },
    ({ reading, grade, questions }) =>
      message(
        `Make a Spartboard quiz from this reading. Base every question and answer on the text only.${line('Grade', grade)}${line('Questions', questions)}\n\n${REVIEW_LOOP}${reading?.trim() ? `\n\nReading:\n${reading.trim()}` : '\n\nI will attach or paste the reading next.'}`
      )
  );

  server.registerPrompt(
    'flashcards_from_vocab',
    {
      title: 'Flashcards from vocabulary',
      description: 'Make a Spartboard flashcard set from a word list or unit.',
      argsSchema: z.object({
        words: opt('Words or topic, e.g. "cell organelles".'),
        grade: opt('Grade level, e.g. 5.'),
      }),
    },
    ({ words, grade }) =>
      message(
        `Make a Spartboard flashcard set for these words.${line('Words or topic', words)}${line('Grade', grade)}\n\n${REVIEW_LOOP}`
      )
  );

  server.registerPrompt(
    'video_activity_from_youtube',
    {
      title: 'Video activity from YouTube',
      description:
        'Make a Spartboard video activity that pauses to ask questions.',
      argsSchema: z.object({
        youtube_url: opt('The YouTube link.'),
        grade: opt('Grade level.'),
        focus: opt('What students should take away.'),
      }),
    },
    ({ youtube_url, grade, focus }) =>
      message(
        `Make a Spartboard video activity.${line('Video', youtube_url)}${line('Grade', grade)}${line('Focus', focus)}\n\nIf you can't watch or read the transcript, ask me for the key moments and their times instead of guessing.\n\n${REVIEW_LOOP}`
      )
  );

  server.registerPrompt(
    'rubric_for_assignment',
    {
      title: 'Rubric for an assignment',
      description:
        'Make a Spartboard scoring rubric for a writing or project task.',
      argsSchema: z.object({
        assignment: opt('Describe the task students do.'),
        grade: opt('Grade level.'),
      }),
    },
    ({ assignment, grade }) =>
      message(
        `Make a Spartboard rubric for this assignment.${line('Assignment', assignment)}${line('Grade', grade)}\n\nBefore saving, show me the criteria and level names and wait for my OK. Then save once and tell me where to find it.`
      )
  );

  server.registerPrompt(
    'board_for_lesson',
    {
      title: 'Board for a lesson',
      description: 'Build a Spartboard classroom board for a lesson.',
      argsSchema: z.object({
        lesson: opt('What the class is doing, e.g. "partner reading".'),
        grade: opt('Grade level.'),
      }),
    },
    ({ lesson, grade }) =>
      message(
        `Build a Spartboard board for this lesson.${line('Lesson', lesson)}${line('Grade', grade)}\n\nUse the Spartboard skill if you have it. Read the board guide first, tell me your short plan, then build it and tell me what to check.`
      )
  );

  server.registerPrompt(
    'question_bank_for_unit',
    {
      title: 'Question bank for a unit',
      description: 'Make a Spartboard question bank for a unit or standards.',
      argsSchema: z.object({
        topic: opt('Unit or standards, e.g. "fractions".'),
        grade: opt('Grade level.'),
        questions: opt('How many questions. Default 20.'),
      }),
    },
    ({ topic, grade, questions }) =>
      message(
        `Make a Spartboard question bank for this unit.${line('Topic', topic)}${line('Grade', grade)}${line('Questions', questions)}\n\n${REVIEW_LOOP}`
      )
  );

  server.registerPrompt(
    'activity_wall_discussion',
    {
      title: 'Activity Wall for a discussion',
      description: 'Make a Spartboard Activity Wall where students respond.',
      argsSchema: z.object({
        prompt: opt('The question students answer.'),
        grade: opt('Grade level.'),
      }),
    },
    ({ prompt, grade }) =>
      message(
        `Make a Spartboard Activity Wall for this discussion.${line('Prompt', prompt)}${line('Grade', grade)}\n\nUse the Spartboard skill if you have it. Before saving, show me the prompt and settings and wait for my OK. Then save once and tell me where to find it.`
      )
  );

  server.registerPrompt(
    'mini_app_for_practice',
    {
      title: 'Mini-app for practice',
      description:
        'Make a Spartboard mini-app for students to practice a skill.',
      argsSchema: z.object({
        skill: opt('What students practice, e.g. "multiplying by 7".'),
        grade: opt('Grade level.'),
      }),
    },
    ({ skill, grade }) =>
      message(
        `Make a Spartboard mini-app for practicing this skill.${line('Skill', skill)}${line('Grade', grade)}\n\nUse the Spartboard skill if you have it. Before saving, describe what the app will do and wait for my OK. Then save once and tell me where to find it and what to try.`
      )
  );

  server.registerPrompt(
    'how_did_my_class_do',
    {
      title: 'How did my class do?',
      description:
        'Class-level results for one of your quizzes or video activities.',
      argsSchema: z.object({
        item: opt('Quiz or video activity name.'),
      }),
    },
    ({ item }) =>
      message(
        `How did my class do on ${item?.trim() ? `"${item.trim()}"` : 'my most recent quiz'}? Use the Spartboard skill if you have it. Name the 2-3 weakest questions and the likely misconception behind the most-picked wrong answer. Then offer, but don't start, a short reteach quiz on those skills.`
      )
  );
}
