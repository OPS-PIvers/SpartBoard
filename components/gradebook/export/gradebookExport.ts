import {
  isCompletionOnly,
  type FinalScore,
  type GradebookFlagDef,
  type GradebookKind,
  type OverallResult,
} from '@/utils/gradebook/gradebookCore';
import {
  columnHeaderTitles,
  studentName,
  type CellFormat,
  type NameFormat,
} from '@/utils/gradebook/gradebookModel';

export interface GradebookExportOptions {
  nameFormat: NameFormat;
  scoreFormat: CellFormat;
  flagsAsCodes: boolean;
}

export const DEFAULT_EXPORT_OPTIONS: GradebookExportOptions = {
  nameFormat: 'last-first',
  scoreFormat: 'percent',
  flagsAsCodes: true,
};

export interface GradebookExportStudent {
  uid: string;
  firstName: string;
  lastName: string;
}

export interface GradebookExportColumn {
  sessionId: string;
  title: string;
  kind: GradebookKind;
  max: number | null;
  completionOnly?: boolean;
}

const completionColumn = (c: GradebookExportColumn): boolean =>
  c.completionOnly ?? isCompletionOnly(c.kind);

export interface GradebookExportView {
  students: GradebookExportStudent[];
  columns: GradebookExportColumn[];
  cell: (studentUid: string, sessionId: string) => FinalScore;
  overall: (studentUid: string) => OverallResult | null;
  flagDefs: GradebookFlagDef[];
}

export type ExportCell = string | number;

const round1 = (n: number): number => Math.round(n * 10) / 10;

function scoreText(
  final: FinalScore,
  completion: boolean,
  format: CellFormat
): ExportCell {
  if (completion) return final.status === 'complete' ? 'Done' : '';
  switch (final.status) {
    case 'scored':
      if (format === 'points')
        return final.points === null ? '' : round1(final.points);
      return final.pct === null ? '' : Math.round(final.pct);
    case 'excluded':
      return 'Excused';
    case 'awaiting':
      return 'Ungraded';
    default:
      return '';
  }
}

function withFlags(
  value: ExportCell,
  final: FinalScore,
  codes: Map<string, string>
): ExportCell {
  const letters = final.flags
    .map((f) => codes.get(f.id))
    .filter((c): c is string => !!c);
  if (letters.length === 0) return value;
  const shown = final.status === 'excluded' ? '' : String(value);
  return [shown, letters.join(' ')].filter((p) => p !== '').join(' ');
}

function columnHeader(c: GradebookExportColumn, format: CellFormat): string {
  if (completionColumn(c)) return c.title;
  if (format === 'points')
    return c.max !== null ? `${c.title} (${round1(c.max)})` : c.title;
  return `${c.title} (%)`;
}

function overallCell(o: OverallResult | null, format: CellFormat): ExportCell {
  if (!o) return '';
  if (format === 'points')
    return o.max > 0 ? `${round1(o.points)}/${round1(o.max)}` : '';
  return o.pct === null ? '' : Math.round(o.pct);
}

export function buildGradebookExportRows(
  view: GradebookExportView,
  options: GradebookExportOptions
): ExportCell[][] {
  const codes = new Map(
    view.flagDefs
      .filter((f) => f.visibility !== 'off')
      .map((f) => [f.id, f.key])
  );
  const titles = columnHeaderTitles(
    view.columns.map((c) => ({ ...c, dueAt: null }))
  );
  const header: ExportCell[] = [
    'Student',
    ...view.columns.map((c) =>
      columnHeader(
        { ...c, title: titles.get(c.sessionId) ?? c.title },
        options.scoreFormat
      )
    ),
    options.scoreFormat === 'points' ? 'Overall (points)' : 'Overall (%)',
  ];
  const rows = view.students.map((s) => [
    studentName(s, options.nameFormat),
    ...view.columns.map((c) => {
      const final = view.cell(s.uid, c.sessionId);
      const value = scoreText(final, completionColumn(c), options.scoreFormat);
      return options.flagsAsCodes ? withFlags(value, final, codes) : value;
    }),
    overallCell(view.overall(s.uid), options.scoreFormat),
  ]);
  return [header, ...rows];
}

export function exportTitle(className: string, now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return `${className.trim() || 'Gradebook'} grades ${date}`;
}
