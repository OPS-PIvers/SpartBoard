import { plainPromptText } from './promptMath';
import type {
  PlcAssessmentAggregate,
  PlcCommonAssessment,
  PlcMeeting,
} from '@/types';
import { DRIVE_API_URL, DriveSession } from '@/utils/driveRequest';

const SHEETS_API_URL = 'https://sheets.googleapis.com/v4/spreadsheets';

export type PlcMeetingExportFormat = 'sheet' | 'pdf';

export interface PlcMeetingExportContext {
  plcName: string;
  memberNamesByUid: Readonly<Record<string, string>>;
  assessmentsById: Readonly<Record<string, PlcCommonAssessment>>;
  aggregatesById: Readonly<Record<string, PlcAssessmentAggregate>>;
}

export interface PlcMeetingExportResult {
  sheetUrl: string;
  spreadsheetId: string;
  pdfBlob?: Blob;
  fileName: string;
}

function nameForUid(
  uid: string,
  memberNamesByUid: Readonly<Record<string, string>>
): string {
  const name = memberNamesByUid[uid];
  return name && name.trim() ? name.trim() : uid;
}

function formatTimestamp(ms: number | null | undefined): string {
  if (ms == null || ms <= 0 || !Number.isFinite(ms)) return '—';
  return new Date(ms).toLocaleString();
}

