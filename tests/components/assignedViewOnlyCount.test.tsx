import type React from 'react';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  MiniAppAssignment,
  QuizAssignment,
  VideoActivityAssignment,
} from '@/types';
import { RunAssignedTab } from '@/components/common/library/assigned/RunAssignedTab';
import { QuizAssignedTab } from '@/components/widgets/QuizWidget/components/QuizAssignedTab';
import { VideoActivityAssignedTab } from '@/components/widgets/VideoActivityWidget/components/VideoActivityAssignedTab';
import { invalidateSessionViewCount } from '@/hooks/useSessionViewCount';
import { miniAppAssignedInput } from '@/utils/assignedAdapters';

const h = vi.hoisted(() => ({
  tracking: true,
  views: 3,
  counted: [] as string[],
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 't1' },
    featurePermissions: [],
    globalPermissions: [],
    selectedBuildings: [],
    canAccessFeature: (id: string) =>
      id === 'share-link-tracking' ? h.tracking : false,
  }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', async (orig) => ({
  ...(await orig<typeof import('firebase/firestore')>()),
  collection: (_db: unknown, ...segs: string[]) => segs.join('/'),
  doc: (_db: unknown, ...segs: string[]) => segs.join('/'),
  onSnapshot: () => () => undefined,
  getCountFromServer: (path: string) => {
    h.counted.push(path);
    return Promise.resolve({ data: () => ({ count: h.views }) });
  },
}));

const NOW = Date.now();
const common = {
  id: 'a1',
  teacherUid: 't1',
  status: 'active',
  createdAt: NOW - 86_400_000,
  updatedAt: NOW,
  mode: 'view-only',
} as const;
const empty = { emptyTitle: 'Nothing active', emptySub: 'Assign one.' };
const fns = (...names: string[]) =>
  Object.fromEntries(names.map((n) => [n, vi.fn()])) as never;

const quiz = (split: boolean) => (
  <QuizAssignedTab
    assignments={
      [
        { ...common, quizId: 'q1', quizTitle: 'Cells' },
      ] as unknown as QuizAssignment[]
    }
    loading={false}
    quizzes={[]}
    rosters={[]}
    lifecycle={fns(
      'pauseAssignment',
      'resumeAssignment',
      'deactivateAssignment',
      'reopenAssignment'
    )}
    {...empty}
    onMonitor={vi.fn()}
    onResults={vi.fn()}
    legacyPrimary={() => null}
    menu={() => []}
    page={split}
  />
);
const video = (split: boolean) => (
  <VideoActivityAssignedTab
    assignments={
      [
        {
          ...common,
          activityId: 'v1',
          activityTitle: 'Cells',
          sessionSettings: {},
        },
      ] as unknown as VideoActivityAssignment[]
    }
    loading={false}
    rosters={[]}
    lifecycle={fns('pause', 'resume', 'end', 'reopen')}
    {...empty}
    onMonitor={vi.fn()}
    onResults={vi.fn()}
    menu={() => []}
    split={split}
  />
);
const run = (sessionCollection: string, split: boolean) => (
  <RunAssignedTab<MiniAppAssignment>
    assignments={
      [
        { ...common, sessionId: 'a1', appId: 'x', assignmentName: 'Cells' },
      ] as unknown as MiniAppAssignment[]
    }
    loading={false}
    rosters={[]}
    collections={{ sessionCollection, assignmentCollection: 'assignments' }}
    lifecycle={fns('end', 'reopen')}
    tourWidgetType="miniApp"
    {...empty}
    title={(a) => a.assignmentName}
    viewOnly={(a) => a.mode === 'view-only'}
    toInput={miniAppAssignedInput}
    responsesPath={() => 'none'}
    fallbackPrimary={() => ({ label: 'Copy link', onClick: vi.fn() })}
    toResponses={() => []}
    menu={() => []}
    replacedMenuIds={[]}
    split={
      split ? { kindLabel: 'App', searchPlaceholder: 'Search' } : undefined
    }
  />
);

const kinds: [string, (split: boolean) => React.ReactElement][] = [
  ['quiz_sessions', quiz],
  ['video_activity_sessions', video],
  ['mini_app_sessions', (split) => run('mini_app_sessions', split)],
  [
    'guided_learning_sessions',
    (split) => run('guided_learning_sessions', split),
  ],
];
const cases = kinds.flatMap(([collection, tab]) =>
  [false, true].map((split) => ({ collection, split, tab }))
);

describe('view-only rows on the Assigned tab', () => {
  beforeEach(() => {
    h.tracking = true;
    h.views = 3;
    h.counted = [];
    for (const { collection } of cases)
      invalidateSessionViewCount(collection as 'quiz_sessions', 'a1');
  });

  it.each(cases)(
    '$collection (page layout $split) shows how often the link was opened',
    async ({ collection, split, tab }) => {
      render(tab(split));
      expect((await screen.findAllByText('3 views')).length).toBeGreaterThan(0);
      expect(h.counted).toEqual([`${collection}/a1/views`]);
      expect(document.body.textContent).not.toMatch(/\d+ (working|submitted)/);
    }
  );

  it.each(cases)(
    '$collection (page layout $split) shows and loads no count with tracking off',
    async ({ split, tab }) => {
      h.tracking = false;
      render(tab(split));
      expect((await screen.findAllByText('Cells')).length).toBeGreaterThan(0);
      expect(document.body.textContent).not.toMatch(
        /\d+ (views?|working|submitted)/
      );
      expect(h.counted).toEqual([]);
    }
  );
});
