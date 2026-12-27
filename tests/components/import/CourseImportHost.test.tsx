import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { CourseImportApi } from '@/components/import/course/courseImportApi';
import type { CourseRow } from '@/utils/import/coursePlan';
import type { ActivityWallImportData } from '@/components/widgets/ActivityWall/adapters/activityWallImportAdapter';

const mocks = vi.hoisted(() => ({
  api: { current: null as CourseImportApi | null },
  realScreen: false,
  pageText: '',
  saveActivity: vi.fn(),
  uploadAndRegisterPdf: vi.fn(),
  saveSet: vi.fn(),
  sets: [] as { id: string; sourceKey?: string }[],
  walls: [] as { id: string; sourceKey?: string }[],
  pdfDocs: [] as Record<string, unknown>[],
  pdfFile: new File(['%PDF'], 'lab.pdf'),
}));

vi.mock(
  '@/components/import/course/CourseImportScreen',
  async (importOriginal) => {
    const { CourseImportScreen: Screen } =
      await importOriginal<
        typeof import('@/components/import/course/CourseImportScreen')
      >();
    return {
      CourseImportScreen: (props: React.ComponentProps<typeof Screen>) => {
        mocks.api.current = props.api;
        return mocks.realScreen ? <Screen {...props} /> : null;
      },
    };
  }
);
vi.mock('@/components/import/course/readCourse', () => ({
  readCourseExport: () =>
    Promise.resolve({
      title: 'Biology',
      tests: [],
      banks: [],
      materials: [
        {
          id: 'v1',
          kind: 'page',
          title: 'Vocab',
          folderPath: [],
          text: mocks.pageText,
        },
      ],
    }),
}));

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(() => ({})),
  onSnapshot: vi.fn(
    (
      _ref: unknown,
      next: (snap: { docs: { get: (key: string) => unknown }[] }) => void
    ) => {
      next({
        docs: mocks.pdfDocs.map((data) => ({ get: (key) => data[key] })),
      });
      return () => undefined;
    }
  ),
}));
vi.mock('@/config/firebase', () => ({ db: {} }));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'teacher-1' },
    canAccessWidget: () => true,
    canAccessFeature: () => true,
    featurePermissions: [],
    selectedBuildings: [],
  }),
}));
vi.mock('@/context/useDashboard', () => ({ useDashboard: () => ({}) }));
vi.mock('@/hooks/useFolders', () => ({
  useFolders: () => ({
    folders: [],
    createFolder: vi.fn(),
    moveItem: vi.fn(),
  }),
}));
vi.mock('@/hooks/useQuiz', () => ({
  useQuiz: () => ({ quizzes: [], saveQuiz: vi.fn() }),
}));
vi.mock('@/hooks/useQuestionBanks', () => ({
  useQuestionBanks: () => ({ banks: [], saveBank: vi.fn() }),
}));
vi.mock('@/hooks/useFlashcardSets', () => ({
  useFlashcardSets: () => ({ sets: mocks.sets, saveSet: mocks.saveSet }),
}));
vi.mock('@/hooks/useActivityWallLibrary', () => ({
  useActivityWallLibrary: () => ({
    activities: mocks.walls,
    saveActivity: mocks.saveActivity,
  }),
}));
vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => ({ driveService: null }),
}));
vi.mock('@/hooks/useStorage', () => ({
  MAX_PDF_SIZE_BYTES: 1000,
  useStorage: () => ({ uploadAndRegisterPdf: mocks.uploadAndRegisterPdf }),
}));
vi.mock('@/hooks/useViewAsOutward', () => ({
  useViewAsOutward: () => ({ active: false, locked: false }),
}));
vi.mock('@/hooks/useImportConversionSettings', async () => {
  const { normalizeImportConversionSettings } =
    await import('@/config/importConversion');
  return {
    useImportConversionSettings: () =>
      normalizeImportConversionSettings({
        ai: {
          flashcards: { enabled: true },
          activityWall: { enabled: true },
        },
      }),
  };
});
vi.mock('@/hooks/useImageCompression', () => ({
  useImageCompression: () => vi.fn(),
}));
vi.mock('@/utils/quizDocumentImport', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/quizDocumentImport')>()),
  courseFileReader: () => () => Promise.resolve(mocks.pdfFile),
}));

