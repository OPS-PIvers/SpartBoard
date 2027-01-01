import { describe, it, expect, vi, beforeEach } from 'vitest';
import type {
  PlcAssessmentAggregate,
  PlcCommonAssessment,
  PlcMeeting,
} from '@/types';
import {
  buildMeetingExportRows,
  exportPlcMeeting,
  meetingExportTitle,
  type PlcMeetingExportContext,
} from '@/utils/plcMeetingExport';

function makeMeeting(overrides: Partial<PlcMeeting> = {}): PlcMeeting {
  return {
    id: 'm1',
    heldAt: 1_700_000_000_000,
    facilitatorUid: 'lead',
    attendeeUids: ['lead', 'teach2'],
    assessmentIds: ['a1'],
    decisions: [],
    actionItems: [],
    status: 'in-progress',
    createdBy: 'lead',
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

const CTX: PlcMeetingExportContext = {
  plcName: '6th Math',
  memberNamesByUid: {
    lead: 'Ada Lead',
    teach2: 'Bob Teach',
    teach3: 'Cy Three',
  },
  assessmentsById: {
    a1: {
      id: 'a1',
      title: 'Unit 4 CFA',
      kind: 'quiz',
      syncGroupId: 'grp-1',
      unitLabel: 'Unit 4',
      status: 'reviewing',
      createdBy: 'lead',
      createdAt: 1,
      updatedAt: 2,
    } satisfies PlcCommonAssessment,
  },
  aggregatesById: {
    a1: {
      assessmentId: 'a1',
      schemaVersion: 1,
      teacherCount: 3,
      studentCount: 60,
      teamAveragePercent: 72.4,
      perQuestion: [
        {
          questionId: 'q1',
          text: 'Add fractions',
          correctPercent: 90,
          points: 1,
        },
        { questionId: 'q2', text: 'Divide', correctPercent: 40, points: 1 },
        { questionId: 'q3', text: 'Multiply', correctPercent: 55, points: 1 },
      ],
      contributorUids: [],
      ranAt: 3,
    } satisfies PlcAssessmentAggregate,
  },
};

describe('buildMeetingExportRows', () => {
  it('renders agenda, attendees, reviewed assessments, decisions, action items', () => {
    const meeting = makeMeeting({
      agenda: 'Review Unit 4 CFA',
      attendeeUids: ['lead', 'teach2'],
      decisions: [
        {
          id: 'd1',
          text: 'Reteach division',
          linkedDataCard: { assessmentId: 'a1', questionId: 'q2' },
        },
      ],
      actionItems: [
        {
          id: 'ai1',
          text: 'Build exit ticket',
          assigneeUid: 'teach2',
          dueAt: 1_700_500_000_000,
          todoId: 'todo-1',
        },
      ],
      notesBody: 'Strong consensus on reteach.',
    });
    const rows = buildMeetingExportRows(meeting, CTX);
    const flat = rows.map((r) => r.join('|'));

    expect(flat[0]).toContain('6th Math — Meeting Record');
    expect(flat.some((r) => r.startsWith('Facilitator|Ada Lead'))).toBe(true);

    expect(flat).toContain('Review Unit 4 CFA');

    expect(flat.some((r) => r.startsWith('Attendees|2'))).toBe(true);
    expect(flat).toContain('Ada Lead');
    expect(flat).toContain('Bob Teach');

    const assessmentRow = flat.find((r) => r.startsWith('Unit 4 CFA|'));
    expect(assessmentRow).toBeDefined();
    expect(assessmentRow).toContain('72%');
    expect(assessmentRow).toContain('3');
    expect(assessmentRow).toContain('Divide (40%)');

    const decisionRow = flat.find((r) => r.startsWith('Reteach division|'));
    expect(decisionRow).toContain('Unit 4 CFA — Qq2');

    const actionRow = flat.find((r) => r.startsWith('Build exit ticket|'));
    expect(actionRow).toContain('Bob Teach');
    expect(actionRow).toContain('Yes');

    expect(flat).toContain('Strong consensus on reteach.');
  });

  it('does not leak student names — only anonymized aggregate fields', () => {
    const meeting = makeMeeting({ assessmentIds: ['a1'] });
    const json = JSON.stringify(buildMeetingExportRows(meeting, CTX));
    expect(json).not.toContain('studentDisplayName');
  });

  it('handles a reviewed assessment with no aggregate yet', () => {
    const meeting = makeMeeting({ assessmentIds: ['a1'] });
    const ctxNoAgg: PlcMeetingExportContext = { ...CTX, aggregatesById: {} };
    const flat = buildMeetingExportRows(meeting, ctxNoAgg).map((r) =>
      r.join('|')
    );
    expect(flat.some((r) => r.includes('(no data yet)'))).toBe(true);
  });

  it('falls back to the uid when a member name is unknown', () => {
    const meeting = makeMeeting({ attendeeUids: ['ghost'], assessmentIds: [] });
    const flat = buildMeetingExportRows(meeting, CTX).map((r) => r.join('|'));
    expect(flat).toContain('ghost');
  });
});

describe('meetingExportTitle', () => {
  it('sanitizes disallowed Drive filename characters', () => {
    const title = meetingExportTitle(makeMeeting(), {
      ...CTX,
      plcName: 'A/B: Math?',
    });
    expect(title).not.toMatch(/[/\\:*?"<>|]/);
    expect(title).toContain('Meeting');
  });
});

describe('exportPlcMeeting', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  function mockFetch(
    responses: Array<{
      ok?: boolean;
      status?: number;
      json?: () => Promise<unknown>;
      text?: () => Promise<string>;
      blob?: () => Promise<Blob>;
    }>
  ) {
    const spy = vi.spyOn(global, 'fetch');
    for (const r of responses) {
      spy.mockResolvedValueOnce({
        ok: r.ok ?? true,
        status: r.status ?? 200,
        statusText: '',
        json: r.json ?? (() => Promise.resolve({})),
        text: r.text ?? (() => Promise.resolve('')),
        blob: r.blob ?? (() => Promise.resolve(new Blob())),
        headers: new Headers(),
      } as Response);
    }
    return spy;
  }

  it('throws without an access token', async () => {
    await expect(exportPlcMeeting('', makeMeeting(), CTX)).rejects.toThrow(
      /Google access/i
    );
  });

  it('creates a sheet and returns its URL (sheet format)', async () => {
    const spy = mockFetch([
      {
        json: () =>
          Promise.resolve({
            spreadsheetId: 'sheet-123',
            spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/sheet-123',
          }),
      },
    ]);
    const result = await exportPlcMeeting('tok', makeMeeting(), CTX, 'sheet');
    expect(result.spreadsheetId).toBe('sheet-123');
    expect(result.sheetUrl).toContain('sheet-123');
    expect(result.pdfBlob).toBeUndefined();
    expect(spy).toHaveBeenCalledTimes(1);
    const [url, init] = spy.mock.calls[0];
    expect(url as string).toBe('https://sheets.googleapis.com/v4/spreadsheets');
    expect((init as RequestInit).method).toBe('POST');
  });

  it('exports the created sheet to a PDF blob (pdf format)', async () => {
    const pdf = new Blob(['%PDF'], { type: 'application/pdf' });
    const spy = mockFetch([
      {
        json: () =>
          Promise.resolve({
            spreadsheetId: 'sheet-9',
            spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/sheet-9',
          }),
      },
      { blob: () => Promise.resolve(pdf) },
    ]);
    const result = await exportPlcMeeting('tok', makeMeeting(), CTX, 'pdf');
    expect(result.pdfBlob).toBe(pdf);
    expect(spy).toHaveBeenCalledTimes(2);
    const [exportUrl] = spy.mock.calls[1];
    expect(exportUrl as string).toContain(
      '/files/sheet-9/export?mimeType=application/pdf'
    );
  });

  it('surfaces an auth error on a 403 create', async () => {
    mockFetch([{ ok: false, status: 403, text: () => Promise.resolve('no') }]);
    await expect(
      exportPlcMeeting('tok', makeMeeting(), CTX, 'sheet')
    ).rejects.toThrow(/Google Sheets access/i);
  });

  it('throws when the PDF export fails', async () => {
    mockFetch([
      {
        json: () =>
          Promise.resolve({
            spreadsheetId: 'sheet-5',
            spreadsheetUrl: 'u',
          }),
      },
      { ok: false, status: 500, text: () => Promise.resolve('boom') },
    ]);
    await expect(
      exportPlcMeeting('tok', makeMeeting(), CTX, 'pdf')
    ).rejects.toThrow(/Failed to export the meeting record to PDF/i);
  });
});
