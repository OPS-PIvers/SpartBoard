// PlcTeammatePrintModal — the teammate picker, the "what would print" preview
// and the print itself (docs/plans/shipped/PLC_DELEGATED_PAPER_PRINTING.md §6).
//
// What matters here is that the browser sends SELECTIONS and prints the seat
// map it is handed back (D16): it never plans a batch of its own.

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import type { Plc, PlcMember } from '@/types';
import type { PaperPrintJob } from '@/utils/paperSheetPrint';
import { driveImageUrl } from '@/utils/quizStimuli';
import type { TeammatePrintContext } from '@/hooks/usePlcTeammatePrintContext';

/** Features the signed-in teacher has; empty means handwritten boxes are off. */
const features = new Set<string>();
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ canAccessFeature: (id: string) => features.has(id) }),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    i18n: { language: 'en' },
    t: (_k: string, o?: Record<string, unknown>) => {
      const plural = o?.count === 1 ? 'defaultValue_one' : 'defaultValue_other';
      let template = (o?.[plural] ?? o?.defaultValue ?? _k) as string;
      if (o) {
        for (const [key, value] of Object.entries(o)) {
          template = template.replace(
            new RegExp(`{{${key}}}`, 'g'),
            String(value)
          );
        }
      }
      return template;
    },
  }),
}));

/**
 * Sheet stimuli reach a teammate only through the link-shared URL, so the
 * resolver is driven here by which URLs an <img> agrees to load.
 */
let loadableUrls = new Set<string>();
/** URLs whose <img> neither loads nor errors, so the resolver stays in flight. */
let pendingUrls = new Set<string>();
const getDriveFileAsBlob = vi.fn(() => Promise.resolve(null));
vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => ({ getDriveFileAsBlob }),
}));

let mockState: {
  context: TeammatePrintContext | null;
  loading: boolean;
  error: string | null;
};
const requested = vi.fn();
const createBatch = vi.fn();
const withdrawBatch = vi.fn();
vi.mock('@/hooks/usePlcTeammatePrintContext', async (importActual) => {
  const actual =
    await importActual<typeof import('@/hooks/usePlcTeammatePrintContext')>();
  return {
    ...actual,
    useTeammatePrintContext: (
      plcId: string,
      plcQuizId: string,
      targetUid: string | null
    ) => {
      requested(plcId, plcQuizId, targetUid);
      return targetUid === null
        ? { context: null, loading: false, error: null }
        : mockState;
    },
    createTeammatePaperBatch: (request: unknown) =>
      createBatch(request) as unknown,
    withdrawTeammatePaperBatch: (request: unknown) =>
      withdrawBatch(request) as unknown,
  };
});

import { PlcTeammatePrintModal } from '@/components/plc/PlcTeammatePrintModal';

const plc = { id: 'plc-1', name: 'Math 8' } as Plc;

const teammates: PlcMember[] = [
  {
    uid: 'uid-bob',
    email: 'bob@school.edu',
    displayName: 'Bob Teacher',
    role: 'member',
    joinedAt: 1,
    status: 'active',
  },
  {
    uid: 'uid-ann',
    email: 'ann@school.edu',
    displayName: 'Ann Teacher',
    role: 'lead',
    joinedAt: 1,
    status: 'active',
  },
];

function makeContext(
  overrides: Partial<TeammatePrintContext> = {}
): TeammatePrintContext {
  return {
    targetUid: 'uid-bob',
    targetName: 'Bob Teacher',
    hasCopy: true,
    quizId: 'their-quiz',
    driveReachable: true,
    contentSource: 'drive',
    quiz: { id: 'their-quiz', title: 'Unit 3 CFA', questions: [{}, {}, {}] },
    rosters: [
      {
        id: 'r1',
        name: 'Period 1',
        studentCount: 2,
        students: [
          { id: 's1', firstName: 'Ada', lastName: 'Byron' },
          { id: 's2', firstName: 'Alan', lastName: 'Turing' },
        ],
      },
      { id: 'r2', name: 'Period 4', studentCount: 3, students: [] },
    ],
    existingBatches: [],
    ...overrides,
  };
}

const print = vi.fn<(job: PaperPrintJob) => void>();