import { CourseImportHost } from '@/components/import/course/CourseImportHost';

const wallRow: CourseRow = {
  id: 'discussion:d1',
  kind: 'discussion',
  title: 'Cells at home',
  path: ['Biology'],
  options: ['activityWall', 'skip'],
  guess: 'activityWall',
  material: {
    id: 'd1',
    kind: 'discussion',
    title: 'Cells at home',
    folderPath: [],
    text: 'Where do you see cells?',
  },
  sourceKey: 'schoology-course:Biology:discussion:d1',
};

const flashcardRow: CourseRow = {
  id: 'page:v1',
  kind: 'page',
  title: 'Vocab',
  path: ['Biology'],
  options: ['flashcards', 'skip'],
  guess: 'flashcards',
  sourceKey: 'schoology-course:Biology:page:v1',
};

const pdfRow: CourseRow = {
  id: 'file:f1',
  kind: 'file',
  title: 'Lab sheet',
  path: ['Biology'],
  options: ['pdf', 'skip'],
  guess: 'pdf',
  material: {
    id: 'f1',
    kind: 'file',
    title: 'Lab sheet',
    folderPath: [],
    fileName: 'lab.pdf',
    zipPath: 'lab.pdf',
  },
  sourceKey: 'schoology-course:Biology:file:f1',
};

const mountApi = (): CourseImportApi => {
  render(
    <CourseImportHost file={new File(['x'], 'b.imscc')} onClose={vi.fn()} />
  );
  if (!mocks.api.current) throw new Error('No api');
  return mocks.api.current;
};

