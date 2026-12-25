import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { QuizData } from '@/types';
import {
  coerceGeneratedQuestion,
  createQuizImportAdapter,
  type QuizImportAdapterDeps,
} from './quizImportAdapter';

vi.mock('@/utils/ai', () => ({
  generateQuiz: vi.fn(),
}));
vi.mock('@/utils/quizDriveService', () => ({
  QuizDriveService: { getQuizTemplateTSV: vi.fn(() => '') },
}));

const logged = vi.fn();
vi.mock('@/utils/import/logLmsExportFailure', () => ({
  reportingLmsExportFailure: (read: Promise<unknown>) =>
    read.catch((error: unknown) => {
      logged(error);
      throw error;
    }),
}));

const readQuizDocument = vi.fn();
vi.mock('@/utils/quizDocumentImport', async () => ({
  documentKind: (
    await vi.importActual<typeof import('@/utils/quizDocumentImport/fileKind')>(
      '@/utils/quizDocumentImport/fileKind'
    )
  ).documentKind,
  readQuizDocument: (...args: unknown[]): unknown =>
    readQuizDocument(...args) as unknown,
  extractedToQuizData: (extracted: { title: string }) => ({
    ...SAMPLE_QUIZ,
    title: extracted.title,
  }),
}));
const EXTRACTED_IMAGES = [
  {
    id: 'img-1',
    blob: new Blob(['x']),
    contentType: 'image/png',
    name: 'a.png',
  },
];
const browserPdfDeps = vi.fn().mockResolvedValue({ pdf: 'deps' });
vi.mock('@/utils/quizDocumentImport/pdfBrowserDeps', () => ({
  browserPdfDeps: (...args: unknown[]): unknown =>
    browserPdfDeps(...args) as unknown,
}));

const FRESH_DRIVE_TOKEN = 'fresh-drive-file-token';
const PICKED_SHEET_URL = 'https://docs.google.com/spreadsheets/d/picked/edit';

const SAMPLE_QUIZ: QuizData = {
  id: 'quiz-1',
  title: '__quiz_import__',
  questions: [
    {
      id: 'q1',
      text: 'What is 2 + 2?',
      type: 'MC',
      timeLimit: 30,
      correctAnswer: '4',
      incorrectAnswers: ['3', '5'],
    },
  ],
  createdAt: 1,
  updatedAt: 1,
};

function makeDeps(
  overrides: Partial<QuizImportAdapterDeps> = {}
): QuizImportAdapterDeps {
  return {
    saveQuiz: vi.fn().mockResolvedValue(undefined),
    importFromSheet: vi.fn().mockResolvedValue(SAMPLE_QUIZ),
    importFromCSV: vi.fn().mockResolvedValue(SAMPLE_QUIZ),
    createQuizTemplate: vi
      .fn()
      .mockResolvedValue('https://docs.google.com/spreadsheets/d/new'),
    ensureDriveScope: vi.fn().mockResolvedValue(FRESH_DRIVE_TOKEN),
    pickSheet: vi.fn().mockResolvedValue({ url: PICKED_SHEET_URL }),
    ...overrides,
  };
}

