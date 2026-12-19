import { parseCsvLines } from '@/utils/csv';

export interface InviteIntent {
  name?: string;
  email: string;
  roleId: string;
  buildingIds: string[];
}

export interface CsvParseError {
  line: number;
  raw: string;
  reason: string;
}

export interface CsvParseResult {
  valid: InviteIntent[];
  errors: CsvParseError[];
}

export interface CsvParseOptions {
  roles: Array<{ id: string; name: string }>;
  buildings: Array<{ id: string; name: string }>;
  defaultRoleId?: string;
  maxRows?: number;
}

const EMAIL_REGEX = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const KNOWN_COLUMNS = new Set(['name', 'email', 'role', 'building']);

const trimmed = (cells: string[]) => cells.map((c) => c.trim());

function resolveRoleId(
  raw: string | undefined,
  roles: CsvParseOptions['roles'],
  defaultRoleId: string
): { ok: true; roleId: string } | { ok: false; reason: string } {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return { ok: true, roleId: defaultRoleId };
  const lower = trimmed.toLowerCase();
  const match = roles.find(
    (r) => r.id.toLowerCase() === lower || r.name.toLowerCase() === lower
  );
  if (!match) return { ok: false, reason: `Unknown role "${trimmed}".` };
  return { ok: true, roleId: match.id };
}

function resolveBuildingIds(
  raw: string | undefined,
  buildings: CsvParseOptions['buildings']
): { ok: true; buildingIds: string[] } | { ok: false; reason: string } {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return { ok: true, buildingIds: [] };
  const tokens = trimmed
    .split(/[,;]/)
    .map((t) => t.trim())
    .filter(Boolean);
  const resolved: string[] = [];
  const unresolved: string[] = [];
  for (const token of tokens) {
    const lower = token.toLowerCase();
    const byName = buildings.find((b) => b.name.toLowerCase() === lower);
    const byId = byName ?? buildings.find((b) => b.id.toLowerCase() === lower);
    if (byId) {
      if (!resolved.includes(byId.id)) resolved.push(byId.id);
    } else {
      unresolved.push(token);
    }
  }
  if (unresolved.length > 0) {
    return {
      ok: false,
      reason: `Unknown building${unresolved.length === 1 ? '' : 's'}: ${unresolved
        .map((t) => `"${t}"`)
        .join(', ')}.`,
    };
  }
  return { ok: true, buildingIds: resolved };
}

export function parseInvitesCsv(
  source: string,
  options: CsvParseOptions
): CsvParseResult {
  const defaultRoleId = options.defaultRoleId ?? 'teacher';
  const maxRows = options.maxRows ?? 500;

  if (!source.trim()) {
    return {
      valid: [],
      errors: [{ line: 0, raw: '', reason: 'CSV is empty.' }],
    };
  }

  const logicalRows = parseCsvLines(source);
  if (logicalRows.length === 0) {
    return {
      valid: [],
      errors: [{ line: 0, raw: '', reason: 'CSV is empty.' }],
    };
  }

  const headerRaw = logicalRows[0].raw;
  const headerCells = trimmed(logicalRows[0].cells).map((c) => c.toLowerCase());
  const columnIndex: Record<string, number> = {};
  headerCells.forEach((name, idx) => {
    if (KNOWN_COLUMNS.has(name) && !(name in columnIndex)) {
      columnIndex[name] = idx;
    }
  });

  if (!('email' in columnIndex)) {
    return {
      valid: [],
      errors: [
        {
          line: 1,
          raw: headerRaw,
          reason: 'CSV must include an "email" column.',
        },
      ],
    };
  }

  type DataRow = { line: number; raw: string; cells: string[] };
  const dataRows: DataRow[] = [];
  for (let i = 1; i < logicalRows.length; i++) {
    const { raw, line, cells } = logicalRows[i];
    if (!raw.trim()) continue;
    dataRows.push({ line, raw, cells: trimmed(cells) });
  }

  if (dataRows.length === 0) {
    return { valid: [], errors: [] };
  }

  if (dataRows.length > maxRows) {
    return {
      valid: [],
      errors: [
        {
          line: 0,
          raw: '',
          reason: `CSV exceeds maxRows (${maxRows}). Split into multiple imports.`,
        },
      ],
    };
  }

  const errors: CsvParseError[] = [];
  const emailIndex = new Map<string, number>();
  const collected: Array<InviteIntent | null> = [];
  const collectedLines: number[] = [];

  for (const row of dataRows) {
    const getCell = (column: string): string | undefined => {
      const idx = columnIndex[column];
      if (idx === undefined) return undefined;
      const value = row.cells[idx];
      return value === undefined || value === '' ? undefined : value;
    };

    const emailRaw = getCell('email');
    if (!emailRaw) {
      errors.push({
        line: row.line,
        raw: row.raw,
        reason: 'Missing email.',
      });
      continue;
    }
    const email = emailRaw.toLowerCase();
    if (!EMAIL_REGEX.test(email)) {
      errors.push({
        line: row.line,
        raw: row.raw,
        reason: `Invalid email "${emailRaw}".`,
      });
      continue;
    }

    const roleResult = resolveRoleId(
      getCell('role'),
      options.roles,
      defaultRoleId
    );
    if (!roleResult.ok) {
      errors.push({ line: row.line, raw: row.raw, reason: roleResult.reason });
      continue;
    }

    const buildingResult = resolveBuildingIds(
      getCell('building'),
      options.buildings
    );
    if (!buildingResult.ok) {
      errors.push({
        line: row.line,
        raw: row.raw,
        reason: buildingResult.reason,
      });
      continue;
    }

    const intent: InviteIntent = {
      email,
      roleId: roleResult.roleId,
      buildingIds: buildingResult.buildingIds,
    };
    const nameCell = getCell('name');
    if (nameCell) intent.name = nameCell;

    const existingIdx = emailIndex.get(email);
    if (existingIdx !== undefined) {
      const earlierLine = collectedLines[existingIdx];
      const earlierRaw =
        dataRows.find((r) => r.line === earlierLine)?.raw ?? '';
      errors.push({
        line: earlierLine,
        raw: earlierRaw,
        reason: 'Duplicate email; later row supersedes this one.',
      });
      collected[existingIdx] = null;
    }
    emailIndex.set(email, collected.length);
    collectedLines.push(row.line);
    collected.push(intent);
  }

  const valid = collected.filter((i): i is InviteIntent => i !== null);
  return { valid, errors };
}
