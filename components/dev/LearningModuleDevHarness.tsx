// DEV-only: a Professional Learning module page with every activity Part kind at /learning-module-dev, for screenshots.
import React from 'react';
import { ModuleParts } from '@/components/professionalLearning/learn/ModuleView';
import {
  newModule,
  type LearningModule,
} from '@/config/professionalLearningModules';
import {
  parseProgress,
  type PartSession,
} from '@/config/professionalLearningDelivery';

const module: LearningModule = {
  ...newModule('dev-module', 'author@orono.k12.mn.us', 'Author', 1),
  title: 'Student data privacy',
  objective: 'Know what FERPA protects and how to handle student records.',
  hours: 2,
  status: 'published',
  parts: [
    {
      id: 'read',
      kind: 'link',
      title: 'Read the district policy',
      url: 'https://example.org',
      requirement: { kind: 'view' },
    },
    {
      id: 'quiz',
      kind: 'quiz',
      title: 'FERPA check',
      itemId: 'q1',
      requirement: { kind: 'score', minPercent: 80 },
    },
    {
      id: 'tour',
      kind: 'guided-learning',
      title: 'Tour the records screen',
      itemId: 'g1',
      requirement: { kind: 'submit' },
    },
    {
      id: 'sort',
      kind: 'mini-app',
      title: 'Sort the scenarios',
      itemId: 'a1',
      requirement: { kind: 'view' },
    },
    {
      id: 'terms',
      kind: 'flashcards',
      title: 'Key terms',
      itemId: 'f1',
      requirement: { kind: 'submit' },
    },
    {
      id: 'video',
      kind: 'video-activity',
      title: 'Watch the case study',
      itemId: 'v1',
      requirement: { kind: 'submit' },
    },
  ],
};

const session = (
  kind: string,
  itemId: string,
  variant = '',
  code: string | null = null
): PartSession => ({ kind, itemId, sessionId: `s-${itemId}`, variant, code });

const sessions = new Map<string, PartSession>([
  ['quiz', session('quiz', 'q1', '', 'ABC123')],
  ['tour', session('guided-learning', 'g1')],
  ['sort', session('mini-app', 'a1')],
  ['terms', session('flashcards', 'f1', 'check')],
  ['video', session('video-activity', 'v1')],
]);

const NOW = Date.now();
const DAY = 86_400_000;

/** ?step=0 shows the first Part open; 1 to 5 finish that many Parts (the quiz at 92%). */
export const LearningModuleDevHarness: React.FC = () => {
  const step = Number(new URLSearchParams(window.location.search).get('step'));
  const parts: Record<string, unknown> = {};
  module.parts.slice(0, step || 0).forEach((p, i) => {
    const at = NOW - (5 - i) * DAY;
    parts[p.id] = p.kind === 'quiz' ? { at, score: 92 } : { at };
  });
  return (
    <div className="h-screen [height:100dvh] overflow-y-auto bg-slate-50 pb-16">
      <main className="mx-auto max-w-3xl px-4 py-8">
        <ModuleParts
          module={module}
          progress={step ? parseProgress(module.id, { parts }) : undefined}
          dueAt={null}
          now={NOW}
          onClose={() => undefined}
          sessions={sessions}
        />
      </main>
    </div>
  );
};
