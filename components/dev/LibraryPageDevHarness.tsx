// DEV-only: the Library page on fixtures (/library-page-dev; ?section=video-activities, ?empty=1 for none).
import React, { useMemo, useState } from 'react';
import type { Rubric, VideoActivityData, VideoActivityMetadata } from '@/types';
import type { UseVideoActivityResult } from '@/hooks/useVideoActivity';
import type { UseRubricsResult } from '@/hooks/useRubrics';
import type { Toast } from '@/types';
import {
  LibraryPage,
  type LibrarySection,
} from '@/components/libraryPage/LibraryPage';
import { suggestDuplicateTitle } from '@/components/common/library/libraryDuplicate';
import { ToastContainer } from '@/components/common/ToastContainer';
import { DialogContainer } from '@/components/common/DialogContainer';
import { DialogProvider } from '@/context/DialogContext';
import { AuthProvider } from '@/context/AuthContext';
import {
  DashboardContext,
  type DashboardContextValue,
} from '@/context/DashboardContextValue';

const DAY = 86_400_000;
const NOW = Date.now();

const levels = (id: string, names: string[]) =>
  names.map((label, i) => ({
    id: `${id}-l${i}`,
    label,
    points: i + 1,
    description: '',
  }));

const FOUR = ['Beginning', 'Developing', 'Proficient', 'Advanced'];

const criteria = (id: string, names: string[], descriptions: string[][]) =>
  names.map((name, i) => ({
    id: `${id}-c${i}`,
    name,
    levels: levels(`${id}-c${i}`, FOUR).map((l, j) => ({
      ...l,
      description: descriptions[i]?.[j] ?? '',
    })),
  }));

const ESSAY: Rubric = {
  id: 'r1',
  title: 'Argument Essay',
  createdAt: NOW - 40 * DAY,
  updatedAt: NOW - 2 * DAY,
  criteria: criteria(
    'r1',
    ['Claim', 'Evidence', 'Reasoning', 'Counterclaim', 'Conventions'],
    [
      [
        'Claim is missing or unclear.',
        'Claim is stated but vague.',
        'Claim is clear and arguable.',
        'Claim is precise and sets up the whole essay.',
      ],
      [
        'Little or no evidence.',
        'Some evidence, loosely tied to the claim.',
        'Relevant evidence supports the claim.',
        'Strong, varied evidence from several sources.',
      ],
      [
        'Evidence is not explained.',
        'Some explanation of the evidence.',
        'Explains how the evidence supports the claim.',
        'Insightful reasoning that links every piece of evidence.',
      ],
      [
        'No counterclaim.',
        'Counterclaim is named.',
        'Counterclaim is named and answered.',
        'Counterclaim is answered with evidence.',
      ],
      [
        'Errors make the essay hard to read.',
        'Several errors distract the reader.',
        'Few errors.',
        'Nearly error free.',
      ],
    ]
  ),
};

const simple = (
  id: string,
  title: string,
  names: string[],
  days: number
): Rubric => ({
  id,
  title,
  createdAt: NOW - (days + 30) * DAY,
  updatedAt: NOW - days * DAY,
  criteria: criteria(id, names, []),
});

const RUBRICS: Rubric[] = [
  {
    ...simple(
      'r0',
      'AP Speaking - Project Presentation Rubric',
      ['Delivery', 'Content', 'Vocabulary', 'Grammar', 'Visuals'],
      0
    ),
  },
  ESSAY,
  simple(
    'r2',
    'Lab Report',
    ['Question', 'Hypothesis', 'Procedure', 'Data', 'Conclusion', 'Sources'],
    5
  ),
  simple(
    'r3',
    'Unit 1 & 2 DBQ Scoring Guide',
    ['Thesis', 'Context', 'Evidence', 'Analysis'],
    31
  ),
  simple(
    'r4',
    '3rd grade opinion writing',
    ['Opinion', 'Reasons', 'Linking words', 'Ending', 'Spelling'],
    41
  ),
  simple(
    'r5',
    'Socratic Seminar Participation (Semester 2)',
    ['Speaking', 'Listening', 'Text references'],
    60
  ),
  simple(
    'r6',
    'Group Project Teamwork',
    ['Shares work', 'Meets deadlines'],
    75
  ),
];

const useFixtureRubrics = (initial: Rubric[]): UseRubricsResult => {
  const [rubrics, setRubrics] = useState(initial);
  return useMemo(
    () => ({
      rubrics: [...rubrics].sort((a, b) => b.updatedAt - a.updatedAt),
      loading: false,
      error: null,
      saveRubric: (rubric) => {
        setRubrics((list) => [
          { ...rubric, updatedAt: Date.now() },
          ...list.filter((r) => r.id !== rubric.id),
        ]);
        return Promise.resolve();
      },
      deleteRubric: (id) => {
        setRubrics((list) => list.filter((r) => r.id !== id));
        return Promise.resolve();
      },
      shareRubric: () => Promise.resolve('fixture-share'),
      importSharedRubric: () =>
        Promise.reject(new Error('Not on the dev page')),
    }),
    [rubrics]
  );
};

