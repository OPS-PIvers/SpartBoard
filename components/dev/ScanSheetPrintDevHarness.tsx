import React, { useMemo, useState } from 'react';
import { AuthProvider } from '@/context/AuthContext';
import { ResultsPrintModal } from '@/components/widgets/QuizWidget/components/ResultsPrintModal';
import type { PaperBatch, QuizData, QuizResponse } from '@/types';
import type { Course } from '@/functions/src/shared/course';
import type { KeptPageLoader } from '@/utils/paperPageFetch';
import type { PaperCropResolver } from '@/utils/paperCropFetch';
import { gradeQuestionForResponse } from '@/utils/quizQuestionStats';
import {
  BUBBLE_QUIZ,
  SCAN_QUIZ,
  bubbleBatch,
  bubbleResponse,
  hybridBatch,
  hybridMarkup,
  hybridResponse,
  scanBatch,
  scanMarkup,
  scanResponse,
} from '@/tests/utils/fixtures/scanSheetFixture';

const PERIODS = [
  'Math 7 Period 1',
  'Math 7 Period 2',
  'Math 7 Period 4',
  'Math 7 Period 6',
  'WIN Time Intervention',
];

const HARNESS_ROSTERS = PERIODS.map((name, i) => ({ id: `r${i + 1}`, name }));

const HARNESS_COURSES = [
  {
    id: 'k1',
    name: 'Math 7',
    teacherName: 'Paul Ivers',
    rosterIds: ['r1', 'r2', 'r3', 'r4'],
    agenda: null,
    pinnedLinks: [],
    familyLink: null,
    linkId: 'k1',
    formerLinkIds: [],
    formerShareIds: [],
    rosterClassIds: {},
    deckCheck: null,
    createdAt: 0,
    updatedAt: 0,
  },
] as unknown as Course[];

const FIRST = [
  'Maya',
  'Jordan',
  'Priya',
  'Mateo',
  'Sofia',
  'Elijah',
  'Hana',
  'Owen',
  'Lucia',
  'Theo',
];
const LAST = [
  'Okafor',
  'Larson',
  'Patel',
  'Garcia',
  'Olson',
  'Kim',
  'Berg',
  'Novak',
  'Reyes',
  'Dahl',
];

function readParams() {
  const q = new URLSearchParams(window.location.search);
  const num = (k: string, d: number) => {
    const v = Number(q.get(k));
    return Number.isFinite(v) && q.has(k) ? v : d;
  };
  return {
    sheet:
      q.get('sheet') === 'bubble'
        ? ('bubble' as const)
        : q.get('sheet') === 'hybrid'
          ? ('hybrid' as const)
          : ('written' as const),
    students: Math.max(1, num('students', 30)),
    missing: num('missing', 0),
    onePage: q.get('onePage') === '1',
    hold: q.get('hold') === '1',
    delay: num('delay', 0),
    fixture: q.get('fixture') ?? '/scan-fixture',
    reportChoice: q.get('reportChoice') === '1',
    courses: q.get('courses') === '1',
  };
}

interface Fixture {
  quiz: QuizData;
  batch: PaperBatch;
  responses: QuizResponse[];
  names: Map<string, string>;
}

function buildFixture(p: ReturnType<typeof readParams>): Fixture {
  const names = new Map<string, string>();
  const responses: QuizResponse[] = [];
  for (let i = 0; i < p.students; i += 1) {
    const key = `paper-${String(i + 1).padStart(2, '0')}`;
    const period = PERIODS[Math.floor((i * PERIODS.length) / p.students)];
    names.set(
      key,
      `${FIRST[i % FIRST.length]} ${LAST[(i * 3 + Math.floor(i / 10)) % LAST.length]}`
    );
    const keeps =
      i >= p.students - p.missing ? [] : p.onePage && i === 0 ? [1] : [1, 2];
    if (p.sheet === 'hybrid') {
      responses.push(
        hybridResponse({
          responseKey: key,
          period,
          keptPages: keeps.filter((n) => n === 1),
          markup: { w1: hybridMarkup() },
        })
      );
    } else if (p.sheet === 'bubble') {
      responses.push(
        bubbleResponse({
          responseKey: key,
          period,
          keptPages: keeps.filter((n) => n === 1),
        })
      );
    } else {
      const r = scanResponse({
        responseKey: key,
        period,
        keptPages: keeps,
        markup: { w1: scanMarkup() },
      });
      responses.push(r);
    }
  }
  names.set('paper-01', 'Maya Okafor');
  if (p.sheet === 'hybrid')
    return { quiz: SCAN_QUIZ, batch: hybridBatch(), responses, names };
  return p.sheet === 'bubble'
    ? { quiz: BUBBLE_QUIZ, batch: bubbleBatch(), responses, names }
    : { quiz: SCAN_QUIZ, batch: scanBatch(), responses, names };
}

async function fetchBlob(url: string): Promise<Blob | null> {
  try {
    const res = await fetch(url);
    return res.ok ? await res.blob() : null;
  } catch {
    return null;
  }
}

const noop = (): void => undefined;

export const ScanSheetPrintDevHarness: React.FC = () => {
  const [params] = useState(readParams);
  const fixture = useMemo(() => buildFixture(params), [params]);
  const loadKeptPage = useMemo<KeptPageLoader>(
    () => async (_sessionId, ref) => {
      if (params.hold) return new Promise<Blob | null>(noop);
      if (params.delay) await new Promise((r) => setTimeout(r, params.delay));
      return fetchBlob(`${params.fixture}/${params.sheet}-${ref.page}.webp`);
    },
    [params]
  );
  const resolvePaperCrop = useMemo<PaperCropResolver>(
    () => async (req) => {
      const blob = await fetchBlob(
        `${params.fixture}/crop-${req.questionId}.webp`
      );
      if (!blob) throw new Error('no crop');
      return URL.createObjectURL(blob);
    },
    [params]
  );
  const loadPaperBatch = useMemo(
    () => () => Promise.resolve(fixture.batch),
    [fixture]
  );
  const nameOf = (r: QuizResponse) =>
    fixture.names.get(r._responseKey ?? '') ?? 'Student';
  const sortName = (r: QuizResponse) => {
    const [first, ...rest] = nameOf(r).split(' ');
    return `${rest.join(' ')} ${first}`;
  };
  const listName = (r: QuizResponse) => {
    const [first, ...rest] = nameOf(r).split(' ');
    return `${rest.join(' ')}, ${first}`;
  };
  return (
    <AuthProvider>
      <div className="h-screen [height:100dvh] overflow-y-auto bg-slate-200 p-6 pb-12">
        <ResultsPrintModal
          quiz={fixture.quiz}
          responses={fixture.responses}
          initialSelection={null}
          resolveName={nameOf}
          resolveShownName={nameOf}
          sortNameFor={sortName}
          targetsFor={() => []}
          gradeFn={gradeQuestionForResponse}
          rubricFor={() => undefined}
          periodOrder={PERIODS}
          rosters={HARNESS_ROSTERS}
          courses={params.courses ? HARNESS_COURSES : []}
          listNameFor={listName}
          sessionLive={false}
          sheetsAvailable
          reportChoice={params.reportChoice}
          teacherUid="mock-user-id"
          sessionId="session-dev"
          writtenReturnMode="handwriting"
          resolvePaperCrop={resolvePaperCrop}
          loadKeptPage={loadKeptPage}
          loadPaperBatch={loadPaperBatch}
          onClose={noop}
          onError={(m) => window.alert(m)}
        />
      </div>
    </AuthProvider>
  );
};