describe('createQuizImportAdapter — drive.file token threading', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('wires pickSheet through so the wizard opens the Drive Picker (drive.file, no spreadsheets)', () => {
    const deps = makeDeps();
    const adapter = createQuizImportAdapter(deps);
    expect(adapter.pickSheet).toBe(deps.pickSheet);
    expect(adapter.supportedSources).toContain('sheet');
  });

  describe('parse (Google Sheet source)', () => {
    it('threads the fresh ensureDriveScope token into importFromSheet', async () => {
      const deps = makeDeps();
      const adapter = createQuizImportAdapter(deps);

      const result = await adapter.parse({
        kind: 'sheet',
        url: 'https://docs.google.com/spreadsheets/d/abc/edit',
      });

      expect(deps.ensureDriveScope).toHaveBeenCalledTimes(1);
      expect(deps.importFromSheet).toHaveBeenCalledTimes(1);
      expect(deps.importFromSheet).toHaveBeenCalledWith(
        'https://docs.google.com/spreadsheets/d/abc/edit',
        expect.any(String),
        FRESH_DRIVE_TOKEN
      );
      expect(result.data).toBe(SAMPLE_QUIZ);
    });

    it('degrades to the error path WITHOUT calling the Sheets API when no token is available', async () => {
      const deps = makeDeps({
        ensureDriveScope: vi.fn().mockResolvedValue(null),
      });
      const adapter = createQuizImportAdapter(deps);

      await expect(
        adapter.parse({
          kind: 'sheet',
          url: 'https://docs.google.com/spreadsheets/d/abc/edit',
        })
      ).rejects.toThrow(/Google Drive access is required/i);

      expect(deps.ensureDriveScope).toHaveBeenCalledTimes(1);
      expect(deps.importFromSheet).not.toHaveBeenCalled();
    });

    it('does NOT acquire a Drive token for CSV sources', async () => {
      const deps = makeDeps();
      const adapter = createQuizImportAdapter(deps);

      await adapter.parse({ kind: 'csv', text: 'a,b,c' });

      expect(deps.ensureDriveScope).not.toHaveBeenCalled();
      expect(deps.importFromCSV).toHaveBeenCalledTimes(1);
      expect(deps.importFromSheet).not.toHaveBeenCalled();
    });
  });

  describe('choose-all-that-apply rows from a sheet or CSV', () => {
    const WITH_MA: QuizData = {
      ...SAMPLE_QUIZ,
      questions: [
        ...SAMPLE_QUIZ.questions,
        {
          id: 'q2',
          text: 'Which are prime?',
          type: 'MA',
          timeLimit: 30,
          correctAnswer: '2|3',
          incorrectAnswers: ['4'],
        },
      ],
    };

    it('keeps them', async () => {
      const deps = makeDeps({
        importFromCSV: vi.fn().mockResolvedValue(WITH_MA),
      });
      const result = await createQuizImportAdapter(deps).parse({
        kind: 'csv',
        text: 'a,b,c',
      });
      expect(result.data.questions.map((q) => q.type)).toEqual(['MC', 'MA']);
      expect(result.warnings).toEqual([]);
    });
  });

  describe('templateHelper.createTemplate', () => {
    it('threads the fresh ensureDriveScope token into createQuizTemplate', async () => {
      const deps = makeDeps();
      const adapter = createQuizImportAdapter(deps);

      const { templateHelper } = adapter;
      if (!templateHelper) throw new Error('templateHelper should be defined');
      const result = await templateHelper.createTemplate();

      expect(deps.ensureDriveScope).toHaveBeenCalledTimes(1);
      expect(deps.createQuizTemplate).toHaveBeenCalledTimes(1);
      expect(deps.createQuizTemplate).toHaveBeenCalledWith(FRESH_DRIVE_TOKEN);
      expect(result.url).toBe('https://docs.google.com/spreadsheets/d/new');
    });

    it('degrades to the error path WITHOUT calling the Sheets API when no token is available', async () => {
      const deps = makeDeps({
        ensureDriveScope: vi.fn().mockResolvedValue(null),
      });
      const adapter = createQuizImportAdapter(deps);

      const { templateHelper } = adapter;
      if (!templateHelper) throw new Error('templateHelper should be defined');
      await expect(templateHelper.createTemplate()).rejects.toThrow(
        /Google Drive access is required/i
      );

      expect(deps.ensureDriveScope).toHaveBeenCalledTimes(1);
      expect(deps.createQuizTemplate).not.toHaveBeenCalled();
    });
  });

  describe('validate — questions imported without an answer key', () => {
    const quizWith = (
      question: Partial<QuizData['questions'][number]>
    ): QuizData => ({
      ...SAMPLE_QUIZ,
      questions: [{ ...SAMPLE_QUIZ.questions[0], ...question }],
    });

    it('accepts a keyless question nothing flagged', () => {
      const adapter = createQuizImportAdapter(makeDeps());
      const result = adapter.validate(quizWith({ correctAnswer: '' }));
      expect(result).toEqual({ ok: true, errors: [] });
    });

    it('saves a keyless question flagged, so Assign stays shut', async () => {
      const deps = makeDeps();
      const adapter = createQuizImportAdapter(deps);
      await adapter.save(quizWith({ correctAnswer: '' }), 'Bio Test');
      const saved = vi.mocked(deps.saveQuiz).mock.calls[0][0];
      expect(saved.questions[0].needsKey).toBe(true);
    });

    it('flags keyless CSV rows and lists them as a warning', async () => {
      const deps = makeDeps({
        importFromCSV: vi.fn().mockResolvedValue({
          ...SAMPLE_QUIZ,
          questions: [
            SAMPLE_QUIZ.questions[0],
            { ...SAMPLE_QUIZ.questions[0], id: 'k2', correctAnswer: '' },
            { ...SAMPLE_QUIZ.questions[0], id: 'k3', correctAnswer: '' },
          ],
        }),
      });
      const adapter = createQuizImportAdapter(deps);
      const result = await adapter.parse({ kind: 'csv', text: 'x' });
      expect(result.data.questions.map((q) => q.needsKey)).toEqual([
        undefined,
        true,
        true,
      ]);
      expect(result.warnings).toContain(
        'Questions 2, 3 have no correct answer.'
      );
    });

    it('accepts a keyless question the reader flagged as needing one', () => {
      const adapter = createQuizImportAdapter(makeDeps());
      const result = adapter.validate(
        quizWith({ correctAnswer: '', needsKey: true })
      );
      expect(result).toEqual({ ok: true, errors: [] });
    });

    it('still rejects a flagged question with no text', () => {
      const adapter = createQuizImportAdapter(makeDeps());
      const result = adapter.validate(
        quizWith({ text: '', correctAnswer: '', needsKey: true })
      );
      expect(result.ok).toBe(false);
      expect(result.errors).toContain('Question 1 is missing text.');
    });
  });
});

