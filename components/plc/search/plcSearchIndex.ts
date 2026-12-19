export type PlcSearchSection = 'assessments' | 'docs' | 'sharedBoards';

export type PlcSearchKind =
  'assessment' | 'quiz' | 'video-activity' | 'doc' | 'note' | 'board';

export interface PlcSearchRecord {
  id: string;
  kind: PlcSearchKind;
  section: PlcSearchSection;
  title: string;
  snippet?: string;
}

export interface PlcSearchResult extends PlcSearchRecord {
  tier: MatchTier;
  matchOffset: number;
  matchedField: 'title' | 'snippet';
}

export interface PlcSearchGroup {
  section: PlcSearchSection;
  results: PlcSearchResult[];
}

export enum MatchTier {
  TitlePrefix = 0,
  TitleSubstring = 1,
  SnippetSubstring = 2,
}

export const PLC_SEARCH_SECTION_ORDER: readonly PlcSearchSection[] = [
  'assessments',
  'docs',
  'sharedBoards',
] as const;

export const PLC_SEARCH_PER_SECTION_LIMIT = 6;

export const PLC_SEARCH_TOTAL_LIMIT = 20;

export const PLC_SEARCH_MIN_QUERY_LENGTH = 2;

function normalize(value: string): string {
  return value.toLowerCase().trim();
}

function matchRecord(
  record: PlcSearchRecord,
  needle: string
): Pick<PlcSearchResult, 'tier' | 'matchOffset' | 'matchedField'> | null {
  const title = normalize(record.title);
  const titleIndex = title.indexOf(needle);
  if (titleIndex === 0) {
    return {
      tier: MatchTier.TitlePrefix,
      matchOffset: 0,
      matchedField: 'title',
    };
  }
  if (titleIndex > 0) {
    return {
      tier: MatchTier.TitleSubstring,
      matchOffset: titleIndex,
      matchedField: 'title',
    };
  }
  if (record.snippet) {
    const snippetIndex = normalize(record.snippet).indexOf(needle);
    if (snippetIndex >= 0) {
      return {
        tier: MatchTier.SnippetSubstring,
        matchOffset: snippetIndex,
        matchedField: 'snippet',
      };
    }
  }
  return null;
}

function compareResults(a: PlcSearchResult, b: PlcSearchResult): number {
  if (a.tier !== b.tier) return a.tier - b.tier;
  if (a.matchOffset !== b.matchOffset) return a.matchOffset - b.matchOffset;
  const byTitle = a.title.localeCompare(b.title);
  if (byTitle !== 0) return byTitle;
  return a.id.localeCompare(b.id);
}

export function searchPlcRecords(
  records: readonly PlcSearchRecord[],
  rawQuery: string
): PlcSearchGroup[] {
  const needle = normalize(rawQuery);
  if (needle.length < PLC_SEARCH_MIN_QUERY_LENGTH) return [];

  const hits: PlcSearchResult[] = [];
  for (const record of records) {
    const match = matchRecord(record, needle);
    if (match) hits.push({ ...record, ...match });
  }
  hits.sort(compareResults);

  const groups: PlcSearchGroup[] = [];
  let total = 0;
  for (const section of PLC_SEARCH_SECTION_ORDER) {
    if (total >= PLC_SEARCH_TOTAL_LIMIT) break;
    const sectionHits: PlcSearchResult[] = [];
    for (const hit of hits) {
      if (hit.section !== section) continue;
      if (sectionHits.length >= PLC_SEARCH_PER_SECTION_LIMIT) break;
      if (total >= PLC_SEARCH_TOTAL_LIMIT) break;
      sectionHits.push(hit);
      total += 1;
    }
    if (sectionHits.length > 0) groups.push({ section, results: sectionHits });
  }
  return groups;
}

export function flattenSearchGroups(
  groups: readonly PlcSearchGroup[]
): PlcSearchResult[] {
  return groups.flatMap((group) => group.results);
}
