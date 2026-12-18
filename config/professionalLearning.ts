// Professional Learning (docs/plans/PROFESSIONAL_LEARNING.md): shared names, types and parsers.

/** The standalone page (L5). */
export const PROFESSIONAL_LEARNING_PATH = '/learning';

/** The public page that confirms a certificate is genuine (L24). */
export const CERTIFICATE_CHECK_PATH = '/learning/check';

/** Where a certificate's QR code and printed link lead. */
export const certificateCheckUrl = (origin: string, code: string): string =>
  `${origin}${CERTIFICATE_CHECK_PATH}/${encodeURIComponent(code)}`;

/** Certificate code letters; mirrors CODE_ALPHABET in functions/src/plProgressLogic.ts. */
const CODE_PATTERN = /^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{12}$/;

/** A typed or scanned certificate code in its stored form, or '' when it can't be one. */
export function readCertificateCode(raw: string): string {
  const code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return CODE_PATTERN.test(code) ? code : '';
}

/** A share link that opens one module or path on Professional Learning, after sign-in when needed. */
export const learningItemUrl = (
  origin: string,
  kind: 'module' | 'path',
  id: string
): string =>
  `${origin}${PROFESSIONAL_LEARNING_PATH}?${kind}=${encodeURIComponent(id)}`;

/** The URL param that marks the Part a learner just came back from. */
export const RETURN_PART_PARAM = 'part';

/** Posted to the module page when an activity playing inside it lands on its Continue link. */
export const PL_CONTINUE_MESSAGE = 'spartboard:pl-continue';
/** Sent by an activity in the module frame once its loading screens are gone. */
export const PL_FRAME_READY_MESSAGE = 'spartboard:pl-frame-ready';

/** Where an activity opened from a module goes back to: that module with its Part marked, or null outside Professional Learning. */
export const learningReturnHref = (
  session: { plModuleId?: unknown; plPartId?: unknown } | null | undefined
): string | null => {
  const moduleId = session?.plModuleId;
  if (typeof moduleId !== 'string' || !moduleId) return null;
  const partId = session?.plPartId;
  const part =
    typeof partId === 'string' && partId
      ? `&${RETURN_PART_PARAM}=${encodeURIComponent(partId)}`
      : '';
  return `${learningItemUrl('', 'module', moduleId)}${part}`;
};

/** Where an Event code's QR leads: the module on Professional Learning, with the code filled in (L9). */
export const eventCodeUrl = (
  origin: string,
  moduleId: string,
  code: string
): string =>
  `${origin}${PROFESSIONAL_LEARNING_PATH}?module=${encodeURIComponent(moduleId)}&code=${encodeURIComponent(code)}`;

/** A QR picture of a link, from the service the board's QR codes use. */
export const qrImageUrl = (data: string, size = 240): string =>
  `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&margin=0&data=${encodeURIComponent(data)}`;

/** Author and Manager grants (L17), one doc per district email. */
export const PL_ROLES_COLLECTION = 'pl_roles';

/** District-wide settings (positions L18, tags L10). */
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

/** A staff position such as Teacher or Para, set on each member record (L18). */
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

/** The email as the role list stores it, or null when it isn't a district address. */
export function staffEmailOf(input: string): string | null {
  const email = input.trim().toLowerCase();
  return STAFF_EMAIL.test(email) ? email : null;
}

export function isLearningRole(v: unknown): v is LearningRole {
  return v === 'author' || v === 'manager';
}

/** A role doc's fields, or null when the doc carries no known role. */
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

/** The stored config, with anything malformed dropped. */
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

/** A new position id from its name, unique among the ids already used. */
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

/** The position a name matches, ignoring case and spacing. */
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
  /** One entry per line that couldn't be read, with its 1-based line number. */
  skipped: { line: number; text: string }[];
}

/** Reads "email,position" lines; a header row and blank lines are passed over. */
export function parsePositionsCsv(
  text: string,
  positions: readonly StaffPosition[]
): PositionCsvResult {
  const rows = new Map<string, string>();
  const skipped: PositionCsvResult['skipped'] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const [rawEmail = '', ...rest] = trimmed
      .split(',')
      .map((c) => c.trim().replace(/^"|"$/g, ''));
    const email = staffEmailOf(rawEmail);
    const position = positionByName(positions, rest.join(','));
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

/** True when every word of the search appears in one of the texts. */
export function matchesSearch(
  search: string,
  ...texts: (string | null | undefined)[]
): boolean {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = texts.filter(Boolean).join(' ').toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** Whether this page is showing inside the module page's activity frame. */
export const inLearningFrame = (): boolean => {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
};
