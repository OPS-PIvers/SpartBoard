// Guided Learning views for the Playground on one full sample activity and class.

import React, { useState } from 'react';
import { GuidedLearningPlayer } from '@/components/widgets/GuidedLearning/components/GuidedLearningPlayer';
import { GuidedLearningResults } from '@/components/widgets/GuidedLearning/components/GuidedLearningResults';
import { GuidedLearningAIGenerator } from '@/components/widgets/GuidedLearning/components/GuidedLearningAIGenerator';
import { GuidedLearningStudio } from '@/components/widgets/GuidedLearning/components/studio/GuidedLearningStudio';
import { RESUME_PREFIX } from '@/components/widgets/GuidedLearning/components/player/useResume';
import { SharedBoardItemPanel } from '@/components/sharedBoard/SharedBoardItemGate';
import { ImportWizard } from '@/components/common/library/importer';
import { createGuidedLearningImportAdapter } from '@/components/widgets/GuidedLearning/adapters/guidedLearningImportAdapter';
import { toPublicStep } from '@/hooks/useGuidedLearningSession';
import type { GuidedLearningSet } from '@/types';
import { GL_SESSION_ID, GL_SET } from './playgroundGlData';
import { AutoClick, type AutoClickStep } from './playgroundAutoClick';

const noop = (): void => undefined;
const resolved = (): Promise<void> => Promise.resolve();
const fill = 'absolute inset-0 @container-size';

const OPEN_IN_PROGRESS: readonly AutoClickStep[] = [
  { selector: 'button[aria-expanded="false"]', text: 'In progress' },
];
const OPEN_QUESTIONS: readonly AutoClickStep[] = [
  { selector: 'button', text: 'Question results' },
];

/** Results while the assignment is open: the student groups, or Question results with Engagement. */
export const GlResultsScene: React.FC<{ questions?: boolean }> = ({
  questions = false,
}) => (
  <>
    <GuidedLearningResults
      set={GL_SET}
      sessionId={GL_SESSION_ID}
      onClose={noop}
    />
    <AutoClick steps={questions ? OPEN_QUESTIONS : OPEN_IN_PROGRESS} />
  </>
);

// What a student's player gets: steps without answer keys, as the student app passes them.
const STUDENT_SET = {
  ...GL_SET,
  steps: GL_SET.steps.map(toPublicStep),
} as unknown as GuidedLearningSet;

// Drops the saved place first so no Resume prompt covers the step.
const FreshPlayer: React.FC<{ start: string }> = ({ start }) => {
  useState(() => {
    try {
      window.localStorage.removeItem(RESUME_PREFIX + GL_SET.id);
    } catch {
      // storage blocked: the prompt may show
    }
    return null;
  });
  return (
    <GuidedLearningPlayer
      set={STUDENT_SET}
      startStepId={start}
      onAnswer={noop}
      onClose={noop}
    />
  );
};

export const GlPlayerScene: React.FC<{ start?: string }> = ({
  start = 'cloud',
}) => (
  <div className={`${fill} bg-slate-950`}>
    <FreshPlayer start={start} />
  </div>
);

export const GlQuestionScene: React.FC = () => (
  <GlPlayerScene start="q-condense" />
);

export const GlStudioScene: React.FC = () => (
  <GuidedLearningStudio
    set={GL_SET}
    meta={null}
    onClose={noop}
    onSave={resolved}
    initialStepId="cloud"
  />
);

export const GlCreateScene: React.FC = () => (
  <GuidedLearningAIGenerator
    onClose={noop}
    onGenerated={noop}
    mediaHome="drive"
  />
);

export const GlSharedScene: React.FC = () => (
  <SharedBoardItemPanel
    label="guided activity"
    onCopy={() => Promise.resolve('')}
    onCopied={noop}
  >
    <GuidedLearningPlayer set={GL_SET} revealAnswers />
  </SharedBoardItemPanel>
);

const IMPORT_ADAPTER = createGuidedLearningImportAdapter({
  save: resolved,
  renderPreview: () => null,
  readPages: () => Promise.reject(new Error('Not in the Playground.')),
});

export const GlImportScene: React.FC = () => (
  <ImportWizard<GuidedLearningSet>
    isOpen
    onClose={noop}
    adapter={IMPORT_ADAPTER}
  />
);
