export const PROFESSIONAL_LEARNING_PATH = '/learning';

export const CERTIFICATE_CHECK_PATH = '/learning/check';

export const certificateCheckUrl = (origin: string, code: string): string =>
  `${origin}${CERTIFICATE_CHECK_PATH}/${encodeURIComponent(code)}`;

const CODE_PATTERN = /^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{12}$/;

export function readCertificateCode(raw: string): string {
  const code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return CODE_PATTERN.test(code) ? code : '';
}

export const learningItemUrl = (
  origin: string,
  kind: 'module' | 'path',
  id: string
): string =>
  `${origin}${PROFESSIONAL_LEARNING_PATH}?${kind}=${encodeURIComponent(id)}`;

export const RETURN_PART_PARAM = 'part';

export const PL_CONTINUE_MESSAGE = 'spartboard:pl-continue';
export const PL_FRAME_READY_MESSAGE = 'spartboard:pl-frame-ready';

const FOLDED_MODULE_PREFIX = 'staff-';
const FOLDED_PART_ID = 'activity';

const isFoldedAssignment = (moduleId: string, partId: unknown): boolean =>
  moduleId.startsWith(FOLDED_MODULE_PREFIX) && partId === FOLDED_PART_ID;

export const learningReturnHref = (
  session: { plModuleId?: unknown; plPartId?: unknown } | null | undefined
): string | null => {
  const moduleId = session?.plModuleId;
  if (typeof moduleId !== 'string' || !moduleId) return null;
  const partId = session?.plPartId;
  if (isFoldedAssignment(moduleId, partId)) return null;
  const part =
    typeof partId === 'string' && partId
      ? `&${RETURN_PART_PARAM}=${encodeURIComponent(partId)}`
      : '';
  return `${learningItemUrl('', 'module', moduleId)}${part}`;
};

export const studentWorkHomeHref = (
  session:
    | { audience?: unknown; plModuleId?: unknown; plPartId?: unknown }
    | null
    | undefined
): string =>
  learningReturnHref(session) ??
  (session?.audience === 'staff'
    ? PROFESSIONAL_LEARNING_PATH
    : '/my-assignments');

export const tabWarningsOn = (
  session: { plModuleId?: unknown; plPartId?: unknown } | null | undefined,
  setting: boolean | undefined
): boolean => setting !== false && learningReturnHref(session) === null;

export const eventCodeUrl = (
  origin: string,
  moduleId: string,
  code: string
): string =>
  `${origin}${PROFESSIONAL_LEARNING_PATH}?module=${encodeURIComponent(moduleId)}&code=${encodeURIComponent(code)}`;

export const qrImageUrl = (data: string, size = 240): string =>
  `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&margin=0&data=${encodeURIComponent(data)}`;

export const PL_ROLES_COLLECTION = 'pl_roles';

export const PL_CONFIG_COLLECTION = 'pl_config';
export const PL_CONFIG_DOC = 'settings';

export type LearningRole = 'author' | 'manager';

export const LEARNING_ROLE_LABELS: Record<LearningRole, string> = {
  author: 'Author',
  manager: 'Manager',
};

export interface LearningRoleEntry {
  email: string;
  role: LearningRole;
  addedBy: string;
  addedAt: number;
}

export interface StaffPosition {
  id: string;
  name: string;
}

export interface LearningConfig {
  positions: StaffPosition[];
  tags: string[];
}

export const EMPTY_LEARNING_CONFIG: LearningConfig = {
  positions: [],
  tags: [],
};

const STAFF_EMAIL = /^[^@\s]+@orono\.k12\.mn\.us$/;

export function staffEmailOf(input: string): string | null {
  const email = input.trim().toLowerCase();
  return STAFF_EMAIL.test(email) ? email : null;
}

export function isLearningRole(v: unknown): v is LearningRole {
  return v === 'author' || v === 'manager';
}

export function roleEntryOf(
  email: string,
  data: Record<string, unknown> | undefined
): LearningRoleEntry | null {
  if (!data || !isLearningRole(data.role)) return null;
  return {
    email,
    role: data.role,
    addedBy: typeof data.addedBy === 'string' ? data.addedBy : '',
    addedAt: typeof data.addedAt === 'number' ? data.addedAt : 0,
  };
}

const MAX_NAME = 60;
export const MAX_POSITIONS = 50;
export const MAX_TAGS = 100;

export function parseLearningConfig(data: unknown): LearningConfig {
  const d = (data ?? {}) as { positions?: unknown; tags?: unknown };
  const seen = new Set<string>();
  const positions: StaffPosition[] = [];
  if (Array.isArray(d.positions)) {
    for (const raw of d.positions as unknown[]) {
      const p = (raw ?? {}) as { id?: unknown; name?: unknown };
      if (typeof p.id !== 'string' || typeof p.name !== 'string') continue;
      const id = p.id.trim();
      const name = p.name.trim().slice(0, MAX_NAME);
      if (!id || !name || seen.has(id)) continue;
      seen.add(id);
      positions.push({ id, name });
    }
  }
  const tags = Array.isArray(d.tags)
    ? Array.from(
        new Set(
          (d.tags as unknown[])
            .filter((t): t is string => typeof t === 'string')
            .map((t) => t.trim().slice(0, MAX_NAME))
            .filter(Boolean)
        )
      )
    : [];
  return {
    positions: positions.slice(0, MAX_POSITIONS),
    tags: tags.slice(0, MAX_TAGS),
  };
}

export function newPositionId(name: string, taken: readonly string[]): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'position';
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
}

export function positionByName(
  positions: readonly StaffPosition[],
  name: string
): StaffPosition | undefined {
  const key = name.trim().toLowerCase().replace(/\s+/g, ' ');
  return positions.find(
    (p) => p.name.toLowerCase().replace(/\s+/g, ' ') === key
  );
}

export interface PositionCsvRow {
  email: string;
  positionId: string;
}

export interface PositionCsvResult {
  rows: PositionCsvRow[];
  skipped: { line: number; text: string }[];
}

const csvCell = (cell: string): string =>
  cell.trim().replace(/^"|"$/g, '').replace(/""/g, '"');

export function parsePositionsCsv(
  text: string,
  positions: readonly StaffPosition[]
): PositionCsvResult {
  const rows = new Map<string, string>();
  const skipped: PositionCsvResult['skipped'] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const comma = trimmed.indexOf(',');
    const email = staffEmailOf(
      csvCell(comma < 0 ? trimmed : trimmed.slice(0, comma))
    );
    const position = positionByName(
      positions,
      csvCell(comma < 0 ? '' : trimmed.slice(comma + 1).replace(/[\s,]+$/, ''))
    );
    if (!email || !position) {
      if (i === 0 && !email) return;
      skipped.push({ line: i + 1, text: trimmed });
      return;
    }
    rows.set(email, position.id);
  });
  return {
    rows: Array.from(rows, ([email, positionId]) => ({ email, positionId })),
    skipped,
  };
}

export function matchesSearch(
  search: string,
  ...texts: (string | null | undefined)[]
): boolean {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = texts.filter(Boolean).join(' ').toLowerCase();
  return words.every((w) => hay.includes(w));
}

export const inLearningFrame = (): boolean => {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
};
