// DEV-only: Guided Learning sets for /library-page-dev?section=guided-learning.
import { useMemo, useState } from 'react';
import type {
  GuidedLearningAssignment,
  GuidedLearningSet,
  GuidedLearningSetMetadata,
} from '@/types';
import type { UseGuidedLearningResult } from '@/hooks/useGuidedLearning';
import type { UseGuidedLearningAssignmentsResult } from '@/hooks/useGuidedLearningAssignments';
import { suggestDuplicateTitle } from '@/components/common/library/libraryDuplicate';
import type { GuidedLearningSectionSource } from '@/components/libraryPage/GuidedLearningSection';

const DAY = 86_400_000;
const NOW = Date.now();

const slide = (bg: string, fg: string, label: string): string =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><rect width="1280" height="720" fill="${bg}"/><circle cx="420" cy="360" r="190" fill="${fg}" opacity="0.85"/><rect x="700" y="210" width="380" height="300" rx="28" fill="#ffffff" opacity="0.8"/><text x="640" y="660" font-family="Lexend, sans-serif" font-size="44" fill="#0f172a" text-anchor="middle">${label}</text></svg>`
  )}`;

const SPECS: {
  title: string;
  mode: GuidedLearningSet['mode'];
  bg: string;
  fg: string;
  days: number;
  steps: string[];
}[] = [
  {
    title: 'Parts of a Plant Cell',
    mode: 'structured',
    bg: '#dcfce7',
    fg: '#16a34a',
    days: 0,
    steps: ['Cell wall', 'Chloroplast', 'Nucleus', 'Vacuole'],
  },
  {
    title: 'Reading a Topographic Map: contour lines, elevation and slope',
    mode: 'guided',
    bg: '#fef3c7',
    fg: '#b45309',
    days: 2,
    steps: ['Contour line', 'Index contour', 'Steep slope'],
  },
  {
    title: 'The Water Cycle',
    mode: 'explore',
    bg: '#dbeafe',
    fg: '#2563eb',
    days: 6,
    steps: ['Evaporation', 'Condensation', 'Precipitation', 'Collection'],
  },
  {
    title: 'Labeling the Human Heart',
    mode: 'structured',
    bg: '#fee2e2',
    fg: '#dc2626',
    days: 12,
    steps: ['Left atrium', 'Right ventricle', 'Aorta'],
  },
  {
    title: 'Ancient Egypt Timeline',
    mode: 'guided',
    bg: '#ede9fe',
    fg: '#7c3aed',
    days: 30,
    steps: ['Old Kingdom', 'Middle Kingdom', 'New Kingdom'],
  },
  {
    title: 'Fractions on a Number Line',
    mode: 'structured',
    bg: '#e0f2fe',
    fg: '#0891b2',
    days: 45,
    steps: ['One half', 'One quarter'],
  },
];

const fullSet = (i: number): GuidedLearningSet => {
  const spec = SPECS[i];
  const image = slide(spec.bg, spec.fg, spec.title.split(':')[0]);
  return {
    id: `gl-fixture-${i}`,
    title: spec.title,
    imageUrls: [image],
    mode: spec.mode,
    createdAt: NOW - (spec.days + 20) * DAY,
    updatedAt: NOW - spec.days * DAY,
    steps: spec.steps.map((label, j) => ({
      id: `gl-fixture-${i}-s${j}`,
      xPct: 22 + j * 18,
      yPct: 35 + (j % 2) * 25,
      imageIndex: 0,
      label,
      interactionType: 'text-popover',
      text: `This is the ${label.toLowerCase()}.`,
    })),
  };
};

const SETS = SPECS.map((_, i) => fullSet(i));

const metaOf = (set: GuidedLearningSet): GuidedLearningSetMetadata => ({
  id: set.id,
  title: set.title,
  stepCount: set.steps.length,
  mode: set.mode,
  imageUrl: set.imageUrls[0] ?? '',
  driveFileId: `drive-${set.id}`,
  createdAt: set.createdAt,
  updatedAt: set.updatedAt,
  folderId: null,
});

// One open assignment, so deleting "Parts of a Plant Cell" warns first.
const ASSIGNMENTS: GuidedLearningAssignment[] = [
  {
    id: 'gla-fixture-0',
    setId: 'gl-fixture-0',
    setTitle: SPECS[0].title,
    sessionId: 'gls-fixture-0',
    teacherUid: 'mock-user-id',
    status: 'active',
    createdAt: NOW - DAY,
    updatedAt: NOW - DAY,
  },
];

export const useFixtureGuidedLearning = (
  empty: boolean
): GuidedLearningSectionSource => {
  const [store, setStore] = useState<GuidedLearningSet[]>(empty ? [] : SETS);
  const library = useMemo<UseGuidedLearningResult>(() => {
    const byFile = (driveFileId: string) =>
      store.find((s) => `drive-${s.id}` === driveFileId);
    const save = (set: GuidedLearningSet) => {
      const saved = { ...set, updatedAt: Date.now() };
      setStore((list) => [saved, ...list.filter((s) => s.id !== set.id)]);
      return saved;
    };
    return {
      sets: [...store].sort((a, b) => b.updatedAt - a.updatedAt).map(metaOf),
      buildingSets: [],
      loading: false,
      buildingLoading: false,
      error: null,
      isDriveConnected: true,
      saveSet: (set) => Promise.resolve(metaOf(save(set))),
      loadSetData: (driveFileId) => {
        const set = byFile(driveFileId);
        return set
          ? Promise.resolve(set)
          : Promise.reject(new Error('Set not found'));
      },
      deleteSet: (setId) => {
        setStore((list) => list.filter((s) => s.id !== setId));
        return Promise.resolve();
      },
      duplicateSet: (source) => {
        const original = store.find((s) => s.id === source.id);
        if (!original) return Promise.reject(new Error('Set not found'));
        const copy = save({
          ...original,
          id: crypto.randomUUID(),
          title: suggestDuplicateTitle(original.title),
        });
        return Promise.resolve(metaOf(copy));
      },
      saveBuildingSet: () => Promise.resolve(),
      deleteBuildingSet: () => Promise.resolve(),
      watchSetRevision: () => () => () => undefined,
      duplicateBuildingSet: () =>
        Promise.reject(new Error('Not on the dev page')),
    };
  }, [store]);
  const [assignments, setAssignments] = useState<GuidedLearningAssignment[]>(
    empty ? [] : ASSIGNMENTS
  );
  const archive = useMemo<UseGuidedLearningAssignmentsResult>(
    () => ({
      assignments,
      loading: false,
      error: null,
      hasOlder: false,
      showOlder: () => undefined,
      createAssignment: (input) => {
        const now = Date.now();
        const created: GuidedLearningAssignment = {
          ...input,
          id: input.sessionId,
          teacherUid: 'mock-user-id',
          status: 'active',
          createdAt: now,
          updatedAt: now,
        };
        setAssignments((list) => [created, ...list]);
        return Promise.resolve(created);
      },
      archiveAssignment: () => Promise.resolve(),
      unarchiveAssignment: () => Promise.resolve(),
      deleteAssignment: () => Promise.resolve(),
      publishAssignmentScores: () => Promise.resolve({ responsesUpdated: 0 }),
      unpublishAssignmentScores: () => Promise.resolve(),
      setAssignmentClasses: () => Promise.resolve(),
    }),
    [assignments]
  );
  return {
    library,
    archive,
    // A sandbox id, so assigning skips the per-student targets call.
    createSession: () =>
      Promise.resolve(
        `${window.location.origin}/guided-learning/tour-sandbox-${crypto.randomUUID()}`
      ),
  };
};
