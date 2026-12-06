import { defineFixtures, userPath } from './types';
import { STRESS, range } from './stress';
import type {
  GuidedLearningAssignment,
  GuidedLearningSetMetadata,
} from '@/types';
import {
  GL_ASSIGNMENT,
  GL_LIBRARY,
  GL_PROGRESS,
  GL_RESPONSES,
  GL_SESSION_DOC,
  GL_SESSION_ID,
  GL_SLIDES,
} from '@/components/dev/playgroundGlData';

type Docs = Record<string, Record<string, unknown>>;

const libraryDocs = (
  sets: GuidedLearningSetMetadata[],
  assignments: GuidedLearningAssignment[]
): Docs => ({
  ...Object.fromEntries(
    sets.map((s) => [userPath(`guided_learning/${s.id}`), { ...s }])
  ),
  ...Object.fromEntries(
    assignments.map((a) => [
      userPath(`guided_learning_assignments/${a.id}`),
      { ...a },
    ])
  ),
});

// The session and its answers, which Results and the monitor read.
const SESSION_DOCS: Docs = {
  [`guided_learning_sessions/${GL_SESSION_ID}`]: { ...GL_SESSION_DOC },
  ...Object.fromEntries(
    GL_RESPONSES.map((r) => [
      `guided_learning_sessions/${GL_SESSION_ID}/responses/${r.studentAnonymousId}`,
      { ...r },
    ])
  ),
  ...Object.fromEntries(
    Object.entries(GL_PROGRESS).map(([uid, progress]) => [
      `guided_learning_sessions/${GL_SESSION_ID}/progress/${uid}`,
      { ...progress },
    ])
  ),
};

const T0 = Date.UTC(2026, 8, 1, 14, 0);
const STRESS_SETS: GuidedLearningSetMetadata[] = range(
  STRESS.itemCount,
  (i) => ({
    id: `stress-gl-${i}`,
    title: i % 2 === 0 ? STRESS.title : STRESS.word,
    stepCount: i === 0 ? 120 : 4 + i,
    mode: 'structured',
    imageUrl: GL_SLIDES[i % GL_SLIDES.length],
    driveFileId: `drive-stress-gl-${i}`,
    createdAt: T0 - i * 86_400_000,
    updatedAt: T0 - i * 86_400_000,
  })
);

export const guidedLearningFixtures = defineFixtures<'guided-learning'>({
  empty: {
    config: { view: 'library', playerSetId: null, resultsSessionId: null },
  },
  typical: {
    firestoreDocs: {
      ...libraryDocs(GL_LIBRARY, [GL_ASSIGNMENT]),
      ...SESSION_DOCS,
    },
    config: {
      view: 'library',
      playerSetId: null,
      resultsSessionId: null,
      libraryViewMode: 'grid',
    },
  },
  stress: {
    customTitle: STRESS.title,
    firestoreDocs: {
      ...libraryDocs(STRESS_SETS, [GL_ASSIGNMENT]),
      ...SESSION_DOCS,
    },
    config: {
      view: 'library',
      playerSetId: null,
      resultsSessionId: null,
      libraryViewMode: 'list',
    },
  },
});