const open = (
  context: TeammatePrintContext | null = makeContext(),
  ownerName?: string
) => {
  mockState = { context, loading: false, error: null };
  render(
    <PlcTeammatePrintModal
      plc={plc}
      plcQuizId="plc-quiz-1"
      quizTitle="Unit 3 CFA"
      teammates={teammates}
      onClose={vi.fn()}
      print={print}
      {...(ownerName ? { ownerName } : {})}
    />
  );
};

const PRINTED = {
  batch: {
    id: 'batch-99',
    quizId: 'their-quiz',
    questionCount: 3,
    choiceCount: 4,
    rosterIds: ['r1'],
    seats: {},
    spareSeats: [],
    pagesPerSheet: 1,
    createdAt: 1,
  },
  sheets: [{ seat: 1 }],
  quizTitle: 'Unit 3 CFA',
  printedForTeacherName: 'Bob Teacher',
  testPaper: [{ row: 1, text: 'Q1', choices: ['a', 'b'] }],
  createdCopy: false,
};

const pick = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name: new RegExp(name) }));

beforeEach(() => {
  loadableUrls = new Set<string>();
  pendingUrls = new Set<string>();
  vi.stubGlobal(
    'Image',
    class {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(value: string) {
        if (pendingUrls.has(value)) return;
        queueMicrotask(() =>
          loadableUrls.has(value) ? this.onload?.() : this.onerror?.()
        );
      }
    }
  );
  requested.mockClear();
  features.clear();
  print.mockReset();
  createBatch.mockReset();
  createBatch.mockResolvedValue(PRINTED);
  withdrawBatch.mockReset();
  withdrawBatch.mockResolvedValue(undefined);
});

describe('PlcTeammatePrintModal', () => {
  it('lists teammates alphabetically and fetches nothing until one is picked', () => {
    open();
    expect(requested).toHaveBeenCalledWith('plc-1', 'plc-quiz-1', null);
    const names = screen
      .getAllByRole('button')
      .map((b) => b.textContent ?? '')
      .filter((text) => text.includes('@school.edu'));
    expect(names[0]).toContain('Ann Teacher');
    expect(names[1]).toContain('Bob Teacher');
  });

  it('loads the picked teammate and shows what would print', () => {
    open();
    pick('Bob Teacher');
    expect(requested).toHaveBeenLastCalledWith(
      'plc-1',
      'plc-quiz-1',
      'uid-bob'
    );
    expect(screen.getByText('Unit 3 CFA')).toBeInTheDocument();
    expect(screen.getByText('3 questions')).toBeInTheDocument();
    expect(screen.getByText('Period 1')).toBeInTheDocument();
  });

  it('counts sheets as classes and students are picked', () => {
    open();
    pick('Bob Teacher');
    fireEvent.change(screen.getByLabelText(/Blank spare sheets/), {
      target: { value: '0' },
    });
    expect(screen.getByText('0 sheets')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Period 1' }));
    expect(screen.getByText('2 sheets')).toBeInTheDocument();

    // A class with no names available still prints its full count (D19).
    fireEvent.click(screen.getByRole('checkbox', { name: 'Period 4' }));
    expect(screen.getByText('5 sheets')).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /Show students in Period 1/ })
    );
    fireEvent.click(screen.getByRole('checkbox', { name: 'Byron, Ada' }));
    expect(screen.getByText('4 sheets')).toBeInTheDocument();
  });

  it('cannot print when nothing is selected', () => {
    open();
    pick('Bob Teacher');
    fireEvent.change(screen.getByLabelText(/Blank spare sheets/), {
      target: { value: '0' },
    });
    expect(screen.getByRole('button', { name: /^Print$/ })).toBeDisabled();
  });

  it('explains a spares-only stack when Drive is unreachable', () => {
    open(
      makeContext({
        driveReachable: false,
        contentSource: 'synced-group',
        rosters: [
          {
            id: 'r1',
            name: 'Period 1',
            studentCount: 2,
            students: [],
            loadError: 'no-drive-access',
          },
        ],
      })
    );
    pick('Bob Teacher');
    expect(
      screen.getByText(/Can’t reach Bob Teacher’s Google Drive/)
    ).toBeInTheDocument();
    expect(screen.getByText('2 unnamed sheets')).toBeInTheDocument();
  });

  it('says the copy lands on their next sign-in when they have none (D20)', () => {
    open(
      makeContext({
        hasCopy: false,
        quizId: null,
        driveReachable: false,
        contentSource: 'synced-group',
        rosters: [],
      })
    );
    pick('Bob Teacher');
    expect(
      screen.getByText(/goes into Bob Teacher’s library/)
    ).toBeInTheDocument();
    // It is an explanation, not a refusal: the unnamed-stack banner still shows.
    expect(screen.getByText(/print without student names/)).toBeInTheDocument();
  });

  it('flags content that came from the PLC copy rather than theirs', () => {
    open(makeContext({ contentSource: 'synced-group' }));
    pick('Bob Teacher');
    expect(screen.getByText(/Uses the PLC’s shared copy/)).toBeInTheDocument();
  });

  it('warns that a stack already exists for this teacher and quiz', () => {
    open(
      makeContext({
        existingBatches: [
          {
            id: 'b1',
            createdAt: 1,
            sheetCount: 20,
            printedByName: 'Ann Teacher',
          },
        ],
      })
    );
    pick('Bob Teacher');
    expect(
      screen.getByText(/already has 1 stack\(s\) for this assessment/)
    ).toBeInTheDocument();
  });

  it('goes back to the picker and drops the previous selection', () => {
    open();
    pick('Bob Teacher');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Period 1' }));
    // Two students plus the two spares the modal defaults to.
    expect(screen.getByText('4 sheets')).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Pick a different teacher' })
    );
    pick('Bob Teacher');
    expect(screen.getByText('2 sheets')).toBeInTheDocument();
  });

  it('surfaces a failed load instead of an empty preview', () => {
    mockState = { context: null, loading: false, error: 'Permission denied.' };
    render(
      <PlcTeammatePrintModal
        plc={plc}
        plcQuizId="plc-quiz-1"
        quizTitle="Unit 3 CFA"
        teammates={teammates}
        onClose={vi.fn()}
      />
    );
    pick('Bob Teacher');
    expect(screen.getByText('Permission denied.')).toBeInTheDocument();
  });

  it('says so when the PLC has no other members', () => {
    mockState = { context: null, loading: false, error: null };
    render(
      <PlcTeammatePrintModal
        plc={plc}
        plcQuizId="plc-quiz-1"
        quizTitle="Unit 3 CFA"
        teammates={[]}
        onClose={vi.fn()}
      />
    );
    expect(
      screen.getByText('This team has no other members yet.')
    ).toBeInTheDocument();
  });
});