describe('CourseImportHost', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.api.current = null;
    mocks.realScreen = false;
    mocks.walls = [];
    mocks.pdfDocs = [];
    mocks.sets = [];
    mocks.saveSet.mockResolvedValue(0);
    mocks.saveActivity.mockResolvedValue(undefined);
    mocks.uploadAndRegisterPdf.mockResolvedValue({ id: 'p1' });
  });

  it('stores the source key on a wall saved from a discussion', async () => {
    const api = mountApi();
    await api.save(wallRow, 'activityWall', 'Biology', false);
    expect(mocks.saveActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Cells at home',
        sourceKey: wallRow.sourceKey,
      })
    );
  });

  it('stores the source key on a wall saved from the AI review', async () => {
    const api = mountApi();
    const pageRow: CourseRow = {
      ...wallRow,
      id: 'page:p1',
      kind: 'page',
      sourceKey: 'schoology-course:Biology:page:p1',
    };
    const adapter = api.reviewAdapter(pageRow, 'activityWall', 'Biology');
    const data: ActivityWallImportData = {
      title: 'Reading',
      prompt: 'What is a cell?',
      layout: 'wall',
      sections: [],
    };
    await adapter.save(data, 'Reading');
    expect(mocks.saveActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Reading',
        sourceKey: 'schoology-course:Biology:page:p1',
      })
    );
  });

  it('saves a new flashcard set with the source key from the AI review', async () => {
    mocks.sets = [{ id: 'old', sourceKey: flashcardRow.sourceKey }];
    const api = mountApi();
    const adapter = api.reviewAdapter(flashcardRow, 'flashcards', 'Biology');
    await adapter.save(
      { cards: [{ id: 'c1', term: 'Cell', definition: 'Unit of life' }] },
      'Vocab'
    );
    expect(mocks.saveSet).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Vocab',
        sourceKey: flashcardRow.sourceKey,
      })
    );
    expect(mocks.saveSet).not.toHaveBeenCalledWith(
      expect.objectContaining({ id: 'old' })
    );
  });

  it('matches a flashcard set already saved from the same course page', () => {
    mocks.sets = [
      { id: 's1', sourceKey: flashcardRow.sourceKey },
      { id: 's2' },
    ];
    const api = mountApi();
    expect(api.isDuplicate(flashcardRow, 'flashcards', 'Biology')).toBe(true);
    expect(
      api.isDuplicate(
        { ...flashcardRow, sourceKey: 'schoology-course:Chem:page:v1' },
        'flashcards',
        'Biology'
      )
    ).toBe(false);
    expect(
      api.isDuplicate(
        { ...flashcardRow, sourceKey: undefined },
        'flashcards',
        'Biology'
      )
    ).toBe(false);
  });

  it('passes the source key to the PDF upload', async () => {
    const api = mountApi();
    await api.save(pdfRow, 'pdf', 'Biology', false);
    expect(mocks.uploadAndRegisterPdf).toHaveBeenCalledWith(
      'teacher-1',
      mocks.pdfFile,
      pdfRow.sourceKey
    );
  });

  it('matches walls and PDFs already saved from the same course item', () => {
    mocks.walls = [{ id: 'w1', sourceKey: wallRow.sourceKey }];
    mocks.pdfDocs = [{ sourceKey: pdfRow.sourceKey }, { name: 'Other' }];
    const api = mountApi();
    expect(api.isDuplicate(wallRow, 'activityWall', 'Biology')).toBe(true);
    expect(api.isDuplicate(pdfRow, 'pdf', 'Biology')).toBe(true);
    expect(
      api.isDuplicate(
        { ...pdfRow, sourceKey: 'schoology-course:Chem:file:f1' },
        'pdf',
        'Biology'
      )
    ).toBe(false);
  });

  it('does not match a wall or PDF with no source key', () => {
    mocks.walls = [{ id: 'w1' }];
    mocks.pdfDocs = [{ name: 'Lab sheet' }];
    const api = mountApi();
    expect(api.isDuplicate(wallRow, 'activityWall', 'Biology')).toBe(false);
    expect(api.isDuplicate(pdfRow, 'pdf', 'Biology')).toBe(false);
  });

  const pageSourceKey = 'schoology-course:Biology:page:v1';
  const proseText = 'Cells are the unit of life.';
  const tableText = [
    'Cell | Unit of life',
    'Nucleus | Holds DNA',
    'Ribosome | Makes proteins',
    'Membrane | Controls entry',
  ].join('\n');

  const renderPageRow = async (pageText: string) => {
    mocks.realScreen = true;
    mocks.pageText = pageText;
    mountApi();
    return screen.findByLabelText('Import Vocab as');
  };

  it('labels a page on Skip that has a matching wall', async () => {
    mocks.walls = [{ id: 'w1', sourceKey: pageSourceKey }];
    const select = await renderPageRow(proseText);
    expect(select).toHaveDisplayValue('Skip');
    expect(select.querySelectorAll('option')).toHaveLength(3);
    expect(screen.getByText(/Already in your library/)).toBeInTheDocument();
  });

  it('leaves a page unlabelled when nothing is saved', async () => {
    const select = await renderPageRow(proseText);
    expect(select).toHaveDisplayValue('Skip');
    expect(
      screen.queryByText(/Already in your library/)
    ).not.toBeInTheDocument();
  });

  it('guesses flashcards for an unsaved two-column page', async () => {
    expect(await renderPageRow(tableText)).toHaveDisplayValue(
      'Flashcards with AI'
    );
    expect(
      screen.queryByText(/Already in your library/)
    ).not.toBeInTheDocument();
  });

  it('starts a two-column page on Skip when only a wall matches', async () => {
    mocks.walls = [{ id: 'w1', sourceKey: pageSourceKey }];
    expect(await renderPageRow(tableText)).toHaveDisplayValue('Skip');
    expect(screen.getByText(/Already in your library/)).toBeInTheDocument();
  });
});
