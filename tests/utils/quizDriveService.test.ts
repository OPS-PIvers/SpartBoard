import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  QuizDriveService,
  PlcSheetMissingError,
  PlcSheetSchemaMismatchError,
} from '@/utils/quizDriveService';
import type { QuizQuestion, QuizResponse, QuizResponseAnswer } from '@/types';

type FetchSpy = ReturnType<typeof vi.spyOn>;

function queueFetchResponses(
  responses: Array<{
    ok?: boolean;
    status?: number;
    json?: () => Promise<unknown>;
    text?: () => Promise<string>;
  }>
): FetchSpy {
  const spy = vi.spyOn(global, 'fetch');
  for (const r of responses) {
    spy.mockResolvedValueOnce({
      ok: r.ok ?? true,
      status: r.status ?? 200,
      statusText: '',
      json: r.json ?? (() => Promise.resolve({})),
      text: r.text ?? (() => Promise.resolve('')),
      headers: new Headers(),
    } as Response);
  }
  return spy;
}

function parseBody(init: RequestInit | undefined): Record<string, unknown> {
  if (!init || typeof init.body !== 'string') return {};
  return JSON.parse(init.body) as Record<string, unknown>;
}

describe('QuizDriveService.createPlcSheetAndShare', () => {
  const token = 'test-token';
  let service: QuizDriveService;

  beforeEach(() => {
    service = new QuizDriveService(token);
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('creates a new sheet and grants writer permission to every teammate email', async () => {
    const fetchSpy = queueFetchResponses([
      {
        json: () =>
          Promise.resolve({
            spreadsheetId: 'sheet-abc',
            spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/sheet-abc',
          }),
      },
      { json: () => Promise.resolve({ id: 'perm-1' }) },
      { json: () => Promise.resolve({ id: 'perm-2' }) },
    ]);

    const result = await service.createPlcSheetAndShare({
      plcName: '6th Grade Math',
      quizTitle: 'Unit 3 Check',
      memberEmailsToShareWith: [
        'teacher.b@example.org',
        'TEACHER.C@example.org',
      ],
    });

    expect(result).toEqual({
      url: 'https://docs.google.com/spreadsheets/d/sheet-abc',
      spreadsheetId: 'sheet-abc',
    });

    const calls = (fetchSpy as unknown as { mock: { calls: unknown[][] } }).mock
      .calls as Array<[string, RequestInit]>;
    const [createUrl, createInit] = calls[0];
    expect(createUrl).toBe('https://sheets.googleapis.com/v4/spreadsheets');
    const createBody = parseBody(createInit);
    const properties = createBody.properties as { title?: unknown };
    expect(properties.title).toBe('6th Grade Math – Unit 3 Check – Results');
    const sheetsArr = createBody.sheets as Array<{
      properties?: { title?: unknown };
    }>;
    expect(sheetsArr[0].properties?.title).toBe('Results');

    const permCalls = calls.slice(1);
    expect(permCalls).toHaveLength(2);
    for (const [url, init] of permCalls) {
      expect(url).toContain('/files/sheet-abc/permissions');
      expect(url).toContain('sendNotificationEmail=false');
      const body = parseBody(init);
      expect(body.role).toBe('writer');
      expect(body.type).toBe('user');
      expect(body.emailAddress as string).toMatch(
        /^teacher\.(b|c)@example\.org$/
      );
    }
  });

  it('continues and returns the URL even when a single grant fails', async () => {
    queueFetchResponses([
      {
        json: () =>
          Promise.resolve({
            spreadsheetId: 'sheet-xyz',
            spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/sheet-xyz',
          }),
      },
      {
        ok: false,
        status: 400,
        text: () => Promise.resolve('invalid email'),
      },
      { json: () => Promise.resolve({ id: 'perm-2' }) },
    ]);

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {
      /* suppress */
    });
    const result = await service.createPlcSheetAndShare({
      plcName: 'My PLC',
      quizTitle: 'Quiz 1',
      memberEmailsToShareWith: ['bogus@nope', 'ok@example.org'],
    });
    errSpy.mockRestore();

    expect(result.spreadsheetId).toBe('sheet-xyz');
  });

  it('throws a friendly error when Sheets scope is missing (401/403 on create)', async () => {
    queueFetchResponses([
      {
        ok: false,
        status: 403,
        text: () => Promise.resolve('insufficient scope'),
      },
    ]);
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {
      /* suppress */
    });
    await expect(
      service.createPlcSheetAndShare({
        plcName: 'X',
        quizTitle: 'Y',
        memberEmailsToShareWith: [],
      })
    ).rejects.toThrow(/Google Sheets access is not granted/);
    errSpy.mockRestore();
  });

  it('dedupes member emails and skips empty / invalid entries', async () => {
    const fetchSpy = queueFetchResponses([
      {
        json: () =>
          Promise.resolve({
            spreadsheetId: 'sheet-dedupe',
            spreadsheetUrl:
              'https://docs.google.com/spreadsheets/d/sheet-dedupe',
          }),
      },
      { json: () => Promise.resolve({ id: 'perm-1' }) },
    ]);

    await service.createPlcSheetAndShare({
      plcName: 'D',
      quizTitle: 'Q',
      memberEmailsToShareWith: [
        'dupe@example.org',
        'DUPE@example.org',
        '',
        '   ',
        'no-at-sign',
      ],
    });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});

describe('QuizDriveService appendToExistingSheet error surfacing', () => {
  const token = 'test-token';
  let service: QuizDriveService;

  beforeEach(() => {
    service = new QuizDriveService(token);
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('throws PlcSheetMissingError when the sheet is gone (404)', async () => {
    queueFetchResponses([
      {
        json: () =>
          Promise.resolve({
            sheets: [{ properties: { title: 'Results' } }],
          }),
      },
      { ok: false, status: 404, text: () => Promise.resolve('gone') },
    ]);
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {
      /* suppress */
    });
    await expect(
      service.exportResultsToSheet('Q', [], [], {
        plcMode: true,
        plcSheetUrl: 'https://docs.google.com/spreadsheets/d/gone/edit',
      })
    ).rejects.toBeInstanceOf(PlcSheetMissingError);
    errSpy.mockRestore();
  });

  it('throws PlcSheetMissingError when the caller lost access (403)', async () => {
    queueFetchResponses([
      {
        json: () =>
          Promise.resolve({
            sheets: [{ properties: { title: 'Results' } }],
          }),
      },
      {
        ok: false,
        status: 403,
        text: () => Promise.resolve('forbidden'),
      },
    ]);
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {
      /* suppress */
    });
    await expect(
      service.exportResultsToSheet('Q', [], [], {
        plcMode: true,
        plcSheetUrl: 'https://docs.google.com/spreadsheets/d/locked/edit',
      })
    ).rejects.toBeInstanceOf(PlcSheetMissingError);
    errSpy.mockRestore();
  });
});

function makeQuestion(id: string, points = 1): QuizQuestion {
  return {
    id,
    text: `Question ${id}`,
    type: 'MC',
    correctAnswer: 'A',
    incorrectAnswers: ['B', 'C'],
    timeLimit: 0,
    points,
  };
}

function makeResponse(overrides: Partial<QuizResponse>): QuizResponse {
  return {
    studentUid: overrides.pin ?? overrides.studentUid ?? 'uid',
    pin: overrides.pin,
    classPeriod: overrides.classPeriod,
    joinedAt: 0,
    status: overrides.status ?? 'completed',
    answers: overrides.answers ?? [
      { questionId: 'q1', answer: 'A', answeredAt: 0 },
    ],
    submittedAt: overrides.submittedAt ?? 0,
    tabSwitchWarnings: overrides.tabSwitchWarnings ?? 0,
    score: overrides.score ?? null,
    ...overrides,
  };
}

function extractAllRows(fetchSpy: FetchSpy): string[][] {
  const calls = (fetchSpy as unknown as { mock: { calls: unknown[][] } }).mock
    .calls as Array<[string, RequestInit]>;
  const body = parseBody(calls[0][1]);
  const sheets = body.sheets as Array<{
    data: Array<{
      rowData: Array<{
        values: Array<{ userEnteredValue: { stringValue: string } }>;
      }>;
    }>;
  }>;
  return sheets[0].data[0].rowData.map((row) =>
    row.values.map((v) => v.userEnteredValue.stringValue)
  );
}

function findAnalysisRow(rows: string[][], questionId: string): string[] {
  const row = rows.find(
    (r) => r.length >= 7 && r[0].startsWith(`Question ${questionId}`)
  );
  if (!row) throw new Error(`Analysis row for ${questionId} not found`);
  return row;
}

describe('QuizDriveService.exportResultsToSheet — column shape', () => {
  let service: QuizDriveService;
  beforeEach(() => {
    service = new QuizDriveService('test-token');
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('writes the post-PR header schema with no "Period" column', async () => {
    const fetchSpy = queueFetchResponses([
      {
        json: () =>
          Promise.resolve({
            spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/abc',
          }),
      },
    ]);

    await service.exportResultsToSheet(
      'Title',
      [
        makeResponse({ pin: '01', classPeriod: 'P1' }),
        makeResponse({ pin: '02', classPeriod: 'P2' }),
      ],
      [makeQuestion('q1')]
    );

    const calls = (fetchSpy as unknown as { mock: { calls: unknown[][] } }).mock
      .calls as Array<[string, RequestInit]>;
    const body = parseBody(calls[0][1]);
    const sheets = body.sheets as Array<{
      data: Array<{
        rowData: Array<{
          values: Array<{ userEnteredValue: { stringValue: string } }>;
        }>;
      }>;
    }>;
    const header = sheets[0].data[0].rowData[0].values.map(
      (v) => v.userEnteredValue.stringValue
    );

    expect(header.slice(0, 11)).toEqual([
      'Timestamp',
      'Teacher',
      'Class Period',
      'Student',
      'PIN',
      'Status',
      'Score (%)',
      'Points Earned',
      'Max Points',
      'Warnings',
      'Submitted At',
    ]);
    expect(header).not.toContain('Period');
  });

  it('sorts data rows by Student column at index 3 (post-Period-removal)', async () => {
    const fetchSpy = queueFetchResponses([
      {
        json: () =>
          Promise.resolve({
            spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/abc',
          }),
      },
    ]);

    await service.exportResultsToSheet(
      'Title',
      [
        makeResponse({ pin: '01', classPeriod: 'P1' }),
        makeResponse({ pin: '02', classPeriod: 'P1' }),
      ],
      [makeQuestion('q1')],
      {
        pinToName: {
          ['P1' + String.fromCharCode(0x01) + '01']: 'Zeta, Alex',
          ['P1' + String.fromCharCode(0x01) + '02']: 'Alpha, Sam',
        },
      }
    );

    const calls = (fetchSpy as unknown as { mock: { calls: unknown[][] } }).mock
      .calls as Array<[string, RequestInit]>;
    const body = parseBody(calls[0][1]);
    const sheets = body.sheets as Array<{
      data: Array<{
        rowData: Array<{
          values: Array<{ userEnteredValue: { stringValue: string } }>;
        }>;
      }>;
    }>;
    const allRows = sheets[0].data[0].rowData.map((row) =>
      row.values.map((v) => v.userEnteredValue.stringValue)
    );
    const dataRows = [allRows[1], allRows[2]];
    expect(dataRows[0][3]).toBe('Alpha, Sam');
    expect(dataRows[1][3]).toBe('Zeta, Alex');
  });

  it('emits exactly one Question Analysis row per unique question id when questions contains duplicates', async () => {
    const fetchSpy = queueFetchResponses([
      {
        json: () =>
          Promise.resolve({
            spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/abc',
          }),
      },
    ]);

    const dup = makeQuestion('q1');
    await service.exportResultsToSheet(
      'Dup Test',
      [
        makeResponse({
          pin: '01',
          answers: [{ questionId: 'q1', answer: 'A', answeredAt: 0 }],
        }),
      ],
      [makeQuestion('q1'), dup]
    );

    const calls = (fetchSpy as unknown as { mock: { calls: unknown[][] } }).mock
      .calls as Array<[string, RequestInit]>;
    const body = parseBody(calls[0][1]);
    const sheets = body.sheets as Array<{
      data: Array<{
        rowData: Array<{
          values: Array<{ userEnteredValue: { stringValue: string } }>;
        }>;
      }>;
    }>;
    const allRows = sheets[0].data[0].rowData.map((row) =>
      row.values.map((v) => v.userEnteredValue.stringValue)
    );

    const analysisHeaderIdx = allRows.findIndex(
      (r) => r[0] === 'Question Analysis'
    );
    expect(analysisHeaderIdx).toBeGreaterThan(-1);
    const analysisDataRows = allRows.slice(analysisHeaderIdx + 2);
    expect(analysisDataRows).toHaveLength(1);
    expect(analysisDataRows[0][0]).toBe('Question q1');
  });

  it('REGRESSION: duplicate answer, first=wrong, dup=correct — correctSet not inflated', async () => {
    const fetchSpy = queueFetchResponses([
      {
        json: () =>
          Promise.resolve({
            spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/abc',
          }),
      },
    ]);

    await service.exportResultsToSheet(
      'Dedup Test',
      [
        makeResponse({
          pin: '01',
          answers: [
            { questionId: 'q1', answer: 'B', answeredAt: 0 }, // first — wrong
            { questionId: 'q1', answer: 'A', answeredAt: 1 }, // dup — ignored
          ],
        }),
      ],
      [makeQuestion('q1')]
    );

    const analysisRow = findAnalysisRow(extractAllRows(fetchSpy), 'q1');
    expect(analysisRow[4]).toBe('0');
    expect(analysisRow[5]).toBe('1');
    expect(analysisRow[6]).toBe('0%');
  });

  it('duplicate answer, first=correct — question stays in correctSet', async () => {
    const fetchSpy = queueFetchResponses([
      {
        json: () =>
          Promise.resolve({
            spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/abc',
          }),
      },
    ]);

    await service.exportResultsToSheet(
      'Dedup Test',
      [
        makeResponse({
          pin: '01',
          answers: [
            { questionId: 'q1', answer: 'A', answeredAt: 0 }, // first — correct
            { questionId: 'q1', answer: 'B', answeredAt: 1 }, // dup — ignored
          ],
        }),
      ],
      [makeQuestion('q1')]
    );

    const analysisRow = findAnalysisRow(extractAllRows(fetchSpy), 'q1');
    expect(analysisRow[4]).toBe('1');
    expect(analysisRow[5]).toBe('1');
    expect(analysisRow[6]).toBe('100%');
  });

  it('single non-duplicate correct answer counts normally', async () => {
    const fetchSpy = queueFetchResponses([
      {
        json: () =>
          Promise.resolve({
            spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/abc',
          }),
      },
    ]);

    await service.exportResultsToSheet(
      'Dedup Test',
      [
        makeResponse({
          pin: '01',
          answers: [{ questionId: 'q1', answer: 'A', answeredAt: 0 }],
        }),
      ],
      [makeQuestion('q1')]
    );

    const analysisRow = findAnalysisRow(extractAllRows(fetchSpy), 'q1');
    expect(analysisRow[4]).toBe('1');
    expect(analysisRow[5]).toBe('1');
    expect(analysisRow[6]).toBe('100%');
  });

  it('single non-duplicate wrong answer counts as 0 correct', async () => {
    const fetchSpy = queueFetchResponses([
      {
        json: () =>
          Promise.resolve({
            spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/abc',
          }),
      },
    ]);

    await service.exportResultsToSheet(
      'Dedup Test',
      [
        makeResponse({
          pin: '01',
          answers: [{ questionId: 'q1', answer: 'B', answeredAt: 0 }],
        }),
      ],
      [makeQuestion('q1')]
    );

    const analysisRow = findAnalysisRow(extractAllRows(fetchSpy), 'q1');
    expect(analysisRow[4]).toBe('0');
    expect(analysisRow[5]).toBe('1');
    expect(analysisRow[6]).toBe('0%');
  });

  it('multiple students: each deduplicated independently — 1/2 correct = 50%', async () => {
    const fetchSpy = queueFetchResponses([
      {
        json: () =>
          Promise.resolve({
            spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/abc',
          }),
      },
    ]);

    await service.exportResultsToSheet(
      'Dedup Test',
      [
        makeResponse({
          pin: 'A01',
          answers: [
            { questionId: 'q1', answer: 'B', answeredAt: 0 },
            { questionId: 'q1', answer: 'A', answeredAt: 1 }, // dup — ignored
          ],
        }),
        makeResponse({
          pin: 'B01',
          answers: [{ questionId: 'q1', answer: 'A', answeredAt: 0 }],
        }),
      ],
      [makeQuestion('q1')]
    );

    const analysisRow = findAnalysisRow(extractAllRows(fetchSpy), 'q1');
    expect(analysisRow[4]).toBe('1');
    expect(analysisRow[5]).toBe('2');
    expect(analysisRow[6]).toBe('50%');
  });

  it('excludes an unresponded entry from "# Answered"', async () => {
    const fetchSpy = queueFetchResponses([
      {
        json: () =>
          Promise.resolve({
            spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/abc',
          }),
      },
    ]);

    await service.exportResultsToSheet(
      'Unresponded Test',
      [
        makeResponse({
          pin: '01',
          answers: [
            {
              questionId: 'q1',
              answer: '',
              answeredAt: 0,
              unresponded: 'passed',
            },
          ],
        }),
      ],
      [makeQuestion('q1')]
    );

    const analysisRow = findAnalysisRow(extractAllRows(fetchSpy), 'q1');
    expect(analysisRow[4]).toBe('0');
    expect(analysisRow[5]).toBe('0');
  });

  it('counts a submitted blank as wrong in the quiz export', async () => {
    const fetchSpy = queueFetchResponses([
      {
        json: () =>
          Promise.resolve({
            spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/abc',
          }),
      },
    ]);

    await service.exportResultsToSheet(
      'Blank Test',
      [
        makeResponse({
          pin: '01',
          answers: [{ questionId: 'q1', answer: 'A', answeredAt: 0 }],
        }),
        makeResponse({
          pin: '02',
          answers: [
            {
              questionId: 'q1',
              answer: '',
              answeredAt: 0,
              unresponded: 'passed',
            },
          ],
        }),
      ],
      [makeQuestion('q1')],
      { countBlanks: true }
    );

    const rows = extractAllRows(fetchSpy);
    const header =
      rows[rows.findIndex((r) => r[0] === 'Question Analysis') + 1];
    expect(header.slice(4)).toEqual([
      '# Correct',
      '# Answered',
      '# No answer',
      '% Correct',
      'Avg %',
    ]);
    expect(findAnalysisRow(rows, 'q1').slice(4)).toEqual([
      '1',
      '1',
      '1',
      '50%',
      '50%',
    ]);
  });

  it('leaves blanks out when the export does not ask to count them', async () => {
    const fetchSpy = queueFetchResponses([
      {
        json: () =>
          Promise.resolve({
            spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/abc',
          }),
      },
    ]);

    await service.exportResultsToSheet(
      'Other Kind',
      [
        makeResponse({
          pin: '01',
          answers: [{ questionId: 'q1', answer: 'A', answeredAt: 0 }],
        }),
        makeResponse({
          pin: '02',
          answers: [
            {
              questionId: 'q1',
              answer: '',
              answeredAt: 0,
              unresponded: 'passed',
            },
          ],
        }),
      ],
      [makeQuestion('q1')]
    );

    const rows = extractAllRows(fetchSpy);
    const header =
      rows[rows.findIndex((r) => r[0] === 'Question Analysis') + 1];
    expect(header).not.toContain('# No answer');
    expect(findAnalysisRow(rows, 'q1').slice(4)).toEqual([
      '1',
      '1',
      '100%',
      '100%',
    ]);
  });

  it('keeps the highest-takeIndex entry when duplicates share a questionId (owner note, paired with brief 1.2)', async () => {
    const fetchSpy = queueFetchResponses([
      {
        json: () =>
          Promise.resolve({
            spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/abc',
          }),
      },
    ]);

    await service.exportResultsToSheet(
      'TakeIndex Test',
      [
        makeResponse({
          pin: '01',
          answers: [
            {
              questionId: 'q1',
              answer: 'B',
              answeredAt: 0,
              takeIndex: 0,
            }, // wrong, earlier take
            {
              questionId: 'q1',
              answer: 'A',
              answeredAt: 1,
              takeIndex: 1,
            }, // correct, later take — wins
          ],
        }),
      ],
      [makeQuestion('q1')]
    );

    const analysisRow = findAnalysisRow(extractAllRows(fetchSpy), 'q1');
    expect(analysisRow[4]).toBe('1');
    expect(analysisRow[5]).toBe('1');
  });

  it('breaks a takeIndex tie on earliest answeredAt, even when the winner is stored last', async () => {
    const fetchSpy = queueFetchResponses([
      {
        json: () =>
          Promise.resolve({
            spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/abc',
          }),
      },
    ]);

    await service.exportResultsToSheet(
      'TakeIndex Tie Test',
      [
        makeResponse({
          pin: '01',
          answers: [
            { questionId: 'q1', answer: 'B', answeredAt: 200 }, // wrong, later — stored first
            { questionId: 'q1', answer: 'A', answeredAt: 100 }, // correct, EARLIEST — stored last, still wins
          ],
        }),
      ],
      [makeQuestion('q1')]
    );

    const analysisRow = findAnalysisRow(extractAllRows(fetchSpy), 'q1');
    expect(analysisRow[4]).toBe('1');
    expect(analysisRow[5]).toBe('1');
  });

  it('treats a duplicate missing answeredAt as earliest (sorts as 0)', async () => {
    const fetchSpy = queueFetchResponses([
      {
        json: () =>
          Promise.resolve({
            spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/abc',
          }),
      },
    ]);

    await service.exportResultsToSheet(
      'Missing AnsweredAt Test',
      [
        makeResponse({
          pin: '01',
          answers: [
            { questionId: 'q1', answer: 'B', answeredAt: 100 }, // wrong, timestamped
            { questionId: 'q1', answer: 'A' } as QuizResponseAnswer, // correct, no answeredAt — sorts as 0, wins
          ],
        }),
      ],
      [makeQuestion('q1')]
    );

    const analysisRow = findAnalysisRow(extractAllRows(fetchSpy), 'q1');
    expect(analysisRow[4]).toBe('1');
    expect(analysisRow[5]).toBe('1');
  });

  it('throws PlcSheetSchemaMismatchError when appending to an old-schema PLC sheet', async () => {
    queueFetchResponses([
      {
        json: () =>
          Promise.resolve({
            sheets: [{ properties: { title: 'Results' } }],
          }),
      },
      {
        json: () =>
          Promise.resolve({
            values: [
              [
                'Timestamp',
                'Teacher',
                'Period',
                'Class Period',
                'Student',
                'PIN',
                'Status',
                'Score (%)',
                'Points Earned',
                'Max Points',
                'Warnings',
                'Submitted At',
                'Q1 (1pt): Question q1',
              ],
            ],
          }),
      },
    ]);

    await expect(
      service.exportResultsToSheet(
        'Q',
        [makeResponse({ pin: '01' })],
        [makeQuestion('q1')],
        {
          plcMode: true,
          plcSheetUrl: 'https://docs.google.com/spreadsheets/d/old-schema/edit',
        }
      )
    ).rejects.toBeInstanceOf(PlcSheetSchemaMismatchError);
  });

  it('appends cleanly when the existing PLC sheet header matches the current schema', async () => {
    const fetchSpy = queueFetchResponses([
      {
        json: () =>
          Promise.resolve({
            sheets: [{ properties: { title: 'Results' } }],
          }),
      },
      {
        json: () =>
          Promise.resolve({
            values: [
              [
                'Timestamp',
                'Teacher',
                'Class Period',
                'Student',
                'PIN',
                'Status',
                'Score (%)',
                'Points Earned',
                'Max Points',
                'Warnings',
                'Submitted At',
                'Q1 (1pt): Question q1',
              ],
            ],
          }),
      },
      { json: () => Promise.resolve({}) },
    ]);

    await expect(
      service.exportResultsToSheet(
        'Q',
        [makeResponse({ pin: '01', classPeriod: 'P1' })],
        [makeQuestion('q1')],
        {
          plcMode: true,
          plcSheetUrl: 'https://docs.google.com/spreadsheets/d/ok/edit',
        }
      )
    ).resolves.toBe('https://docs.google.com/spreadsheets/d/ok');

    const calls = (fetchSpy as unknown as { mock: { calls: unknown[][] } }).mock
      .calls;
    expect(calls.length).toBe(3);
  });
});

const PLC_SHEET_HEADERS = [
  'Timestamp',
  'Teacher',
  'Class Period',
  'Student',
  'PIN',
  'Status',
  'Score (%)',
  'Points Earned',
  'Max Points',
  'Warnings',
  'Submitted At',
  'Q1 (1pt): Question q1',
];

describe('QuizDriveService.regeneratePlcSheet — peer-row preservation', () => {
  let service: QuizDriveService;
  beforeEach(() => {
    service = new QuizDriveService('test-token');
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('preserves rows from peer teachers and replaces only the owner teacher rows', async () => {
    const sheetUrl = 'https://docs.google.com/spreadsheets/d/plc-sheet-1/edit';

    const existingValues = [
      PLC_SHEET_HEADERS,
      [
        '2026-04-29T10:00:00Z',
        'Teacher A',
        'Period 1',
        'Alice',
        '01',
        'completed',
        '50%',
        '0',
        '1',
        '0',
        '2026-04-29T09:55',
        '0',
      ],
      [
        '2026-04-29T11:00:00Z',
        'Teacher B',
        'Period 3',
        'Bob',
        '01',
        'completed',
        '100%',
        '1',
        '1',
        '0',
        '2026-04-29T10:55',
        '1',
      ],
      [
        '2026-04-29T12:00:00Z',
        'Teacher C',
        'Period 2',
        'Carol',
        '02',
        'completed',
        '0%',
        '0',
        '1',
        '1',
        '2026-04-29T11:55',
        '0',
      ],
    ];

    const fetchSpy = queueFetchResponses([
      {
        json: () =>
          Promise.resolve({
            sheets: [{ properties: { title: 'Sheet1' } }],
          }),
      },
      { json: () => Promise.resolve({ values: existingValues }) },
      {
        json: () =>
          Promise.resolve({
            sheets: [{ properties: { title: 'Sheet1' } }],
          }),
      },
      { json: () => Promise.resolve({}) },
    ]);

    await service.regeneratePlcSheet(
      sheetUrl,
      [
        makeResponse({
          pin: '01',
          classPeriod: 'Period 1',
          submittedAt: 1735000000000,
          answers: [{ questionId: 'q1', answer: 'A', answeredAt: 0 }],
        }),
      ],
      [makeQuestion('q1')],
      { teacherName: 'Teacher A' }
    );

    const calls = (fetchSpy as unknown as { mock: { calls: unknown[][] } }).mock
      .calls as Array<[string, RequestInit]>;
    const writeBody = parseBody(calls[3][1]);
    const writtenRows = writeBody.values as string[][];

    expect(writtenRows).toHaveLength(4);
    expect(writtenRows[0]).toEqual(PLC_SHEET_HEADERS);

    const ownerRows = writtenRows.slice(1).filter((r) => r[1] === 'Teacher A');
    const teacherBRows = writtenRows
      .slice(1)
      .filter((r) => r[1] === 'Teacher B');
    const teacherCRows = writtenRows
      .slice(1)
      .filter((r) => r[1] === 'Teacher C');

    expect(ownerRows).toHaveLength(1);
    expect(ownerRows[0][6]).toBe('100%');

    expect(teacherBRows).toHaveLength(1);
    expect(teacherBRows[0][3]).toBe('Bob');
    expect(teacherBRows[0][2]).toBe('Period 3');
    expect(teacherBRows[0][6]).toBe('100%');

    expect(teacherCRows).toHaveLength(1);
    expect(teacherCRows[0][3]).toBe('Carol');
    expect(teacherCRows[0][6]).toBe('0%');
  });

  it('falls back to "Unknown Teacher" matching when no teacherName is provided', async () => {
    const sheetUrl = 'https://docs.google.com/spreadsheets/d/plc-sheet-2/edit';

    const existingValues = [
      PLC_SHEET_HEADERS,
      [
        '2026-04-29T10:00:00Z',
        'Unknown Teacher',
        'Period 1',
        'Alice',
        '01',
        'completed',
        '50%',
        '0',
        '1',
        '0',
        '2026-04-29T09:55',
        '0',
      ],
      [
        '2026-04-29T11:00:00Z',
        'Teacher B',
        'Period 3',
        'Bob',
        '01',
        'completed',
        '100%',
        '1',
        '1',
        '0',
        '2026-04-29T10:55',
        '1',
      ],
    ];

    const fetchSpy = queueFetchResponses([
      {
        json: () =>
          Promise.resolve({
            sheets: [{ properties: { title: 'Sheet1' } }],
          }),
      },
      { json: () => Promise.resolve({ values: existingValues }) },
      {
        json: () =>
          Promise.resolve({
            sheets: [{ properties: { title: 'Sheet1' } }],
          }),
      },
      { json: () => Promise.resolve({}) },
    ]);

    await service.regeneratePlcSheet(
      sheetUrl,
      [
        makeResponse({
          pin: '01',
          classPeriod: 'Period 1',
          answers: [{ questionId: 'q1', answer: 'A', answeredAt: 0 }],
        }),
      ],
      [makeQuestion('q1')]
      // No `teacherName` option — same fallback as buildResultsSheetData.
    );

    const calls = (fetchSpy as unknown as { mock: { calls: unknown[][] } }).mock
      .calls as Array<[string, RequestInit]>;
    const writtenRows = parseBody(calls[3][1]).values as string[][];

    expect(writtenRows).toHaveLength(3);
    const ownerRows = writtenRows.filter((r) => r[1] === 'Unknown Teacher');
    expect(ownerRows).toHaveLength(1);
    expect(ownerRows[0][6]).toBe('100%');
    const peerRows = writtenRows.filter((r) => r[1] === 'Teacher B');
    expect(peerRows).toHaveLength(1);
    expect(peerRows[0][3]).toBe('Bob');
  });

  it('propagates PlcSheetMissingError from the read step so callers fall through to recovery', async () => {
    const sheetUrl = 'https://docs.google.com/spreadsheets/d/missing/edit';

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {
      /* suppress */
    });

    queueFetchResponses([
      {
        json: () =>
          Promise.resolve({
            sheets: [{ properties: { title: 'Sheet1' } }],
          }),
      },
      {
        ok: false,
        status: 404,
        text: () => Promise.resolve('Not Found'),
      },
    ]);

    await expect(
      service.regeneratePlcSheet(
        sheetUrl,
        [makeResponse({ pin: '01', classPeriod: 'P1' })],
        [makeQuestion('q1')],
        { teacherName: 'Teacher A' }
      )
    ).rejects.toBeInstanceOf(PlcSheetMissingError);

    errSpy.mockRestore();
  });

  const sheetMeta = {
    json: () =>
      Promise.resolve({ sheets: [{ properties: { title: 'Sheet1' } }] }),
  };
  const sheetRow = (teacher: string, student: string) => [
    '2026-04-29T10:00:00Z',
    teacher,
    'Period 1',
    student,
    '01',
    'completed',
    '100%',
    '1',
    '1',
    '0',
    '2026-04-29T09:55',
    '1',
  ];
  const rebuild = (questionIds: string[]) =>
    service.regeneratePlcSheet(
      'https://docs.google.com/spreadsheets/d/plc-sheet-3/edit',
      [makeResponse({ pin: '01', classPeriod: 'Period 1' })],
      questionIds.map((id) => makeQuestion(id)),
      { teacherName: 'Teacher A' }
    );

  it('refuses to put teammates under a different set of question headings', async () => {
    const fetchSpy = queueFetchResponses([
      sheetMeta,
      {
        json: () =>
          Promise.resolve({
            values: [PLC_SHEET_HEADERS, sheetRow('Teacher B', 'Bob')],
          }),
      },
    ]);
    await expect(rebuild(['q1', 'q2'])).rejects.toBeInstanceOf(
      PlcSheetSchemaMismatchError
    );
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('replaces the sheet in one write that blanks the rows left over', async () => {
    const fetchSpy = queueFetchResponses([
      sheetMeta,
      {
        json: () =>
          Promise.resolve({
            values: [
              PLC_SHEET_HEADERS,
              sheetRow('Teacher A', 'Alice'),
              sheetRow('Teacher A', 'Ann'),
              sheetRow('Teacher B', 'Bob'),
            ],
          }),
      },
      sheetMeta,
      { json: () => Promise.resolve({}) },
    ]);
    await rebuild(['q1']);
    const calls = (fetchSpy as unknown as { mock: { calls: unknown[][] } }).mock
      .calls as Array<[string, RequestInit]>;
    expect(calls).toHaveLength(4);
    expect(calls.some(([url]) => url.includes(':clear'))).toBe(false);
    const written = parseBody(calls[3][1]).values as string[][];
    expect(written).toHaveLength(4);
    expect(written[3]).toEqual(PLC_SHEET_HEADERS.map(() => ''));
    expect(written.slice(1, 3).map((r) => r[1])).toEqual(
      expect.arrayContaining(['Teacher A', 'Teacher B'])
    );
  });
});

describe('QuizDriveService.exportResultsToSheet — Question Analysis Avg %', () => {
  let service: QuizDriveService;
  beforeEach(() => {
    service = new QuizDriveService('test-token');
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const frq: QuizQuestion = {
    id: 'q1',
    text: 'Question q1 essay',
    type: 'free-response',
    correctAnswer: '',
    incorrectAnswers: [],
    timeLimit: 0,
    points: 10,
  };

  const queueCreate = (): FetchSpy =>
    queueFetchResponses([
      {
        json: () =>
          Promise.resolve({
            spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/abc',
          }),
      },
    ]);

  it('adds an Avg % column after % Correct', async () => {
    const fetchSpy = queueCreate();
    await service.exportResultsToSheet(
      'Hdr',
      [makeResponse({ pin: '01' })],
      [makeQuestion('q1')]
    );
    const rows = extractAllRows(fetchSpy);
    const header =
      rows[rows.findIndex((r) => r[0] === 'Question Analysis') + 1];
    expect(header.slice(4)).toEqual([
      '# Correct',
      '# Answered',
      '% Correct',
      'Avg %',
    ]);
    const row = findAnalysisRow(rows, 'q1');
    expect(row.slice(4)).toEqual(['1', '1', '100%', '100%']);
  });

  it('writes the correct answer as words, not stored text', async () => {
    const fetchSpy = queueCreate();
    await service.exportResultsToSheet(
      'Keys',
      [makeResponse({ pin: '01' })],
      [
        {
          ...makeQuestion('q1'),
          type: 'Categorize',
          correctAnswer: 'oak:Plants|dog:Animals',
        },
        { ...makeQuestion('q2'), type: 'MA', correctAnswer: 'smiled|laughed' },
      ]
    );
    const rows = extractAllRows(fetchSpy);
    expect(findAnalysisRow(rows, 'q1')[3]).toBe('Plants: oak; Animals: dog');
    expect(findAnalysisRow(rows, 'q2')[3]).toBe('smiled; laughed');
  });

  it('reports the average earned percent for a free-response question', async () => {
    const fetchSpy = queueCreate();
    await service.exportResultsToSheet(
      'FRQ',
      [
        makeResponse({
          pin: '01',
          answers: [{ questionId: 'q1', answer: 'because', answeredAt: 0 }],
          grading: { q1: { pointsAwarded: 8, gradedBy: 't', gradedAt: 1 } },
        }),
        makeResponse({
          pin: '02',
          answers: [{ questionId: 'q1', answer: 'because', answeredAt: 0 }],
          grading: { q1: { pointsAwarded: 6, gradedBy: 't', gradedAt: 1 } },
        }),
        makeResponse({
          pin: '03',
          answers: [{ questionId: 'q1', answer: 'because', answeredAt: 0 }],
        }),
      ],
      [frq]
    );
    const row = findAnalysisRow(extractAllRows(fetchSpy), 'q1');
    expect(row.slice(4)).toEqual(['', '3', '', '70%']);
  });

  it('leaves Avg % blank when no free-response answer is graded yet', async () => {
    const fetchSpy = queueCreate();
    await service.exportResultsToSheet(
      'FRQ',
      [
        makeResponse({
          pin: '01',
          answers: [{ questionId: 'q1', answer: 'because', answeredAt: 0 }],
        }),
      ],
      [frq]
    );
    const row = findAnalysisRow(extractAllRows(fetchSpy), 'q1');
    expect(row.slice(4)).toEqual(['', '1', '', '']);
  });
});

describe('QuizDriveService — answer-text columns', () => {
  let service: QuizDriveService;
  beforeEach(() => {
    service = new QuizDriveService('test-token');
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const SHEET = 'https://docs.google.com/spreadsheets/d/plc-answers/edit';
  const matching: QuizQuestion = {
    ...makeQuestion('q2'),
    type: 'Matching',
    correctAnswer: 'cat:meow|dog:woof',
    incorrectAnswers: [],
  };
  const NEW_HEADERS = [
    ...PLC_SHEET_HEADERS,
    'Q1 Answer',
    'Q2 (1pt): Question q2',
    'Q2 Answer',
  ];
  const OLD_HEADERS = [...PLC_SHEET_HEADERS, 'Q2 (1pt): Question q2'];
  const answers: QuizResponseAnswer[] = [
    { questionId: 'q1', answer: 'B', answeredAt: 0 },
    { questionId: 'q2', answer: 'cat:meow|dog:woof', answeredAt: 0 },
  ];
  const ANSWERED_CELLS = ['0', 'B', '1', 'cat → meow; dog → woof'];
  const metaTitle = {
    json: () =>
      Promise.resolve({ sheets: [{ properties: { title: 'Results' } }] }),
  };
  const callsOf = (spy: FetchSpy) =>
    (spy as unknown as { mock: { calls: unknown[][] } }).mock.calls as Array<
      [string, RequestInit]
    >;

  it('solo export adds a readable answer column after each points column', async () => {
    const fetchSpy = queueFetchResponses([
      { json: () => Promise.resolve({ spreadsheetUrl: 'u' }) },
    ]);
    await service.exportResultsToSheet(
      'T',
      [
        makeResponse({ pin: '01', answers }),
        makeResponse({
          pin: '02',
          servedQuestionIds: ['q1'],
          answers: [{ questionId: 'q1', answer: 'A', answeredAt: 0 }],
        }),
      ],
      [makeQuestion('q1'), matching]
    );
    const rows = extractAllRows(fetchSpy);
    expect(rows[0]).toEqual(NEW_HEADERS);
    const byPin = (pin: string) => rows.find((r) => r[4] === pin) ?? [];
    expect(byPin('01').slice(11)).toEqual(ANSWERED_CELLS);
    expect(byPin('02').slice(11)).toEqual(['1', 'A', '', '']);
  });

  it('keeps the points-only layout when a caller supplies its own grader', async () => {
    const fetchSpy = queueFetchResponses([
      { json: () => Promise.resolve({ spreadsheetUrl: 'u' }) },
    ]);
    await service.exportResultsToSheet(
      'VA',
      [makeResponse({ pin: '01' })],
      [makeQuestion('q1')],
      {
        gradeFn: () => ({
          isCorrect: true,
          pointsEarned: 1,
          pointsMax: 1,
          state: 'scored',
        }),
      }
    );
    expect(extractAllRows(fetchSpy)[0]).toEqual(PLC_SHEET_HEADERS);
  });

  async function appendTo(existingHeader: string[][]): Promise<string[][]> {
    const fetchSpy = queueFetchResponses([
      metaTitle,
      { json: () => Promise.resolve({ values: existingHeader }) },
      { json: () => Promise.resolve({}) },
    ]);
    await service.exportResultsToSheet(
      'T',
      [makeResponse({ pin: '01', answers })],
      [makeQuestion('q1'), matching],
      { plcMode: true, plcSheetUrl: SHEET }
    );
    return parseBody(callsOf(fetchSpy)[2][1]).values as string[][];
  }

  it('PLC append to a sheet created before answer columns keeps its layout', async () => {
    const appended = await appendTo([OLD_HEADERS]);
    expect(appended).toHaveLength(1);
    expect(appended[0]).toHaveLength(OLD_HEADERS.length);
    expect(appended[0].slice(11)).toEqual(['0', '1']);
  });

  it('PLC append to a sheet with answer columns includes the answers', async () => {
    const appended = await appendTo([NEW_HEADERS]);
    expect(appended).toHaveLength(1);
    expect(appended[0].slice(11)).toEqual(ANSWERED_CELLS);
  });

  it('PLC append to an empty sheet writes the answer-column header', async () => {
    const appended = await appendTo([]);
    expect(appended[0]).toEqual(NEW_HEADERS);
    expect(appended[1].slice(11)).toEqual(ANSWERED_CELLS);
  });

  const identity = (teacher: string, student: string, pin: string) => [
    't',
    teacher,
    'P1',
    student,
    pin,
    'completed',
    '50%',
    '1',
    '2',
    '0',
    's',
  ];
  const OLD_PEER = [...identity('Teacher B', 'Bob', '09'), '1', '0'];
  const NEW_PEER = [
    ...identity('Teacher B', 'Bob', '09'),
    '1',
    'A',
    '0',
    'cat → woof',
  ];
  const OLD_OWNER = [...identity('Teacher A', 'Alice', '01'), '0', '0'];

  async function regenerate(existing: string[][]): Promise<string[][]> {
    const fetchSpy = queueFetchResponses([
      metaTitle,
      { json: () => Promise.resolve({ values: existing }) },
      metaTitle,
      { json: () => Promise.resolve({}) },
    ]);
    await service.regeneratePlcSheet(
      SHEET,
      [makeResponse({ pin: '01', answers })],
      [makeQuestion('q1'), matching],
      { teacherName: 'Teacher A' }
    );
    return parseBody(callsOf(fetchSpy)[3][1]).values as string[][];
  }

  it('regenerate keeps an old-format sheet with peer rows in its old layout', async () => {
    const written = await regenerate([OLD_HEADERS, OLD_OWNER, OLD_PEER]);
    expect(written[0]).toEqual(OLD_HEADERS);
    for (const row of written.slice(1)) {
      expect(row).toHaveLength(OLD_HEADERS.length);
    }
    expect(written.find((r) => r[1] === 'Teacher B')).toEqual(OLD_PEER);
  });

  it('regenerate upgrades an old-format sheet with no peer rows', async () => {
    const written = await regenerate([OLD_HEADERS, OLD_OWNER]);
    expect(written[0]).toEqual(NEW_HEADERS);
    expect(written).toHaveLength(2);
    expect(written[1].slice(11)).toEqual(ANSWERED_CELLS);
  });

  it('regenerate writes answer columns when the sheet already has them', async () => {
    const written = await regenerate([NEW_HEADERS, NEW_PEER]);
    expect(written[0]).toEqual(NEW_HEADERS);
    expect(written.find((r) => r[1] === 'Teacher B')).toEqual(NEW_PEER);
    expect(written.find((r) => r[1] === 'Teacher A')?.slice(11)).toEqual(
      ANSWERED_CELLS
    );
  });
});

describe('QuizDriveService.exportResultsToSheet — attempt history', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('adds an Attempts column and an Every attempt tab on a solo sheet', async () => {
    const fetchSpy = queueFetchResponses([
      {
        json: () =>
          Promise.resolve({
            spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/abc',
          }),
      },
    ]);
    const latest = makeResponse({ pin: '01', completedAttempts: 2 });
    const first = makeResponse({ pin: '01', completedAttempts: 1 });
    await new QuizDriveService('t').exportResultsToSheet(
      'Title',
      [latest],
      [makeQuestion('q1')],
      {
        attempts: {
          countFor: (r) => String(r.completedAttempts),
          everyAttempt: [first, latest],
        },
      }
    );
    const calls = (fetchSpy as unknown as { mock: { calls: unknown[][] } }).mock
      .calls as Array<[string, RequestInit]>;
    const sheets = parseBody(calls[0][1]).sheets as Array<{
      properties: { title: string };
      data: Array<{
        rowData: Array<{
          values: Array<{ userEnteredValue: { stringValue: string } }>;
        }>;
      }>;
    }>;
    const rows = (i: number) =>
      sheets[i].data[0].rowData.map((r) =>
        r.values.map((v) => v.userEnteredValue.stringValue)
      );
    expect(sheets.map((s) => s.properties.title)).toEqual([
      'Results',
      'Every attempt',
    ]);
    expect(rows(0)[0].slice(4, 7)).toEqual(['PIN', 'Attempts', 'Status']);
    expect(rows(0)[1][5]).toBe('2');
    expect(rows(1)[0][5]).toBe('Attempt');
    expect(
      rows(1)
        .slice(1)
        .map((r) => r[5])
    ).toEqual(['1', '2']);
  });

  it('keeps the PLC column layout', async () => {
    const service = new QuizDriveService('t');
    const append = vi
      .spyOn(
        service as unknown as {
          appendToExistingSheet: (...a: unknown[]) => Promise<string>;
        },
        'appendToExistingSheet'
      )
      .mockResolvedValue('url');
    await service.exportResultsToSheet(
      'Title',
      [makeResponse({ pin: '01', completedAttempts: 2 })],
      [makeQuestion('q1')],
      {
        plcMode: true,
        plcSheetUrl: 'https://docs.google.com/spreadsheets/d/x',
        attempts: { countFor: () => '2', everyAttempt: [] },
      }
    );
    const layouts = append.mock.calls[0][1] as { headers: string[] }[];
    expect(layouts[0].headers).not.toContain('Attempts');
  });
});

describe('QuizDriveService.parseCSVQuestions', () => {
  it('skips a header row and reads quoted cells', () => {
    const qs = QuizDriveService.parseCSVQuestions(
      'Time,Question,Type,Correct,Wrong\n30,"Pick one, please",MC,A,B\n'
    );
    expect(qs).toHaveLength(1);
    expect(qs[0]).toMatchObject({ text: 'Pick one, please', type: 'MC' });
  });

  it('keeps a first row that is a question', () => {
    expect(
      QuizDriveService.parseCSVQuestions('30,Q1,MC,A,B\n30,Q2,FIB,C')
    ).toHaveLength(2);
  });
});

describe('QuizDriveService.getQuizTemplateTSV', () => {
  it('gives no example question a time limit', () => {
    const qs = QuizDriveService.parseCSVQuestions(
      QuizDriveService.getQuizTemplateTSV().split('	').join(',')
    );
    expect(qs.length).toBeGreaterThan(0);
    expect(qs.every((q) => q.timeLimit === 0)).toBe(true);
  });
});

describe('QuizDriveService.patchQuiz', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const quiz = {
    id: 'quiz-1',
    title: 'Frozen',
    questions: [],
    createdAt: 0,
    updatedAt: 0,
  };

  it('patches only that file', async () => {
    const fetchSpy = queueFetchResponses([{}]);
    await new QuizDriveService('t').patchQuiz(quiz, 'frozen-1');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = (
      fetchSpy as unknown as { mock: { calls: Array<[string, RequestInit]> } }
    ).mock.calls[0];
    expect(url).toContain('/files/frozen-1?uploadType=media');
    expect(init.method).toBe('PATCH');
  });

  it('throws on a failed patch without looking up or creating a file', async () => {
    const fetchSpy = queueFetchResponses([{ ok: false, status: 404 }]);
    await expect(
      new QuizDriveService('t').patchQuiz(quiz, 'frozen-1')
    ).rejects.toThrow();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
