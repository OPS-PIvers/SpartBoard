// DEV-only: the real Quiz grader over paper students with kept scan pages, at /paper-scan-grader-dev (`?sheet=written` for a mixed sheet).

import React, { useCallback, useMemo, useState } from 'react';
import {
  DashboardContext,
  type DashboardContextValue,
} from '@/context/DashboardContextValue';
import { DialogProvider } from '@/context/DialogContext';
import { DialogContainer } from '@/components/common/DialogContainer';
import { AuthProvider } from '@/context/AuthContext';
import { FreeResponseGrader } from '@/components/widgets/QuizWidget/components/FreeResponseGrader';
import type {
  PaperBatch,
  QuizData,
  QuizResponse,
  QuizResponseAnswer,
  WrittenAnswerGrade,
} from '@/types';
import type { KeptPageLoader } from '@/utils/paperPageFetch';
import type {
  PaperCropResolver,
  PaperWrittenActions,
} from '@/utils/paperCropFetch';
import {
  CHOICE_LETTERS,
  PAGE_HEIGHT_MM,
  PAGE_WIDTH_MM,
  REGISTRATION_MARK_CENTERS_MM,
  REGISTRATION_MARK_SIZE_MM,
  MARKER_CELL_COUNT,
  bubbleRectAtOriginMm,
  markerCellRectMm,
  mcRowOriginMm,
  type RectMm,
} from '@/utils/paperSheetLayout';
import {
  itemBubbleRectMm,
  mcItemsOf,
  writtenItemsOf,
} from '@/utils/paperPageMap';
import {
  BUBBLE_ORDER,
  BUBBLE_QUIZ,
  CHOICE_ORDER,
  SCAN_QUIZ,
  bubbleBatch,
  keptPageArtifactFor,
  scanBatch,
} from '@/tests/utils/fixtures/scanSheetFixture';

const noop = (): void => undefined;
const MM = 150 / 25.4;

const STUDENTS = [
  'Okafor, Maya',
  'Larson, Jordan',
  'Raghunathan-Whitfield, Priya',
  'Garcia, Mateo',
  'Olson, Sofia',
  'Kim, Elijah',
  'Berg, Hana',
  'Novak, Owen',
];

const sheetKind = (): 'bubble' | 'written' =>
  new URLSearchParams(window.location.search).get('sheet') === 'written'
    ? 'written'
    : 'bubble';

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** Each student's bubble per row; null is a row left blank. A doubtful row also carries a faint second mark. */
interface StudentSheet {
  filled: (number | null)[];
  faint: Record<number, number>;
}

function studentSheet(
  index: number,
  rows: number,
  choices: number
): StudentSheet {
  const rand = seeded(index * 7919 + 13);
  const filled = Array.from({ length: rows }, (_, r) =>
    r === 12 && index % 2 === 0 ? null : Math.floor(rand() * choices)
  );
  const faint: Record<number, number> = {};
  faint[4] = ((filled[4] ?? 0) + 1) % choices;
  if (index % 3 === 0) faint[9] = ((filled[9] ?? 0) + 2) % choices;
  // A row the reader left blank: the student's mark was too light to count.
  if (filled[12] === null) faint[12] = 2;
  return { filled, faint };
}

interface Fixture {
  quiz: QuizData;
  batch: PaperBatch;
  sheets: StudentSheet[];
  rowIds: string[];
  order: Record<string, string[]>;
}

function buildFixture(kind: 'bubble' | 'written'): Fixture {
  if (kind === 'bubble') {
    const rowIds = BUBBLE_QUIZ.questions.map((q) => q.id);
    return {
      quiz: BUBBLE_QUIZ,
      batch: bubbleBatch(),
      rowIds,
      order: BUBBLE_ORDER,
      sheets: STUDENTS.map((_, i) => studentSheet(i, rowIds.length, 4)),
    };
  }
  const batch = scanBatch();
  const rowIds: string[] = [];
  for (const map of batch.pageMaps ?? []) {
    for (const item of mcItemsOf(map)) rowIds[item.sheetRow] = item.questionId;
  }
  return {
    quiz: SCAN_QUIZ,
    batch,
    rowIds,
    order: CHOICE_ORDER,
    sheets: STUDENTS.map((_, i) => studentSheet(i, rowIds.length, 4)),
  };
}

