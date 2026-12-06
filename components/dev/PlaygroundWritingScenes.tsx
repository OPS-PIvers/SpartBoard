// The Playground's Writing views: the real library and editor on the sample assignments.
import React, { useMemo } from 'react';
import type { WidgetData, WritingAssignmentDefinition } from '@/types';
import { WritingManager } from '@/components/widgets/Writing/components/WritingManager';
import { WritingEditorModal } from '@/components/widgets/Writing/components/WritingEditorModal';
import { STRESS } from './widgetGrader/fixtures/stress';
import { HARNESS_UID } from './widgetGrader/fixtures/types';
import {
  WRITING_SAMPLE_ASSIGNMENTS,
  WRITING_SAMPLE_FOLDERS,
} from './widgetGrader/fixtures/writingSamples';

const noop = (): void => undefined;

const LIBRARY_WIDGET: WidgetData = {
  id: 'playground-writing-library',
  type: 'writing',
  x: 0,
  y: 0,
  w: 900,
  h: 600,
  z: 1,
  flipped: false,
  config: { view: 'manager', managerTab: 'library' },
};

/** The real Writing library, read from the Frame's seeded assignments and folders. */
export const WritingLibraryScene: React.FC = () => (
  <WritingManager widget={LIBRARY_WIDGET} />
);

const editorSample = (): WritingAssignmentDefinition => {
  const sample = WRITING_SAMPLE_ASSIGNMENTS[1];
  return new URLSearchParams(window.location.search).get('fixture') === 'stress'
    ? {
        ...sample,
        title: STRESS.title,
        prompt: `${STRESS.sentence} ${STRESS.word}`,
      }
    : sample;
};

/** The editor open on an argument essay with two sources and a rubric, over the library. */
export const WritingEditorScene: React.FC = () => {
  const assignment = useMemo(() => editorSample(), []);
  return (
    <>
      <WritingLibraryScene />
      <WritingEditorModal
        isOpen
        assignment={assignment}
        folders={WRITING_SAMPLE_FOLDERS}
        teacherUid={HARNESS_UID}
        onSave={() => Promise.resolve()}
        onClose={noop}
      />
    </>
  );
};
