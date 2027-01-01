import React from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import { mockAuth } from '@/components/student/studentMocks';
import { ModuleParts } from '@/components/professionalLearning/learn/ModuleView';
import { CompletedList } from '@/components/professionalLearning/learn/CompletedList';
import { ModuleEditor } from '@/components/professionalLearning/manage/ModuleEditor';
import { PathEditor } from '@/components/professionalLearning/manage/PathEditor';
import { PathReport } from '@/components/professionalLearning/manage/PathReport';
import type {
  DistrictReport as DistrictReportData,
  ModuleReport as ModuleReportData,
  PathReport as PathReportData,
} from '@/config/professionalLearningReports';
import { DistrictReport } from '@/components/professionalLearning/manage/DistrictReport';
import { ModuleReport } from '@/components/professionalLearning/manage/ModuleReport';
import { CertificateCheckPage } from '@/components/professionalLearning/check/CertificateCheckPage';
import { EventCodes } from '@/components/professionalLearning/manage/EventCodes';
import { PathView } from '@/components/professionalLearning/learn/PathView';
import { newPath, type LearningPath } from '@/config/professionalLearningPaths';
import {
  parseRecord,
  type LearningRecord,
} from '@/config/professionalLearningRecords';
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
      requirement: {
        kind: 'score',
        minPercent: 80,
        maxAttempts: 3,
        waitHours: 24,
      },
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
    {
      id: 'workshop',
      kind: 'event',
      title: 'In-person workshop',
      prompt: 'Oct 14, 3:30 PM, Orono High School media center',
      requirement: { kind: 'submit' },
    },
    {
      id: 'feedback',
      kind: 'feedback',
      title: 'How was this module?',
      statements: [
        { id: 's1', text: 'I can use this in my work right away.' },
        { id: 's2', text: 'The pace was right for me.' },
        {
          id: 's3',
          text: 'I know who to ask when I have a question about student records.',
        },
      ],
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

const sampleRecord = (
  id: string,
  title: string,
  hours: number,
  daysAgo: number,
  score: number | null
): LearningRecord | null =>
  parseRecord(id, {
    email: 'teacher@orono.k12.mn.us',
    moduleId: id === 'r1' ? module.id : `gone-${id}`,
    participant: 'Tess Teacher',
    title,
    provider: 'Orono Public Schools',
    hours,
    category: 'C',
    topics: ['mental-health', 'suicide'],
    objective: 'Recognize warning signs and know who to tell.',
    sponsor: 'Pat Author',
    startedAt: NOW - (daysAgo + 3) * DAY,
    completedAt: NOW - daysAgo * DAY,
    score,
    certificateCode: `7KQ2M9XH4TP${id.slice(1)}`,
  });

const records = [
  sampleRecord('r1', 'Student data privacy', 2, 1, 92),
  sampleRecord(
    'r2',
    'Suicide prevention and mental health warning signs',
    1.5,
    12,
    null
  ),
  sampleRecord('r3', 'Mandated reporter', 1, 40, 100),
  parseRecord('r4', {
    ...sampleRecord('r4', 'New teacher onboarding', 0, 3, null),
    kind: 'path',
    moduleTitles: [
      'Classroom management pretest',
      'Classroom management refresher',
      'Student data privacy',
      'Morning meeting routines',
    ],
  }),
].filter((r): r is LearningRecord => r !== null);

const pathModule = (
  id: string,
  title: string,
  hours: number,
  parts: LearningModule['parts'] = []
): LearningModule => ({
  ...newModule(id, 'author@orono.k12.mn.us', 'Author', 1),
  title,
  hours,
  status: 'published',
  parts,
});

const pathModules: LearningModule[] = [
  pathModule('pre', 'Classroom management pretest', 0.5, [
    {
      id: 'q',
      kind: 'quiz',
      title: 'Pretest',
      itemId: 'q9',
      requirement: { kind: 'submit' },
    },
  ]),
  pathModule('full', 'Classroom management foundations', 3),
  pathModule('short', 'Classroom management refresher', 1),
  pathModule('elem', 'Morning meeting routines', 1),
  pathModule('sec', 'Advisory routines', 1),
  module,
  pathModule('ell', 'Supporting multilingual learners', 2),
  { ...pathModule('iep', 'Reading an IEP', 1.5), status: 'draft' },
];

const samplePath: LearningPath = {
  ...newPath('dev-path', 'author@orono.k12.mn.us', 'Author', 1),
  title: 'New teacher onboarding',
  objective: 'Set up routines for a calm first month.',
  hours: 0,
  status: 'published',
  nodes: [
    {
      id: 'n1',
      moduleId: 'pre',
      next: {
        kind: 'score',
        partId: 'q',
        minPercent: 80,
        pass: 'n3',
        otherwise: 'n2',
      },
    },
    { id: 'n2', moduleId: 'full', next: { kind: 'go', to: 'n4' } },
    { id: 'n3', moduleId: 'short', next: { kind: 'go', to: 'n4' } },
    {
      id: 'n4',
      moduleId: 'dev-module',
      next: {
        kind: 'level',
        branches: [{ ids: ['elementary'], to: 'n5' }],
        otherwise: 'n6',
      },
    },
    { id: 'n5', moduleId: 'elem', next: { kind: 'go', to: '' } },
    { id: 'n6', moduleId: 'sec', next: { kind: 'go', to: '' } },
  ],
};

const group = (
  id: string,
  name: string,
  assigned: number,
  finished: number
) => ({
  id,
  name,
  assigned,
  finished,
});
const loadSampleEventCodes = (_m: string, _p: string, fresh?: boolean) =>
  Promise.resolve(
    fresh
      ? { checkIn: 'R7KD2M', checkOut: 'W4PZ9T' }
      : { checkIn: 'H3QX8N', checkOut: 'B6TJ5V' }
  );
const readSampleCertificate = (code: string) =>
  Promise.resolve(
    code === 'ABCDEFGHJKMN'
      ? {
          participant: 'Tess Teacher',
          title: 'Mandated reporter training',
          provider: 'Orono Public Schools',
          hours: 2,
          category: 'C',
          topics: ['suicide'],
          objective: 'Recognize and report suspected abuse or neglect.',
          sponsor: 'Pat Author',
          completedAt: Date.UTC(2026, 9, 14, 15),
          kind: 'module' as const,
          moduleTitles: [],
        }
      : null
  );
const loadSampleModuleReport = (): Promise<ModuleReportData> =>
  Promise.resolve({
    assigned: { people: 48, finished: 31, inProgress: 12, notStarted: 5 },
    others: { finished: 4, inProgress: 2 },
    minGroup: 5,
    stuck: 2,
    parts: [
      {
        partId: 'feedback',
        title: 'How was this module?',
        kind: 'feedback',
        hidden: false,
        finished: 35,
        average: null,
        bands: [],
        questions: [],
        statements: [
          { text: 'I can use this in my work right away.', average: 4.3 },
          { text: 'The pace was right for me.', average: 3.8 },
          {
            text: 'I know who to ask when I have a question about student records.',
            average: null,
          },
        ],
      },
    ],
  });
const loadSampleDistrictReport = (): Promise<DistrictReportData> =>
  Promise.resolve({
    schoolYear: 2026,
    scope: 'district',
    hours: { total: 1284.5, completions: 912, people: 341 },
    byBuilding: [
      {
        id: 'oes',
        name: 'Schumann Elementary',
        hours: 402,
        completions: 288,
        people: 96,
      },
      {
        id: 'ois',
        name: 'Orono Intermediate',
        hours: 251.5,
        completions: 180,
        people: 71,
      },
      {
        id: 'oms',
        name: 'Orono Middle School',
        hours: 318,
        completions: 226,
        people: 84,
      },
      {
        id: 'ohs',
        name: 'Orono High School',
        hours: 297,
        completions: 208,
        people: 88,
      },
      { id: '', name: 'No building', hours: 16, completions: 10, people: 4 },
    ],
    byPosition: [
      { id: 'admin', name: 'Admin', hours: 88, completions: 52, people: 14 },
      { id: 'para', name: 'Para', hours: 190.5, completions: 160, people: 62 },
      {
        id: 'teacher',
        name: 'Teacher',
        hours: 1006,
        completions: 700,
        people: 265,
      },
    ],
    topics: {
      profiles: 184,
      minGroup: 5,
      hidden: false,
      needed: [
        { id: 'pbis', count: 22 },
        { id: 'curricula', count: 61 },
        { id: 'reading', count: 35 },
        { id: 'mental-health', count: 97 },
        { id: 'suicide', count: 88 },
        { id: 'english-learners', count: 120 },
        { id: 'cultural', count: 54 },
        { id: 'american-indian', count: 143 },
      ],
    },
    required: [
      {
        id: 'r1',
        title: 'Bloodborne pathogens',
        kind: 'module',
        assigned: 341,
        finished: 298,
        byBuilding: [
          group('oes', 'Schumann Elementary', 96, 90),
          group('ohs', 'Orono High School', 88, 70),
        ],
        byPosition: [
          group('para', 'Para', 62, 49),
          group('teacher', 'Teacher', 265, 237),
        ],
      },
      {
        id: 'r2',
        title: 'Mandated reporter training',
        kind: 'module',
        assigned: 341,
        finished: 330,
        byBuilding: [group('oms', 'Orono Middle School', 84, 84)],
        byPosition: [group('teacher', 'Teacher', 265, 259)],
      },
      {
        id: 'r3',
        title: 'New teacher onboarding',
        kind: 'path',
        assigned: 23,
        finished: 6,
        byBuilding: [group('ois', 'Orono Intermediate', 8, 2)],
        byPosition: [group('teacher', 'Teacher', 23, 6)],
      },
    ],
  });

const loadSamplePathReport = (): Promise<PathReportData> =>
  Promise.resolve({
    assigned: { people: 46, finished: 12, inProgress: 27, notStarted: 7 },
    others: { finished: 1, inProgress: 3 },
    nodes: {
      n1: { reached: 43, finished: 38 },
      n2: { reached: 15, finished: 11 },
      n3: { reached: 23, finished: 23 },
      n4: { reached: 34, finished: 22 },
      n5: { reached: 9, finished: 6 },
      n6: { reached: 13, finished: 7 },
    },
    lines: {
      '|to': 43,
      'n1|pass': 23,
      'n1|otherwise': 15,
      'n2|to': 11,
      'n3|to': 23,
      'n4|0': 9,
      'n4|otherwise': 13,
      'n5|to': 6,
      'n6|to': 7,
    },
  });

export const LearningModuleDevHarness: React.FC = () => {
  const params = new URLSearchParams(window.location.search);
  if (params.get('view') === 'completed') {
    return (
      <div className="h-screen [height:100dvh] overflow-y-auto bg-slate-50 pb-16">
        <main className="mx-auto max-w-3xl px-4 py-8">
          <CompletedList
            data={{
              facts: null,
              modules: new Map([[module.id, module]]),
              paths: new Map(),
              mine: [],
              progress: new Map(),
              records,
              licensure:
                params.get('licensure') === 'none'
                  ? null
                  : {
                      tier: 3,
                      renewalDate: '2028-06-30',
                      approvedHours: 41.5,
                      hoursUpdatedAt: NOW - 400 * DAY,
                      topicsDone: ['pbis', 'reading', 'cultural'],
                    },
              error: false,
            }}
            onOpen={() => undefined}
            onOpenPath={() => undefined}
          />
        </main>
      </div>
    );
  }
  if (params.get('view') === 'learner-path') {
    const done = (id: string, score?: number) =>
      parseProgress(id, {
        state: 'completed',
        parts: {
          q: score === undefined ? { at: NOW - DAY } : { at: NOW - DAY, score },
        },
        startedAt: NOW - 2 * DAY,
        completedAt: NOW - DAY,
      });
    return (
      <div className="h-screen [height:100dvh] overflow-y-auto bg-slate-50 pb-16">
        <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
          <PathView
            path={samplePath}
            modules={new Map(pathModules.map((m) => [m.id, m]))}
            progress={
              new Map([
                ['pre', done('pre', 92)],
                ['short', done('short')],
                [
                  'dev-module',
                  parseProgress('dev-module', { parts: { read: { at: NOW } } }),
                ],
              ])
            }
            facts={{
              email: 'tess@orono.k12.mn.us',
              positionId: 'teacher',
              buildingIds: [],
              buildingLevels: ['elementary'],
            }}
            dueAt={NOW + 9 * DAY}
            now={NOW}
            onOpenModule={() => undefined}
          />
        </main>
      </div>
    );
  }
  if (params.get('view') === 'module-report') {
    return (
      <div className="h-screen [height:100dvh] overflow-y-auto bg-slate-50 pb-16">
        <main className="mx-auto max-w-5xl px-4 py-8">
          <ModuleReport
            module={module}
            load={loadSampleModuleReport}
            grant={() => Promise.resolve(1)}
          />
        </main>
      </div>
    );
  }
  if (params.get('view') === 'module-editor') {
    return (
      <div className="h-screen [height:100dvh] overflow-y-auto bg-slate-50 pb-16">
        <main className="mx-auto max-w-5xl px-4 py-8">
          <AuthContext.Provider value={mockAuth}>
            <ModuleEditor
              initial={module}
              isNew={false}
              config={{ positions: [], tags: [] }}
              onClose={() => undefined}
            />
          </AuthContext.Provider>
        </main>
      </div>
    );
  }
  if (params.get('view') === 'event-codes') {
    return (
      <div className="h-screen [height:100dvh] overflow-y-auto bg-slate-50 pb-16">
        <main className="mx-auto max-w-5xl px-4 py-8">
          <EventCodes module={module} load={loadSampleEventCodes} />
        </main>
      </div>
    );
  }
  if (params.get('view') === 'certificate-check') {
    return <CertificateCheckPage read={readSampleCertificate} />;
  }
  if (params.get('view') === 'district-report') {
    return (
      <div className="h-screen [height:100dvh] overflow-y-auto bg-slate-50 pb-16">
        <main className="mx-auto max-w-5xl px-4 py-8">
          <DistrictReport load={loadSampleDistrictReport} />
        </main>
      </div>
    );
  }
  if (params.get('view') === 'path-report') {
    return (
      <div className="h-screen [height:100dvh] overflow-y-auto bg-slate-50 pb-16">
        <main className="mx-auto max-w-5xl px-4 py-8">
          <PathReport
            path={samplePath}
            modules={pathModules}
            config={{ positions: [], tags: [] }}
            load={loadSamplePathReport}
          />
        </main>
      </div>
    );
  }
  if (params.get('view') === 'path' || params.get('view') === 'new-path') {
    const fresh = params.get('view') === 'new-path';
    return (
      <div className="h-screen [height:100dvh] overflow-y-auto bg-slate-50 pb-16">
        <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
          <PathEditor
            initial={
              fresh
                ? {
                    ...newPath(
                      'new-path',
                      'author@orono.k12.mn.us',
                      'Author',
                      1
                    ),
                    title: 'New teacher onboarding',
                  }
                : samplePath
            }
            isNew={fresh}
            config={{
              positions: [
                { id: 'teacher', name: 'Teacher' },
                { id: 'para', name: 'Para' },
              ],
              tags: ['Onboarding'],
            }}
            modules={pathModules}
            onClose={() => undefined}
          />
        </main>
      </div>
    );
  }
  const step = Number(params.get('step'));
  const parts: Record<string, unknown> = {};
  module.parts.slice(0, step || 0).forEach((p, i) => {
    const at = NOW - (5 - i) * DAY;
    parts[p.id] = p.kind === 'quiz' ? { at, score: 92 } : { at };
  });
  const checkedIn = params.get('checked-in')
    ? { workshop: NOW - 3600_000 }
    : {};
  const held = params.get('held')
    ? {
        completesAt:
          params.get('held') === 'passed' ? NOW - 60_000 : NOW + 12 * 60_000,
      }
    : {};
  const done = params.get('done')
    ? { state: 'completed', completedAt: NOW - 60_000 }
    : {};
  const used = Number(params.get('attempts'));
  const attempts = used
    ? { quiz: { used, failedAt: NOW - 2 * 3600_000, extra: 0 } }
    : {};
  return (
    <div className="h-screen [height:100dvh] overflow-y-auto bg-slate-50 pb-16">
      <main className="mx-auto max-w-3xl px-4 py-8">
        <ModuleParts
          module={params.get('held') ? { ...module, minMinutes: 30 } : module}
          progress={
            step
              ? parseProgress(module.id, {
                  parts,
                  checkedIn,
                  attempts,
                  ...held,
                  ...done,
                })
              : undefined
          }
          dueAt={null}
          now={NOW}
          onClose={() => undefined}
          sessions={sessions}
        />
      </main>
    </div>
  );
};
