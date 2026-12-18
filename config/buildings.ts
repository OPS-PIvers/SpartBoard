import { GradeLevel, LunchCountConfig } from '@/types';
import type { BuildingRecord, BuildingType } from '@/types/organization';

export interface Building {
  id: string;
  name: string;
  gradeLevels: GradeLevel[];
  gradeLabel: string;
  supportsLunchCount?: boolean;
}

/**
 * Seed/default buildings used as a fallback when the organization has no
 * buildings configured in Firestore yet. Production buildings now come from
 * `/organizations/{orgId}/buildings` via {@link useAdminBuildings}.
 *
 * IDs MUST match the doc IDs that the Organization admin panel writes to
 * `/organizations/{orgId}/buildings/{id}` so user-profile selections,
 * member role assignments (`members.buildingIds`), and feature-permission
 * filtering all line up. Legacy long-form IDs (e.g. `orono-high-school`)
 * are handled client-side via {@link BUILDING_ID_ALIASES}; firestore.rules
 * compares raw ids (prod has none left, PT-175).
 *
 * @deprecated Prefer the `useAdminBuildings()` hook in any component that
 * reads buildings. These constants remain only to support non-React callers
 * (e.g. the LunchCountConfig type narrowing) and initial-render fallback.
 */
export const BUILDINGS: Building[] = [
  {
    id: 'schumann',
    name: 'Schumann Elementary',
    gradeLevels: ['k-2'],
    gradeLabel: 'K-2',
    supportsLunchCount: true,
  },
  {
    id: 'intermediate',
    name: 'Orono Intermediate',
    gradeLevels: ['3-5'],
    gradeLabel: '3-5',
    supportsLunchCount: true,
  },
  {
    id: 'middle',
    name: 'Orono Middle School',
    gradeLevels: ['6-8'],
    gradeLabel: '6-8',
    supportsLunchCount: true,
  },
  {
    id: 'high',
    name: 'Orono High School',
    gradeLevels: ['9-12'],
    gradeLabel: '9-12',
    supportsLunchCount: true,
  },
  {
    id: 'orono-community-education',
    name: 'Orono Community Education',
    gradeLevels: ['k-2', '3-5', '6-8', '9-12'],
    gradeLabel: 'K-12',
    supportsLunchCount: false,
  },
  {
    id: 'orono-discovery-center',
    name: 'Orono Discovery Center',
    gradeLevels: ['k-2'],
    gradeLabel: 'Pre-K',
    supportsLunchCount: false,
  },
];

export const BUILDING_ID_ALIASES: Readonly<Record<string, string>> = {
  'orono-high-school': 'high',
  'orono-middle-school': 'middle',
  'orono-intermediate-school': 'intermediate',
  'schumann-elementary': 'schumann',
};

export function canonicalBuildingId(id: string): string {
  return Object.hasOwn(BUILDING_ID_ALIASES, id) ? BUILDING_ID_ALIASES[id] : id;
}

export function canonicalizeBuildingKeyedRecord<T>(
  record: Readonly<Record<string, T>>
): Record<string, T> {
  const out = Object.create(null) as Record<string, T>;
  for (const [rawKey, value] of Object.entries(record)) {
    const key = canonicalBuildingId(rawKey);
    if (key !== rawKey && key in out) continue;
    out[key] = value;
  }
  return out;
}

export function canonicalizeBuildingIds(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    const canonical = canonicalBuildingId(id);
    if (!seen.has(canonical)) {
      seen.add(canonical);
      out.push(canonical);
    }
  }
  return out;
}

export const BUILDINGS_BY_ID = new Map(BUILDINGS.map((b) => [b.id, b]));

export const LUNCH_COUNT_BUILDING_IDS: ReadonlySet<string> = new Set(
  BUILDINGS.filter((b) => b.supportsLunchCount).map((b) => b.id)
);