function sanitizeFileName(title: string): string {
  return title.replace(/[/\\:*?"<>|]/g, '_').trim() || 'PLC Meeting';
}

export function buildMeetingExportRows(
  meeting: PlcMeeting,
  ctx: PlcMeetingExportContext
): string[][] {
  const rows: string[][] = [];
  const blank = (): void => {
    rows.push([]);
  };

  rows.push([`${ctx.plcName} — Meeting Record`]);
  rows.push(['Held', formatTimestamp(meeting.heldAt)]);
  rows.push([
    'Facilitator',
    nameForUid(meeting.facilitatorUid, ctx.memberNamesByUid),
  ]);
  rows.push(['Status', meeting.status]);
  blank();

  rows.push(['Agenda']);
  rows.push([meeting.agenda?.trim() ? meeting.agenda.trim() : '(no agenda)']);
  blank();

  rows.push(['Attendees', `${meeting.attendeeUids.length}`]);
  if (meeting.attendeeUids.length === 0) {
    rows.push(['(none recorded)']);
  } else {
    for (const uid of meeting.attendeeUids) {
      rows.push([nameForUid(uid, ctx.memberNamesByUid)]);
    }
  }
  blank();

  rows.push(['Reviewed Assessments', `${meeting.assessmentIds.length}`]);
  if (meeting.assessmentIds.length === 0) {
    rows.push(['(none reviewed)']);
  } else {
    rows.push([
      'Assessment',
      'Unit',
      'Type',
      'Team Avg %',
      'Teachers',
      'Students',
      'Weakest Questions (correct %)',
    ]);
    for (const assessmentId of meeting.assessmentIds) {
      const assessment = ctx.assessmentsById[assessmentId];
      const aggregate = ctx.aggregatesById[assessmentId];
      const title = assessment?.title?.trim()
        ? assessment.title.trim()
        : '(unknown)';
      const unit = assessment?.unitLabel?.trim()
        ? assessment.unitLabel.trim()
        : '';
      const kind = assessment?.kind ?? '';
      if (!aggregate) {
        rows.push([title, unit, kind, '—', '—', '—', '(no data yet)']);
        continue;
      }
      const weakest = [...aggregate.perQuestion]
        .sort((a, b) => {
          if (a.correctPercent !== b.correctPercent) {
            return a.correctPercent - b.correctPercent;
          }
          return a.questionId.localeCompare(b.questionId);
        })
        .slice(0, 3)
        .map(
          (q) => `${plainPromptText(q.text)} (${Math.round(q.correctPercent)}%)`
        )
        .join('; ');
      rows.push([
        title,
        unit,
        kind,
        `${Math.round(aggregate.teamAveragePercent)}%`,
        `${aggregate.teacherCount}`,
        `${aggregate.studentCount}`,
        weakest || '—',
      ]);
    }
  }
  blank();

  rows.push(['Decisions', `${meeting.decisions.length}`]);
  if (meeting.decisions.length === 0) {
    rows.push(['(none captured)']);
  } else {
    rows.push(['Decision', 'Linked Data Card']);
    for (const decision of meeting.decisions) {
      let linked = '';
      if (decision.linkedDataCard) {
        const linkedAssessment =
          ctx.assessmentsById[decision.linkedDataCard.assessmentId];
        const linkedTitle = linkedAssessment?.title?.trim()
          ? linkedAssessment.title.trim()
          : decision.linkedDataCard.assessmentId;
        linked = decision.linkedDataCard.questionId
          ? `${linkedTitle} — Q${decision.linkedDataCard.questionId}`
          : linkedTitle;
      }
      rows.push([decision.text, linked]);
    }
  }
  blank();

  rows.push(['Action Items', `${meeting.actionItems.length}`]);
  if (meeting.actionItems.length === 0) {
    rows.push(['(none captured)']);
  } else {
    rows.push(['Action', 'Assignee', 'Due', 'To-do Created']);
    for (const item of meeting.actionItems) {
      const assignee = item.assigneeUid
        ? nameForUid(item.assigneeUid, ctx.memberNamesByUid)
        : '(unassigned)';
      const due = item.dueAt != null ? formatTimestamp(item.dueAt) : '—';
      rows.push([item.text, assignee, due, item.todoId ? 'Yes' : 'No']);
    }
  }

  if (meeting.notesBody?.trim()) {
    blank();
    rows.push(['Notes']);
    rows.push([meeting.notesBody.trim()]);
  }

  return rows;
}

export function meetingExportTitle(
  meeting: PlcMeeting,
  ctx: PlcMeetingExportContext
): string {
  const date = formatTimestamp(meeting.heldAt);
  return sanitizeFileName(`${ctx.plcName} — Meeting ${date}`);
}

export async function exportPlcMeeting(
  accessToken: string,
  meeting: PlcMeeting,
  ctx: PlcMeetingExportContext,
  format: PlcMeetingExportFormat = 'sheet'
): Promise<PlcMeetingExportResult> {
  if (!accessToken) {
    throw new Error(
      'Google access is not granted. Sign in again to export the meeting record.'
    );
  }
  const jsonHeaders = {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
  };
  const title = meetingExportTitle(meeting, ctx);
  const rows = buildMeetingExportRows(meeting, ctx);

  const session = new DriveSession(accessToken);
  const createRes = await session.request(SHEETS_API_URL, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({
      properties: { title },
      sheets: [
        {
          properties: { title: 'Meeting' },
          data: [
            {
              startRow: 0,
              startColumn: 0,
              rowData: rows.map((row) => ({
                values: row.map((cell) => ({
                  userEnteredValue: { stringValue: cell },
                })),
              })),
            },
          ],
        },
      ],
    }),
  });
  if (!createRes.ok) {
    const body = await createRes.text().catch(() => '');
    if (createRes.status === 401 || createRes.status === 403) {
      throw new Error(
        'Google Sheets access is not granted. Sign in again to export the meeting record.'
      );
    }
    throw new Error(
      `Failed to create the meeting export sheet (${createRes.status}): ${body.slice(0, 200)}`
    );
  }
  const sheet = (await createRes.json()) as {
    spreadsheetId: string;
    spreadsheetUrl: string;
  };

  const result: PlcMeetingExportResult = {
    sheetUrl: sheet.spreadsheetUrl,
    spreadsheetId: sheet.spreadsheetId,
    fileName: title,
  };

  if (format === 'pdf') {
    const exportRes = await session.request(
      `${DRIVE_API_URL}/files/${sheet.spreadsheetId}/export?mimeType=application/pdf`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!exportRes.ok) {
      const body = await exportRes.text().catch(() => '');
      throw new Error(
        `Failed to export the meeting record to PDF (${exportRes.status}): ${body.slice(0, 200)}`
      );
    }
    result.pdfBlob = await exportRes.blob();
  }

  return result;
}
