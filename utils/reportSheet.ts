// Creates a Google Sheet from report tabs (drive.file scope), as the gradebook export does.
import { DriveSession } from '@/utils/driveRequest';

const SHEETS_API_URL = 'https://sheets.googleapis.com/v4/spreadsheets';

export type ReportCell = string | number;

const cellValue = (cell: ReportCell) =>
  typeof cell === 'number' ? { numberValue: cell } : { stringValue: cell };

/** One new Sheet with a tab per entry and a bold first row; returns its URL. */
export async function createReportSheet(
  accessToken: string,
  title: string,
  tabs: { title: string; rows: ReportCell[][] }[]
): Promise<string> {
  const res = await new DriveSession(accessToken).request(SHEETS_API_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: { title },
      sheets: tabs.map((tab) => ({
        properties: {
          title: tab.title,
          gridProperties: { frozenRowCount: 1 },
        },
        data: [
          {
            startRow: 0,
            startColumn: 0,
            rowData: tab.rows.map((row, i) => ({
              values: row.map((cell) => ({
                userEnteredValue: cellValue(cell),
                ...(i === 0
                  ? { userEnteredFormat: { textFormat: { bold: true } } }
                  : {}),
              })),
            })),
          },
        ],
      })),
    }),
  });
  if (!res.ok) {
    if (res.status === 401 || res.status === 403)
      throw new Error('Google access expired. Sign in again to export.');
    throw new Error(`Could not create the sheet (${res.status}).`);
  }
  const sheet = (await res.json()) as { spreadsheetUrl: string };
  return sheet.spreadsheetUrl;
}