describe('createQuizImportAdapter — test document source', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    browserPdfDeps.mockResolvedValue({ pdf: 'deps' });
    readQuizDocument.mockResolvedValue({
      title: 'Unit 3 Test',
      questions: [],
      images: EXTRACTED_IMAGES,
      warnings: ['Pictures in a PDF aren’t brought in'],
    });
  });

  it('hands the document pictures to the consumer to hold until save', async () => {
    const onDocumentImages = vi.fn();
    const adapter = createQuizImportAdapter(
      makeDeps({ canImportDocuments: true, onDocumentImages })
    );
    await adapter.parse({
      kind: 'document',
      file: new Blob([new Uint8Array([1])]),
      fileName: 'Unit 3 Test.docx',
    });
    expect(onDocumentImages).toHaveBeenCalledWith(EXTRACTED_IMAGES);
  });

  it('attaches the pictures before saving, not at read time', async () => {
    const withStimuli = { ...SAMPLE_QUIZ, stimuli: [] };
    const attachDocumentImages = vi.fn().mockResolvedValue(withStimuli);
    const deps = makeDeps({ canImportDocuments: true, attachDocumentImages });
    const adapter = createQuizImportAdapter(deps);

    await adapter.parse({
      kind: 'document',
      file: new Blob([new Uint8Array([1])]),
      fileName: 'Unit 3 Test.docx',
    });
    expect(attachDocumentImages).not.toHaveBeenCalled();

    await adapter.save(SAMPLE_QUIZ, 'Unit 3 Test');
    expect(attachDocumentImages).toHaveBeenCalledWith(SAMPLE_QUIZ);
    expect(deps.saveQuiz).toHaveBeenCalledWith(
      expect.objectContaining({ stimuli: [], title: 'Unit 3 Test' })
    );
  });

  it('saves without pictures when the consumer cannot attach them', async () => {
    const deps = makeDeps({ canImportDocuments: true });
    const adapter = createQuizImportAdapter(deps);
    await adapter.save(SAMPLE_QUIZ, 'Unit 3 Test');
    expect(deps.saveQuiz).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Unit 3 Test' })
    );
  });

  it('offers no document source while the feature is off', () => {
    const adapter = createQuizImportAdapter(
      makeDeps({ pickDocument: vi.fn(), canImportDocuments: false })
    );
    expect(adapter.supportedSources).not.toContain('document');
    expect(adapter.pickDocument).toBeUndefined();
    expect(adapter.renderReview).toBeUndefined();
  });

  it('offers the document source and the review pane when the feature is on', () => {
    const pickDocument = vi.fn();
    const adapter = createQuizImportAdapter(
      makeDeps({ pickDocument, canImportDocuments: true })
    );
    expect(adapter.supportedSources).toContain('document');
    expect(adapter.pickDocument).toBe(pickDocument);
    expect(adapter.renderReview).toBeTypeOf('function');
  });

  it('reads a Word file without loading the PDF machinery', async () => {
    const adapter = createQuizImportAdapter(
      makeDeps({ canImportDocuments: true })
    );
    const file = new Blob([new Uint8Array([1])]);
    await adapter.parse({
      kind: 'document',
      file,
      fileName: 'Unit 3 Test.docx',
    });
    expect(browserPdfDeps).not.toHaveBeenCalled();
    expect(readQuizDocument).toHaveBeenCalledWith(file, {
      fileName: 'Unit 3 Test.docx',
      multiAnswer: true,
      passages: true,
      pdfMarks: true,
      answerPictures: true,
    });
  });

  it('loads the PDF machinery for a PDF', async () => {
    const adapter = createQuizImportAdapter(
      makeDeps({ canImportDocuments: true })
    );
    const file = new Blob([new Uint8Array([1])], { type: 'application/pdf' });
    await adapter.parse({ kind: 'document', file, fileName: 'Unit 3 Test' });
    expect(browserPdfDeps).toHaveBeenCalledWith(file);
    expect(readQuizDocument).toHaveBeenCalledWith(
      file,
      expect.objectContaining({
        fileName: 'Unit 3 Test',
        pdf: { pdf: 'deps' },
        pdfCropper: expect.any(Function) as unknown,
      })
    );
  });

  it('shows the document-wide notes and the per-row ones together', async () => {
    const adapter = createQuizImportAdapter(
      makeDeps({ canImportDocuments: true })
    );
    const result = await adapter.parse({
      kind: 'document',
      file: new Blob([new Uint8Array([1])]),
      fileName: 'Unit 3 Test.docx',
    });
    expect(result.warnings).toEqual(['Pictures in a PDF aren’t brought in']);
  });

  it('names the quiz after the document but leaves a sheet import untitled', async () => {
    const adapter = createQuizImportAdapter(
      makeDeps({ canImportDocuments: true })
    );
    const { data } = await adapter.parse({
      kind: 'document',
      file: new Blob([new Uint8Array([1])]),
      fileName: 'Unit 3 Test.docx',
    });
    expect(adapter.suggestTitle?.(data)).toBe('Unit 3 Test');
    expect(adapter.suggestTitle?.(SAMPLE_QUIZ)).toBeUndefined();
  });
});

