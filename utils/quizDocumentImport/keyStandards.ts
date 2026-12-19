import type { StandardBenchmark } from '@/types';
import {
  indexByCode,
  resolveStandardCode,
  type TeachingProfile,
} from '@/utils/standardsInText';

export { normalizeStandardCode } from '@/utils/standardsInText';

export interface StandardMatch {
  matched: StandardBenchmark[];
  unmatched: string[];
}

export function matchStandardCodes(
  codes: readonly string[],
  benchmarks: readonly StandardBenchmark[],
  profile?: TeachingProfile
): StandardMatch {
  const byCode = indexByCode(benchmarks);
  const matched: StandardBenchmark[] = [];
  const unmatched: string[] = [];
  for (const code of codes) {
    const hit = resolveStandardCode(code, byCode, profile);
    if (hit) {
      if (!matched.includes(hit)) matched.push(hit);
    } else unmatched.push(code);
  }
  return { matched, unmatched };
}