const LUNCH_COUNT_SCHOOL_SITE_BY_CANONICAL: Readonly<
  Record<string, LunchCountConfig['schoolSite']>
> = {
  schumann: 'schumann-elementary',
  intermediate: 'orono-intermediate-school',
  middle: 'orono-middle-school',
  high: 'orono-high-school',
};

export function isLunchCountBuilding(id: string): boolean {
  return LUNCH_COUNT_BUILDING_IDS.has(canonicalBuildingId(id));
}

export function toLunchCountSchoolSite(
  id: string
): LunchCountConfig['schoolSite'] | null {
  const canonical = canonicalBuildingId(id);
  return Object.hasOwn(LUNCH_COUNT_SCHOOL_SITE_BY_CANONICAL, canonical)
    ? LUNCH_COUNT_SCHOOL_SITE_BY_CANONICAL[canonical]
    : null;
}

export function getBuildingGradeLevels(
  buildingIds: string[],
  source: readonly Building[] = BUILDINGS
): GradeLevel[] {
  if (buildingIds.length === 0) return [];
  const byId = new Map(source.map((b) => [b.id, b]));
  const levels = new Set<GradeLevel>();
  for (const rawId of buildingIds) {
    const id = canonicalBuildingId(rawId);
    const building = byId.get(id);
    if (building) {
      building.gradeLevels.forEach((l) => levels.add(l));
    }
  }
  return Array.from(levels);
}

export function parseGradeLevels(grades: string): GradeLevel[] {
  const normalized = grades
    .trim()
    .toLowerCase()
    .replace(/^grades?\s*/, '')
    .replace(/\s+to\s+/g, '-')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\s+/g, '');
  if (!normalized) return [];

  const known: Record<string, GradeLevel[]> = {
    'k-2': ['k-2'],
    '3-5': ['3-5'],
    '6-8': ['6-8'],
    '9-12': ['9-12'],
    'k-5': ['k-2', '3-5'],
    'k-6': ['k-2', '3-5', '6-8'],
    'k-8': ['k-2', '3-5', '6-8'],
    'k-12': ['k-2', '3-5', '6-8', '9-12'],
    'pre-k': ['k-2'],
    prek: ['k-2'],
    'pre-k-2': ['k-2'],
    '6-12': ['6-8', '9-12'],
    '7-12': ['6-8', '9-12'],
  };
  if (Object.hasOwn(known, normalized)) return known[normalized];

  const match = normalized.match(/^(?:k|pre-?k|(\d+))-(\d+)$/);
  if (match) {
    const low = match[1] ? parseInt(match[1], 10) : 0;
    const high = parseInt(match[2], 10);
    const buckets: GradeLevel[] = [];
    if (low <= 2) buckets.push('k-2');
    if (low <= 5 && high >= 3) buckets.push('3-5');
    if (low <= 8 && high >= 6) buckets.push('6-8');
    if (high >= 9) buckets.push('9-12');
    return buckets;
  }

  return [];
}

function gradesFromType(type: BuildingType): GradeLevel[] {
  switch (type) {
    case 'elementary':
      return ['k-2', '3-5'];
    case 'middle':
      return ['6-8'];
    case 'high':
      return ['9-12'];
    default:
      return ['k-2', '3-5', '6-8', '9-12'];
  }
}

export function buildingRecordToBuilding(record: BuildingRecord): Building {
  const parsed = parseGradeLevels(record.grades);
  const gradeLevels = parsed.length > 0 ? parsed : gradesFromType(record.type);
  return {
    id: record.id,
    name: record.name,
    gradeLevels,
    gradeLabel: record.grades || gradeLabelFromType(record.type),
    supportsLunchCount: record.type === 'elementary',
  };
}

export function gradeLabelFromType(type: BuildingType): string {
  switch (type) {
    case 'elementary':
      return 'K-5';
    case 'middle':
      return '6-8';
    case 'high':
      return '9-12';
    default:
      return 'K-12';
  }
}