const YOUTUBE = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

const videoMeta = (
  id: string,
  title: string,
  questionCount: number,
  days: number
): VideoActivityMetadata => ({
  id,
  title,
  youtubeUrl: YOUTUBE,
  driveFileId: `drive-${id}`,
  questionCount,
  createdAt: NOW - (days + 20) * DAY,
  updatedAt: NOW - days * DAY,
});

const VIDEO_ACTIVITIES: VideoActivityMetadata[] = [
  videoMeta('va0', 'Photosynthesis: How Plants Make Food', 8, 0),
  videoMeta(
    'va1',
    'The Causes of World War I - Alliances, Militarism, Imperialism and Nationalism (Crash Course World History #36)',
    12,
    1
  ),
  videoMeta('va2', 'Fractions on a number line', 5, 3),
  videoMeta('va3', 'Plate tectonics', 6, 9),
  videoMeta('va4', 'Spanish 2: el pretérito', 10, 14),
  videoMeta('va5', 'Lab safety', 3, 30),
  videoMeta('va6', 'Poetry: figurative language', 7, 45),
];

const videoData = (meta: VideoActivityMetadata): VideoActivityData => ({
  id: meta.id,
  title: meta.title,
  youtubeUrl: meta.youtubeUrl,
  createdAt: meta.createdAt,
  updatedAt: meta.updatedAt,
  questions: Array.from({ length: meta.questionCount }, (_, i) => ({
    id: `${meta.id}-q${i}`,
    type: 'MC' as const,
    text: `Question ${i + 1} about ${meta.title}?`,
    correctAnswer: 'The right answer',
    incorrectAnswers: ['A distractor', 'Another distractor', 'One more'],
    timeLimit: 0,
    timestamp: 30 + i * 45,
  })),
});

const useFixtureVideoActivities = (
  initial: VideoActivityMetadata[]
): UseVideoActivityResult => {
  const [activities, setActivities] = useState(initial);
  return useMemo(() => {
    const save = (data: VideoActivityData): VideoActivityMetadata => ({
      id: data.id,
      title: data.title,
      youtubeUrl: data.youtubeUrl,
      driveFileId: `drive-${data.id}`,
      questionCount: data.questions.length,
      createdAt: data.createdAt,
      updatedAt: Date.now(),
    });
    return {
      activities: [...activities].sort((a, b) => b.updatedAt - a.updatedAt),
      loading: false,
      error: null,
      saveActivity: (data) => {
        const meta = save(data);
        setActivities((list) => [
          meta,
          ...list.filter((a) => a.id !== data.id),
        ]);
        return Promise.resolve(meta);
      },
      loadActivityData: (driveFileId) => {
        const meta = activities.find((a) => a.driveFileId === driveFileId);
        return meta
          ? Promise.resolve(videoData(meta))
          : Promise.reject(new Error('Not on the dev page'));
      },
      deleteActivity: (id) => {
        setActivities((list) => list.filter((a) => a.id !== id));
        return Promise.resolve();
      },
      duplicateActivity: (source) => {
        const copy = {
          ...source,
          id: crypto.randomUUID(),
          title: suggestDuplicateTitle(source.title),
          updatedAt: Date.now(),
        };
        setActivities((list) => [copy, ...list]);
        return Promise.resolve(copy);
      },
      attachSyncLinkage: () => Promise.resolve(),
      detachSyncLinkage: () => Promise.resolve(),
      pullSyncedVideoActivity: (meta) => Promise.resolve(meta),
      reorderActivities: () => Promise.resolve(),
      createTemplateSheet: () => Promise.resolve(''),
      isDriveConnected: false,
    };
  }, [activities]);
};

const Page: React.FC = () => {
  const params = new URLSearchParams(window.location.search);
  const empty = params.has('empty');
  const section = (params.get('section') ?? 'rubrics') as LibrarySection;
  const source = useFixtureRubrics(empty ? [] : RUBRICS);
  const videos = useFixtureVideoActivities(empty ? [] : VIDEO_ACTIVITIES);
  return (
    <LibraryPage
      onClose={() => undefined}
      rubricsSource={source}
      videoActivitiesSource={videos}
      initialSection={section}
    />
  );
};

export const LibraryPageDevHarness: React.FC = () => {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const dashboard = useMemo(
    () =>
      ({
        toasts,
        addToast: (message: string, type: Toast['type'] = 'info') =>
          setToasts((prev) => [
            ...prev,
            { id: String(prev.length + Date.now()), message, type },
          ]),
        removeToast: (id: string) =>
          setToasts((prev) => prev.filter((t) => t.id !== id)),
      }) as unknown as DashboardContextValue,
    [toasts]
  );
  return (
    <DashboardContext.Provider value={dashboard}>
      <DialogProvider>
        <AuthProvider>
          <Page />
          <DialogContainer />
        </AuthProvider>
      </DialogProvider>
      <ToastContainer />
    </DashboardContext.Provider>
  );
};
