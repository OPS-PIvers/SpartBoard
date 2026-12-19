import nucleiData from '@/scripts/spikes/stress-detection/nuclei.json';

const NUCLEUS_TOKENS: readonly string[] = [...nucleiData.nuclei].sort(
  (a, b) => b.length - a.length
);

export type Lang = 'es' | 'de' | 'en';

export const PRIMARY_MARK = 'ˈ';
export const SECONDARY_MARK = 'ˌ';
const ZWJ = '‍';

export interface StressReading {
  syllableCount: number;
  primary: number[];
}

export function parseEspeak(ipa: string): StressReading {
  const s = ipa.replaceAll(ZWJ, '');
  const primary: number[] = [];
  let i = 0;
  let n = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === PRIMARY_MARK) {
      primary.push(n + 1);
      i += 1;
      continue;
    }
    if (c === SECONDARY_MARK) {
      i += 1;
      continue;
    }
    const tok = NUCLEUS_TOKENS.find((t) => s.startsWith(t, i));
    if (tok) {
      n += 1;
      i += tok.length;
    } else {
      i += 1;
    }
  }
  return { syllableCount: n, primary: primary.filter((p) => p <= n) };
}

export type ReferenceSource =
  | 'espeak'
  | 'espeak+crosscheck'
  | 'disagreement'
  | 'multi-mark'
  | 'unrenderable'
  | 'teacher';

export const UNRENDERABLE_MARK = '?';

export interface StressReference {
  accepted: number[];
  syllableCount: number | null;
  flagged: boolean;
  confirmed: boolean;
  source: ReferenceSource;
}

export interface DeriveInput {
  lang: Lang;
  espeakIpa: string;
  crossCheck?: StressReading;
}

export function deriveReference(input: DeriveInput): StressReference {
  const { lang, espeakIpa, crossCheck } = input;
  const esp = parseEspeak(espeakIpa);
  const base = { syllableCount: esp.syllableCount, confirmed: false };

  if (espeakIpa.includes(UNRENDERABLE_MARK)) {
    return {
      ...base,
      syllableCount: null, // UNKNOWN — see the field doc. Not 0, not the survivors.
      accepted: [],
      flagged: true,
      source: 'unrenderable',
    };
  }

  if (esp.syllableCount <= 1) {
    return {
      ...base,
      accepted: esp.syllableCount === 1 ? [1] : [],
      flagged: false,
      source: 'espeak',
    };
  }

  if (esp.primary.length > 1) {
    return {
      ...base,
      accepted: dedupe(esp.primary),
      flagged: lang !== 'es',
      source: 'multi-mark',
    };
  }

  if (esp.primary.length === 0) {
    return { ...base, accepted: [], flagged: false, source: 'espeak' };
  }

  const espPrimary = esp.primary[0];

  if (!crossCheck) {
    return {
      ...base,
      accepted: [espPrimary],
      flagged: false,
      source: 'espeak',
    };
  }

  if (crossCheck.syllableCount !== esp.syllableCount) {
    return {
      ...base,
      accepted: [espPrimary],
      flagged: false,
      source: 'espeak',
    };
  }

  const cc = dedupe(crossCheck.primary).filter(
    (i) => i >= 1 && i <= esp.syllableCount
  );
  if (cc.length === 0) {
    return {
      ...base,
      accepted: [espPrimary],
      flagged: false,
      source: 'espeak',
    };
  }

  if (cc.length === 1 && cc[0] === espPrimary) {
    return {
      ...base,
      accepted: [espPrimary],
      flagged: false,
      source: 'espeak+crosscheck',
    };
  }

  return {
    ...base,
    accepted: dedupe([espPrimary, ...cc]),
    flagged: true,
    source: 'disagreement',
  };
}

export function effectiveAccepted(ref: StressReference): number[] {
  if (ref.flagged && !ref.confirmed) return [];
  return ref.accepted;
}

export function needsAuthoringPrompt(ref: StressReference): boolean {
  return ref.flagged && !ref.confirmed;
}

export function confirmReference(
  ref: StressReference,
  chosen: number[],
  syllableCount?: number
): StressReference {
  if (ref.syllableCount !== null && syllableCount !== undefined) {
    throw new RangeError(
      `syllableCount may only be supplied when the stored count is unknown; ` +
        `this reference already has ${ref.syllableCount}`
    );
  }
  const count = ref.syllableCount ?? syllableCount;
  if (count === undefined) {
    throw new RangeError(
      'this reference has an unknown syllable count (espeak could not render the word); ' +
        'pass the true count as the third argument to confirm it'
    );
  }
  const accepted = dedupe(chosen);
  if (accepted.length === 0) {
    throw new RangeError(
      'a stress confirmation must name at least one accepted syllable index'
    );
  }
  if (accepted.some((i) => i < 1 || i > count)) {
    throw new RangeError(
      `stress index out of range: got ${JSON.stringify(chosen)} for a ${count}-syllable word`
    );
  }
  return {
    ...ref,
    syllableCount: count,
    accepted,
    flagged: false,
    confirmed: true,
    source: 'teacher',
  };
}

export function scoreStress(
  ref: StressReference,
  detected: number | null
): number | null {
  const accepted = effectiveAccepted(ref);
  if (detected === null || accepted.length === 0) return null;
  return accepted.includes(detected) ? 100 : 0;
}

function dedupe(xs: number[]): number[] {
  return [...new Set(xs)].sort((a, b) => a - b);
}