describe('PlcTeammatePrintModal — printing', () => {
  const printBobsPeriod1 = async () => {
    open();
    pick('Bob Teacher');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Period 1' }));
    fireEvent.click(screen.getByRole('button', { name: /^Print$/ }));
    await waitFor(() => expect(createBatch).toHaveBeenCalled());
  };

  it('sends selections, never a seat map', async () => {
    open();
    pick('Bob Teacher');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Period 1' }));
    fireEvent.click(
      screen.getByRole('button', { name: /Show students in Period 1/ })
    );
    fireEvent.click(screen.getByRole('checkbox', { name: 'Byron, Ada' }));
    fireEvent.click(screen.getByRole('button', { name: /^Print$/ }));

    await waitFor(() => expect(createBatch).toHaveBeenCalled());
    expect(createBatch).toHaveBeenCalledWith({
      plcId: 'plc-1',
      targetUid: 'uid-bob',
      plcQuizId: 'plc-quiz-1',
      selections: [{ rosterId: 'r1', studentIds: ['s2'] }],
      spareCount: 2,
      written: false,
      groups: true,
    });
    const sent = createBatch.mock.calls[0][0] as Record<string, unknown>;
    expect(sent).not.toHaveProperty('seats');
  });

  it('prints the stack the server planned, named for the teacher it is for', async () => {
    await printBobsPeriod1();
    await waitFor(() =>
      expect(print).toHaveBeenCalledWith({
        batchId: 'batch-99',
        quizTitle: 'Unit 3 CFA',
        questionCount: 3,
        choiceCount: 4,
        testPaper: expect.stringContaining('class="tp"'),
        testPaperStyles: expect.stringContaining('.tp '),
        sheets: PRINTED.sheets,
        printedForTeacherName: 'Bob Teacher',
      })
    );
  });

  it('asks for handwritten boxes and prints the page maps with their stems', async () => {
    features.add('paper-handwritten-responses');
    const pageMaps = [
      {
        page: 1,
        grid: 2 as const,
        items: [
          {
            kind: 'mc' as const,
            questionId: 'q1',
            sheetRow: 0,
            label: '1',
            originMm: { x: 24, y: 58 },
          },
          {
            kind: 'written' as const,
            questionId: 'q2',
            label: '2',
            headerMm: { x: 24, y: 66, w: 154, h: 13 },
            boxMm: { x: 38, y: 79, w: 140, h: 48 },
            lines: 6,
          },
        ],
      },
    ];
    createBatch.mockResolvedValue({
      ...PRINTED,
      batch: { ...PRINTED.batch, layoutVersion: 2, pageMaps },
      testPaper: [
        { row: 1, text: 'Q1', choices: ['a', 'b'] },
        { row: 2, text: 'Explain Q2', choices: [], written: true },
      ],
    });
    await printBobsPeriod1();
    expect(createBatch.mock.calls[0][0]).toMatchObject({ written: true });
    await waitFor(() => expect(print).toHaveBeenCalled());
    expect(print.mock.calls[0][0]).toMatchObject({
      pageMaps,
      writtenTexts: { q2: 'Explain Q2' },
    });
  });

  it('prints the response sheet only, with no test paper or stems', async () => {
    features.add('paper-handwritten-responses');
    createBatch.mockResolvedValue({
      ...PRINTED,
      batch: { ...PRINTED.batch, answersOnly: true },
    });
    open();
    pick('Bob Teacher');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Period 1' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Responses only' }));
    fireEvent.click(screen.getByRole('button', { name: /^Print$/ }));
    await waitFor(() => expect(print).toHaveBeenCalled());
    expect(createBatch.mock.calls[0][0]).toMatchObject({ answersOnly: true });
    const job = print.mock.calls[0][0];
    expect(job.testPaper).toBeUndefined();
    expect(job.writtenTexts).toBeUndefined();
    expect(
      await screen.findByText('Only the response sheets printed.')
    ).toBeInTheDocument();
  });

  it('opens each packet with the matching test paper', async () => {
    await printBobsPeriod1();
    await waitFor(() => expect(print).toHaveBeenCalled());
    const paper = print.mock.calls[0][0].testPaper ?? '';
    expect(paper).toContain('Unit 3 CFA');
    expect(
      screen.queryByRole('button', { name: /Print test paper/ })
    ).toBeNull();
  });

  it('prints the owner’s question stimuli on the test paper', async () => {
    createBatch.mockResolvedValue({
      ...PRINTED,
      testPaper: [
        { row: 1, questionId: 'q1', text: 'Q1', choices: ['a', 'b'] },
        { row: 2, questionId: 'q2', text: 'Q2', choices: ['a', 'b'] },
      ],
    });
    open(
      makeContext({
        quiz: {
          id: 'their-quiz',
          title: 'Unit 3 CFA',
          questions: [
            { id: 'q1', stimulusIds: ['story', 'note'] },
            { id: 'q2', stimulusIds: ['story'] },
          ],
          stimuli: [
            { id: 'story', type: 'text', url: '', text: 'A shared story' },
            { id: 'note', type: 'text', url: '', text: 'A short note' },
          ],
        },
      })
    );
    pick('Bob Teacher');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Period 1' }));
    fireEvent.click(screen.getByRole('button', { name: /^Print$/ }));
    await waitFor(() => expect(print).toHaveBeenCalled());
    const paper = print.mock.calls[0][0].testPaper ?? '';
    // The shared story prints once as Resource A; the note prints with question 1.
    expect(paper.match(/A shared story/g)).toHaveLength(1);
    expect(paper).toContain('A short note');
    expect(paper.match(/Use Resource A\./g)).toHaveLength(2);
  });

  it('says so when it had to add the quiz to their library', async () => {
    createBatch.mockResolvedValue({ ...PRINTED, createdCopy: true });
    await printBobsPeriod1();
    expect(
      await screen.findByText(/was added to Bob Teacher’s library/)
    ).toBeInTheDocument();
  });

  it('lets the helper take back a stack they just printed', async () => {
    await printBobsPeriod1();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Remove this stack' })
    );
    await waitFor(() =>
      expect(withdrawBatch).toHaveBeenCalledWith({
        plcId: 'plc-1',
        targetUid: 'uid-bob',
        plcQuizId: 'plc-quiz-1',
        batchId: 'batch-99',
      })
    );
    expect(
      await screen.findByText('That print run has been removed')
    ).toBeInTheDocument();
  });

  it('surfaces a refused print and leaves nothing to take back', async () => {
    createBatch.mockRejectedValue(new Error('This PLC has turned it off.'));
    open();
    pick('Bob Teacher');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Period 1' }));
    fireEvent.click(screen.getByRole('button', { name: /^Print$/ }));
    expect(
      await screen.findByText('This PLC has turned it off.')
    ).toBeInTheDocument();
    expect(print).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('button', { name: 'Remove this stack' })
    ).toBeNull();
  });

  it('still offers to take the stack back when the print window is blocked', async () => {
    print.mockImplementation(() => {
      throw new Error('Allow pop-ups to print.');
    });
    await printBobsPeriod1();
    expect(
      await screen.findByText('Allow pop-ups to print.')
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Remove this stack' })
    ).toBeInTheDocument();
  });

  it('still prints for a teammate with no copy and no Drive (D20)', () => {
    open(
      makeContext({
        hasCopy: false,
        quizId: null,
        driveReachable: false,
        contentSource: 'synced-group',
        rosters: [],
      })
    );
    pick('Bob Teacher');
    // Spares alone are a printable stack, so the button is live.
    expect(screen.getByRole('button', { name: /^Print$/ })).toBeEnabled();
  });

  describe('sheet stimuli the owner may not have shared', () => {
    const shared = {
      id: 'stim-shared',
      label: 'Unit 3 graph',
      source: 'image' as const,
      driveFileId: 'drive-shared',
    };
    const priv = {
      id: 'stim-private',
      label: "Amelia's map",
      source: 'image' as const,
      driveFileId: 'drive-private',
    };
    const withStimuli = (...paperSheetStimuli: (typeof shared)[]) =>
      makeContext({
        quiz: {
          id: 'their-quiz',
          title: 'Unit 3 CFA',
          questions: [{}, {}, {}],
          paperSheetStimuli,
        },
      });

    it('prints the ones the owner shared', async () => {
      loadableUrls.add(driveImageUrl('drive-shared'));
      open(withStimuli(shared));
      pick('Bob Teacher');
      fireEvent.click(screen.getByRole('checkbox', { name: 'Period 1' }));
      await waitFor(() =>
        expect(screen.getByRole('button', { name: /^Print$/ })).toBeEnabled()
      );
      fireEvent.click(screen.getByRole('button', { name: /^Print$/ }));
      await waitFor(() => expect(print).toHaveBeenCalled());
      expect(print.mock.calls[0][0]).toMatchObject({
        sheetStimuli: [shared],
        stimulusImageSrc: { 'stim-shared': driveImageUrl('drive-shared') },
      });
    });

    it('names an unshared one and says who to ask, rather than blocking', async () => {
      loadableUrls.add(driveImageUrl('drive-shared'));
      open(withStimuli(shared, priv), 'Amelia Ruiz');
      pick('Bob Teacher');
      const banner = await screen.findByText(/shared with the PLC/);
      expect(banner).toHaveTextContent("Amelia's map");
      expect(banner).toHaveTextContent(
        "This picture isn’t shared with the PLC: “Amelia's map”. It won’t print. Ask Amelia Ruiz to share it"
      );
      // The one the owner did share is not named as a problem.
      expect(banner).not.toHaveTextContent('Unit 3 graph');

      fireEvent.click(screen.getByRole('checkbox', { name: 'Period 1' }));
      fireEvent.click(screen.getByRole('button', { name: /^Print$/ }));
      await waitFor(() => expect(print).toHaveBeenCalled());
      // The sheet still prints; the image the teammate cannot open is left out.
      expect(print.mock.calls[0][0].sheetStimuli).toEqual([shared]);
    });

    it('uses the plural wording when several are unshared', async () => {
      open(
        withStimuli(priv, { ...priv, id: 'stim-two', label: 'Second map' }),
        'Amelia Ruiz'
      );
      pick('Bob Teacher');
      const banner = await screen.findByText(/shared with the PLC/);
      expect(banner).toHaveTextContent(
        "These pictures aren’t shared with the PLC: “Amelia's map”, “Second map”. They won’t print. Ask Amelia Ruiz to share them"
      );
    });

    it('falls back to naming nobody when the sharer is unknown', async () => {
      open(withStimuli(priv));
      pick('Bob Teacher');
      expect(
        await screen.findByText(/Whoever added it can share it/)
      ).toBeInTheDocument();
    });

    it('holds the print until the images have answered', () => {
      pendingUrls.add(driveImageUrl('drive-shared'));
      open(withStimuli(shared));
      pick('Bob Teacher');
      fireEvent.click(screen.getByRole('checkbox', { name: 'Period 1' }));
      // Printing now would leave the image out with nothing said about it.
      expect(screen.getByRole('button', { name: /^Print$/ })).toBeDisabled();
      expect(print).not.toHaveBeenCalled();
    });

    it('prints a custom image answer box and falls back to lines when unshared', async () => {
      features.add('paper-handwritten-responses');
      loadableUrls.add(driveImageUrl('drive-box'));
      const written = (questionId: string) => ({
        kind: 'written' as const,
        questionId,
        label: '1',
        style: 'image' as const,
        headerMm: { x: 24, y: 66, w: 154, h: 13 },
        boxMm: { x: 38, y: 79, w: 140, h: 48 },
        lines: 6,
      });
      createBatch.mockResolvedValue({
        ...PRINTED,
        batch: {
          ...PRINTED.batch,
          layoutVersion: 2,
          pageMaps: [
            {
              page: 1,
              grid: 2 as const,
              items: [written('q-a'), written('q-b')],
            },
          ],
        },
        testPaper: [],
      });
      const box = (id: string, file: string) => ({
        id: `q-${id}`,
        paperBoxStyle: 'image',
        paperBoxImage: { id: `img-${id}`, source: 'image', driveFileId: file },
      });
      open(
        makeContext({
          quiz: {
            id: 'their-quiz',
            title: 'Unit 3 CFA',
            questions: [box('a', 'drive-box'), box('b', 'drive-nope')],
          },
        })
      );
      pick('Bob Teacher');
      fireEvent.click(screen.getByRole('checkbox', { name: 'Period 1' }));
      await waitFor(() =>
        expect(screen.getByRole('button', { name: /^Print$/ })).toBeEnabled()
      );
      fireEvent.click(screen.getByRole('button', { name: /^Print$/ }));
      await waitFor(() => expect(print).toHaveBeenCalled());
      expect(createBatch).toHaveBeenCalledWith(
        expect.objectContaining({ boxImageQuestionIds: ['q-a'] })
      );
      expect(print.mock.calls[0][0].writtenImages).toEqual({
        'q-a': driveImageUrl('drive-box'),
      });
    });

    it('names an unlabeled unshared answer box image by its question number', async () => {
      features.add('paper-handwritten-responses');
      open(
        makeContext({
          quiz: {
            id: 'their-quiz',
            title: 'Unit 3 CFA',
            questions: [
              { id: 'q-a' },
              {
                id: 'q-b',
                paperBoxStyle: 'image',
                paperBoxImage: {
                  id: 'img-b',
                  source: 'image',
                  driveFileId: 'drive-nope',
                },
              },
            ],
          },
        })
      );
      pick('Bob Teacher');
      const banner = await screen.findByText(/shared with the PLC/);
      expect(banner).toHaveTextContent(
        'This picture isn’t shared with the PLC: Question 2.'
      );
    });

    it('drops the name list when no unshared image can be named', async () => {
      open(
        withStimuli(
          { ...priv, label: '' },
          { ...priv, id: 'stim-two', label: '' }
        ),
        'Amelia Ruiz'
      );
      pick('Bob Teacher');
      const banner = await screen.findByText(/shared with the PLC/);
      expect(banner).toHaveTextContent(
        'Some pictures aren’t shared with the PLC. They won’t print. Ask Amelia Ruiz to share them'
      );
      expect(banner).not.toHaveTextContent(':');
    });

    it('says nothing when the quiz has no sheet images at all', async () => {
      await printBobsPeriod1();
      expect(screen.queryByText(/shared with the PLC/)).toBeNull();
      expect(print.mock.calls[0][0]).not.toHaveProperty('sheetStimuli');
    });
  });
});