const HANDWRITING = [
  'Plants need light to make their own food.',
  'The leaves take in sunlight and use it to',
  'turn water and carbon dioxide into sugar.',
  'Without light the plant cannot grow.',
];

async function drawPage(
  fixture: Fixture,
  student: number,
  page: number
): Promise<Blob | null> {
  await document.fonts.load('40px "Patrick Hand"').catch(() => []);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(PAGE_WIDTH_MM * MM);
  canvas.height = Math.round(PAGE_HEIGHT_MM * MM);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const rand = seeded(student * 31 + page);
  const px = (mm: number) => mm * MM;
  ctx.fillStyle = '#f1f1ee';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < 9000; i++) {
    const g = 222 + Math.floor(rand() * 28);
    ctx.fillStyle = `rgb(${g},${g},${g})`;
    ctx.fillRect(rand() * canvas.width, rand() * canvas.height, 1.3, 1.3);
  }
  ctx.fillStyle = '#111';
  const s = REGISTRATION_MARK_SIZE_MM;
  for (const c of REGISTRATION_MARK_CENTERS_MM) {
    ctx.fillRect(px(c.x - s / 2), px(c.y - s / 2), px(s), px(s));
  }
  for (let i = 0; i < MARKER_CELL_COUNT; i++) {
    if ((i * 37 + page * 11) % 3 !== 0) continue;
    const r = markerCellRectMm(i);
    ctx.fillRect(px(r.x), px(r.y), px(r.w), px(r.h));
  }
  ctx.fillStyle = '#222';
  ctx.font = `600 ${px(4.2)}px Lexend, sans-serif`;
  ctx.fillText(fixture.quiz.title, px(20), px(26));
  ctx.font = `${px(3.2)}px Lexend, sans-serif`;
  ctx.fillText(`Seat ${student + 1}  ·  Page ${page}`, px(20), px(32));
  ctx.fillText('Name', px(20), px(42));
  ctx.strokeStyle = '#555';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(px(33), px(43));
  ctx.lineTo(px(120), px(43));
  ctx.stroke();
  const [last, first] = STUDENTS[student].split(', ');
  ctx.font = `${px(6.5)}px "Patrick Hand", cursive`;
  ctx.fillStyle = 'rgb(55,55,55)';
  ctx.fillText(`${first} ${last}`, px(36), px(41.5));

  const sheet = fixture.sheets[student];
  const drawRow = (
    row: number,
    label: string,
    origin: { x: number; y: number },
    bubble: (choice: number) => RectMm
  ) => {
    ctx.fillStyle = '#222';
    ctx.font = `600 ${px(3.3)}px Lexend, sans-serif`;
    ctx.fillText(label, px(origin.x), px(origin.y + 4));
    for (let c = 0; c < fixture.batch.choiceCount; c++) {
      const b = bubble(c);
      const cx = px(b.x + b.w / 2);
      const cy = px(b.y + b.h / 2);
      ctx.strokeStyle = '#444';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, px(b.w / 2), 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#666';
      ctx.font = `${px(2.6)}px Lexend, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(CHOICE_LETTERS[c], cx, cy + px(0.9));
      ctx.textAlign = 'start';
      const full = sheet.filled[row] === c;
      const faint = sheet.faint[row] === c;
      if (full || faint) {
        const shade = full ? 45 + Math.floor(rand() * 20) : 170;
        ctx.fillStyle = `rgba(${shade},${shade},${shade},${full ? 0.95 : 0.7})`;
        ctx.beginPath();
        ctx.ellipse(
          cx + (rand() - 0.5) * 2,
          cy + (rand() - 0.5) * 2,
          px(b.w / 2) * (faint ? 0.6 : 1.02),
          px(b.h / 2) * (faint ? 0.45 : 0.98),
          rand() * 0.5,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
    }
  };

  const map = fixture.batch.pageMaps?.find((m) => m.page === page);
  if (map) {
    for (const item of mcItemsOf(map)) {
      drawRow(item.sheetRow, item.label, item.originMm, (c) =>
        itemBubbleRectMm(item, c, map.grid)
      );
    }
    for (const item of writtenItemsOf(map)) {
      const h = item.headerMm;
      ctx.fillStyle = '#222';
      ctx.font = `600 ${px(3.3)}px Lexend, sans-serif`;
      const q = fixture.quiz.questions.find((x) => x.id === item.questionId);
      ctx.fillText(`${item.label}. ${q?.text ?? ''}`, px(h.x), px(h.y + 4));
      const b = item.boxMm;
      ctx.strokeStyle = '#777';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(px(b.x), px(b.y), px(b.w), px(b.h));
      ctx.strokeStyle = '#bbb';
      for (let y = b.y + 8; y < b.y + b.h; y += 8) {
        ctx.beginPath();
        ctx.moveTo(px(b.x + 2), px(y));
        ctx.lineTo(px(b.x + b.w - 2), px(y));
        ctx.stroke();
      }
      ctx.fillStyle = 'rgb(60,60,60)';
      ctx.font = `${px(5.6)}px "Patrick Hand", cursive`;
      HANDWRITING.forEach((line, i) => {
        if (b.y + 8 * (i + 1) > b.y + b.h) return;
        ctx.fillText(line, px(b.x + 3), px(b.y + 8 * (i + 1) - 1.2));
      });
    }
  } else {
    const perPage = 50;
    fixture.rowIds.forEach((_, row) => {
      if (Math.floor(row / perPage) + 1 !== page) return;
      const origin = mcRowOriginMm(row % perPage, 2);
      drawRow(row, String(row + 1), origin, (c) =>
        bubbleRectAtOriginMm(origin, c, 2)
      );
    });
  }
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
}

const studentKey = (i: number) => `paper-${i + 1}`;

function buildResponses(fixture: Fixture): QuizResponse[] {
  return STUDENTS.map((_, i) => {
    const sheet = fixture.sheets[i];
    const answers: QuizResponseAnswer[] = fixture.rowIds.flatMap((id, row) => {
      const at = sheet.filled[row];
      return [
        at === null
          ? { questionId: id, answer: '', answeredAt: 1, unresponded: 'passed' }
          : { questionId: id, answer: fixture.order[id][at], answeredAt: 1 },
      ];
    });
    const written = fixture.quiz.questions.filter(
      (q) => q.type === 'free-response'
    );
    for (const q of written) {
      answers.push({
        questionId: q.id,
        answer: `<p>${HANDWRITING.join(' ')}</p>`,
        answeredAt: 1,
        paperScanId: 'scan-A',
        paperTranscript: 'done',
        artifacts: [
          {
            id: `hw_scan-A_${q.id}`,
            slot: 'primary',
            kind: 'handwriting',
            storagePath: 'x',
            uploadState: 'uploaded',
          },
        ],
      });
    }
    return {
      studentUid: studentKey(i),
      _responseKey: studentKey(i),
      status: 'completed',
      submittedAt: 1,
      paperBatchId: fixture.batch.id,
      paperSeat: i + 1,
      answers,
      paperPages: Array.from({ length: fixture.batch.pagesPerSheet }, (_, p) =>
        keptPageArtifactFor('scan-A', p + 1)
      ),
    } as unknown as QuizResponse;
  });
}

export const PaperScanGraderDevHarness: React.FC = () => {
  const [kind] = useState(sheetKind);
  const fixture = useMemo(() => buildFixture(kind), [kind]);
  const [responses, setResponses] = useState(() => buildResponses(fixture));
  const names = useMemo(
    () => new Map(STUDENTS.map((n, i) => [studentKey(i), n])),
    []
  );
  const dashboard = useMemo(
    () =>
      ({
        toasts: [],
        addToast: noop,
        removeToast: noop,
      }) as unknown as DashboardContextValue,
    []
  );
  const loadKeptPage = useMemo<KeptPageLoader>(
    () => (_sessionId, ref) =>
      drawPage(
        fixture,
        Number(ref.responseKey.replace('paper-', '')) - 1,
        ref.page
      ),
    [fixture]
  );
  const resolveCrop = useMemo<PaperCropResolver>(
    () => async (req) => {
      const student = Number(req.responseKey.replace('paper-', '')) - 1;
      const map = fixture.batch.pageMaps?.find((m) =>
        writtenItemsOf(m).some((w) => w.questionId === req.questionId)
      );
      const box = map
        ? writtenItemsOf(map).find((w) => w.questionId === req.questionId)
            ?.boxMm
        : undefined;
      const blob = map ? await drawPage(fixture, student, map.page) : null;
      if (!blob || !box) throw new Error('no crop');
      const img = await createImageBitmap(blob);
      const c = document.createElement('canvas');
      c.width = Math.round((box.w + 4) * MM);
      c.height = Math.round((box.h + 4) * MM);
      c.getContext('2d')?.drawImage(
        img,
        (box.x - 2) * MM,
        (box.y - 2) * MM,
        c.width,
        c.height,
        0,
        0,
        c.width,
        c.height
      );
      return c.toDataURL('image/jpeg', 0.85);
    },
    [fixture]
  );
  const onSaveGrade = useCallback(
    (responseKey: string, key: string, g: WrittenAnswerGrade) => {
      setResponses((prev) =>
        prev.map((r) =>
          r._responseKey === responseKey
            ? { ...r, grading: { ...r.grading, [key]: g } }
            : r
        )
      );
      return Promise.resolve();
    },
    []
  );
  const paperActions = useMemo<PaperWrittenActions>(
    () => ({
      updateTranscript: () =>
        Promise.resolve({ answer: '', snapshotRewritten: false }),
      applyNewerScan: () =>
        Promise.resolve({ scanId: 'scan-A', paperTranscript: 'blank' }),
      transcribeBlank: () => Promise.resolve(),
      retry: () => Promise.resolve(),
      setBubble: ({ responseKey, questionId, answer }) => {
        setResponses((prev) =>
          prev.map((r) =>
            r._responseKey === responseKey
              ? {
                  ...r,
                  answers: r.answers.map((a) =>
                    a.questionId === questionId ? { ...a, answer } : a
                  ),
                }
              : r
          )
        );
        return new Promise((resolve) => setTimeout(resolve, 300));
      },
    }),
    []
  );
  const onClearGrade = useCallback((responseKey: string, key: string) => {
    setResponses((prev) =>
      prev.map((r) => {
        if (r._responseKey !== responseKey) return r;
        const grading = { ...r.grading };
        delete grading[key];
        return { ...r, grading };
      })
    );
    return Promise.resolve();
  }, []);
  const params = new URLSearchParams(window.location.search);
  const startQuestion = params.get('q') ?? fixture.quiz.questions[4].id;
  const startStudent = params.get('student') ?? studentKey(0);
  return (
    <DashboardContext.Provider value={dashboard}>
      <DialogProvider>
        <AuthProvider>
          <div className="h-screen [height:100dvh] bg-slate-700" />
          <FreeResponseGrader
            quiz={fixture.quiz}
            responses={responses}
            displayNameByResponseKey={names}
            teacherUid="mock-user-id"
            sessionId="session-paper"
            initialTarget={{
              questionId: startQuestion,
              responseKey: startStudent,
            }}
            graderMode={
              params.get('mode') === 'student' ? 'student' : 'question'
            }
            overrideAutoScores
            resolvePaperCrop={resolveCrop}
            paperActions={paperActions}
            loadPaperBatch={() => Promise.resolve(fixture.batch)}
            loadKeptPage={loadKeptPage}
            autoAdvance={false}
            onSaveGrade={onSaveGrade}
            onClearGrade={onClearGrade}
            onClose={noop}
          />
          <DialogContainer />
        </AuthProvider>
      </DialogProvider>
    </DashboardContext.Provider>
  );
};