describe('createQuizImportAdapter — LMS export (.zip)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('takes no .zip export while test document import is off', () => {
    const adapter = createQuizImportAdapter(makeDeps());
    expect(adapter.extraUpload).toBeUndefined();
  });

  it.each([{ canImportDocuments: true }, { canImportLmsExport: true }])(
    'takes a .zip export with %j',
    (gate) => {
      const adapter = createQuizImportAdapter(makeDeps(gate));
      expect(adapter.extraUpload?.accept).toBe('.zip');
    }
  );

  it('reads the export with the cartridge reader and keeps its pictures', async () => {
    readQuizDocument.mockResolvedValue({
      title: 'Cells Check',
      questions: [],
      images: EXTRACTED_IMAGES,
      warnings: ['A picture could not be taken out of the export.'],
    });
    const onDocumentImages = vi.fn();
    const adapter = createQuizImportAdapter(
      makeDeps({ canImportDocuments: true, onDocumentImages })
    );
    const file = new File(['PK'], 'cells-export.zip');
    const result = await adapter.parse({ kind: 'file', file });
    expect(readQuizDocument).toHaveBeenCalledWith(
      file,
      expect.objectContaining({
        fileName: 'cells-export.zip',
        multiAnswer: true,
      })
    );
    expect(onDocumentImages).toHaveBeenLastCalledWith(EXTRACTED_IMAGES);
    expect(result.data.title).toBe('Cells Check');
    expect(result.warnings).toEqual([
      'A picture could not be taken out of the export.',
    ]);
  });

  it.each([
    [
      'file',
      { kind: 'file' as const, file: new File(['PK'], 'quiz-export.zip') },
    ],
    [
      'document',
      {
        kind: 'document' as const,
        file: new File(['PK'], 'quiz-export.zip'),
        fileName: 'quiz-export.zip',
      },
    ],
  ])('reports a failed read on the %s route', async (_route, source) => {
    const failure = new Error('No questions were found in that export.');
    readQuizDocument.mockRejectedValueOnce(failure);
    const adapter = createQuizImportAdapter(
      makeDeps({ canImportDocuments: true })
    );
    await expect(adapter.parse(source)).rejects.toThrow(failure.message);
    expect(logged).toHaveBeenCalledExactlyOnceWith(failure);
  });

  it('still refuses any other uploaded file', async () => {
    const adapter = createQuizImportAdapter(makeDeps());
    await expect(
      adapter.parse({ kind: 'file', file: new File(['x'], 'notes.txt') })
    ).rejects.toThrow(/Unsupported source kind/);
  });
});

describe('coerceGeneratedQuestion', () => {
  const drafted = { text: 'Q', type: 'MC', correctAnswer: 'A', timeLimit: 40 };

  it('gives a Quiz draft no time limit', () => {
    expect(coerceGeneratedQuestion(drafted).timeLimit).toBe(0);
  });

  it("keeps the AI's time limit for a Review game", () => {
    expect(coerceGeneratedQuestion(drafted, true).timeLimit).toBe(40);
  });
});
