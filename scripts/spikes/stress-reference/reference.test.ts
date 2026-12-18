import { describe, expect, it } from 'vitest';

import nucleiData from '@/scripts/spikes/stress-detection/nuclei.json';
import {
  type Lang,
  type StressReading,
  confirmReference,
  deriveReference,
  effectiveAccepted,
  needsAuthoringPrompt,
  parseEspeak,
  scoreStress,
} from './reference';

const reading = (syllableCount: number, primary: number[]): StressReading => ({
  syllableCount,
  primary,
});

describe('the index space is the model’s, not a human’s', () => {
  it('counts English aɪə as ONE nucleus — lion is one syllable here, two to a teacher', () => {
    expect(parseEspeak('lˈaɪən').syllableCount).toBe(1);
    expect(nucleiData.nuclei).toContain('aɪə');
  });

  it('counts English aɪɚ as ONE nucleus too — a DIFFERENT token from aɪə', () => {
    expect(parseEspeak('tˈaɪɚd').syllableCount).toBe(1);
    expect(nucleiData.nuclei).toContain('aɪɚ');
    expect('aɪə').not.toBe('aɪɚ');
  });

  it('counts a Spanish ue as TWO nuclei — luego is three here, two to a teacher', () => {
    expect(parseEspeak('luˈeɣo').syllableCount).toBe(3);
    expect(parseEspeak('pɾuˈeβa').syllableCount).toBe(3);
  });

  it('counts the vowel-less German nucleus n̩ that “count the vowels” drops', () => {
    const r = parseEspeak('ˈvaːɡn̩');
    expect(r.syllableCount).toBe(2);
    expect(r.primary).toEqual([1]);
  });

  it('discards the secondary mark entirely (S1) rather than recording it', () => {
    const r = parseEspeak('ˌinmeðjˈatamˈente');
    expect(r.syllableCount).toBe(6);
    expect(r.primary).toEqual([3, 5]);
    expect(JSON.stringify(r)).not.toContain('ˌ');
  });

  it('strips the ZWJ espeak writes inside diphthongs', () => {
    expect(parseEspeak('a‍ʊtsˈa‍ɪd').syllableCount).toBe(2);
  });
});

describe('R1 — two sources, and disagreement is accepted-plus-flagged', () => {
  it('agreement stores ONE index and does not flag', () => {
    const r = deriveReference({
      lang: 'en',
      espeakIpa: 'wˈiːkɛnd',
      crossCheck: reading(2, [1]),
    });
    expect(r.accepted).toEqual([1]);
    expect(r.flagged).toBe(false);
    expect(r.source).toBe('espeak+crosscheck');
  });

  it('disagreement keeps BOTH readings, so no correct dialect is penalised (#2342)', () => {
    const r = deriveReference({
      lang: 'en',
      espeakIpa: 'ɐdɹˈɛs',
      crossCheck: reading(2, [1, 2]),
    });
    expect(r.accepted).toEqual([1, 2]);
    expect(r.flagged).toBe(true);
    expect(r.source).toBe('disagreement');
  });

  it('flags even when espeak is the one that is wrong — we cannot tell which', () => {
    const r = deriveReference({
      lang: 'en',
      espeakIpa: 'aʊtsˈaɪd',
      crossCheck: reading(2, [1]),
    });
    expect(r.accepted).toEqual([1, 2]);
    expect(r.flagged).toBe(true);
  });

  it('stores number[], never number[][] — the S1 encoding', () => {
    const r = deriveReference({
      lang: 'en',
      espeakIpa: 'ɐdɹˈɛs',
      crossCheck: reading(2, [1, 2]),
    });
    expect(r.accepted.every((x) => typeof x === 'number')).toBe(true);
  });

  it('falls back to espeak when the cross-check supplies no primary index at all', () => {
    const r = deriveReference({
      lang: 'en',
      espeakIpa: 'ɐkɹˈɛdɪt',
      crossCheck: reading(3, []),
    });
    expect(r.syllableCount).toBe(3);
    expect(r.accepted).toEqual([2]);
    expect(r.flagged).toBe(false);
    expect(r.source).toBe('espeak');
  });

  it('does not manufacture a disagreement when the sources disagree on syllable COUNT', () => {
    const r = deriveReference({
      lang: 'en',
      espeakIpa: 'kˈæmɹə',
      crossCheck: reading(3, [1]),
    });
    expect(r.flagged).toBe(false);
    expect(r.accepted).toEqual([1]);
    expect(r.source).toBe('espeak');
  });
});

describe('R2 — the flag has teeth: unconfirmed means unscored', () => {
  const flagged = deriveReference({
    lang: 'en',
    espeakIpa: 'aʊtsˈaɪd',
    crossCheck: reading(2, [1]),
  });

  it('a flagged, unconfirmed reference contributes NOTHING to grading', () => {
    expect(flagged.flagged).toBe(true);
    expect(effectiveAccepted(flagged)).toEqual([]);
  });

  it('degrades rather than scoring zero — the S5 asymmetry, preserved', () => {
    expect(scoreStress(flagged, 1)).toBeNull();
    expect(scoreStress(flagged, 2)).toBeNull();
  });

  it('surfaces the prompt inline on the question, not only in a queue', () => {
    expect(needsAuthoringPrompt(flagged)).toBe(true);
  });

  it('confirming switches stress scoring ON', () => {
    const c = confirmReference(flagged, [1]);
    expect(c.confirmed).toBe(true);
    expect(c.flagged).toBe(false);
    expect(needsAuthoringPrompt(c)).toBe(false);
    expect(scoreStress(c, 1)).toBe(100);
    expect(scoreStress(c, 2)).toBe(0);
  });

  it('a teacher may confirm BOTH readings, keeping the variant protection', () => {
    const c = confirmReference(flagged, [1, 2]);
    expect(scoreStress(c, 1)).toBe(100);
    expect(scoreStress(c, 2)).toBe(100);
  });

  it('rejects an EMPTY confirmation, which would silently unscore forever', () => {
    expect(() => confirmReference(flagged, [])).toThrow(RangeError);
  });

  it('holds the invariant: a confirmed reference always scores something', () => {
    const c = confirmReference(flagged, [1, 2]);
    expect(c.confirmed).toBe(true);
    expect(effectiveAccepted(c).length).toBeGreaterThan(0);
    expect(scoreStress(c, 1)).not.toBeNull();
  });

  it('rejects a confirmation index outside the word', () => {
    expect(() => confirmReference(flagged, [3])).toThrow(RangeError);
    expect(() => confirmReference(flagged, [0])).toThrow(RangeError);
  });

  it('an unflagged reference scores immediately, with no confirmation needed', () => {
    const ok = deriveReference({
      lang: 'en',
      espeakIpa: 'wˈiːkɛnd',
      crossCheck: reading(2, [1]),
    });
    expect(needsAuthoringPrompt(ok)).toBe(false);
    expect(scoreStress(ok, 1)).toBe(100);
  });
});

describe('R1b — an unrenderable espeak symbol yields no reference', () => {
  it('refuses when the syllable count itself is untrustworthy', () => {
    const r = deriveReference({ lang: 'de', espeakIpa: 'dˈ??ç' });
    expect(r.accepted).toEqual([]);
    expect(r.source).toBe('unrenderable');
    expect(scoreStress(r, 1)).toBeNull();
  });

  it('does NOT let a mis-parsed word fall through the monosyllable path', () => {
    const r = deriveReference({ lang: 'de', espeakIpa: 'ɡəbˈ??t' });
    expect(r.accepted).not.toEqual([1]);
    expect(r.accepted).toEqual([]);
  });

  it('flags rather than silently degrading, so a teacher can see it', () => {
    const r = deriveReference({ lang: 'de', espeakIpa: 'ɡəbˈ??tstɑːk' });
    expect(r.flagged).toBe(true);
    expect(needsAuthoringPrompt(r)).toBe(true);
    expect(effectiveAccepted(r)).toEqual([]);
  });

  it('reports the syllable count as UNKNOWN, not as the surviving nuclei', () => {
    expect(
      deriveReference({ lang: 'de', espeakIpa: 'dˈ??ç' }).syllableCount
    ).toBeNull();
    expect(
      deriveReference({ lang: 'de', espeakIpa: 'ɡəbˈ??t' }).syllableCount
    ).toBeNull();
  });

  it('refuses to be confirmed without the true count supplied from outside', () => {
    const r = deriveReference({ lang: 'de', espeakIpa: 'ɡəbˈ??t' });
    expect(() => confirmReference(r, [2])).toThrow(RangeError);
  });

  it('lets a teacher rescue the word by supplying the count', () => {
    const r = deriveReference({ lang: 'de', espeakIpa: 'ɡəbˈ??t' });
    const c = confirmReference(r, [2], 2);
    expect(c.confirmed).toBe(true);
    expect(c.syllableCount).toBe(2);
    expect(scoreStress(c, 2)).toBe(100);
    expect(scoreStress(c, 1)).toBe(0);
  });

  it('still bounds-checks against the supplied count', () => {
    const r = deriveReference({ lang: 'de', espeakIpa: 'ɡəbˈ??t' });
    expect(() => confirmReference(r, [3], 2)).toThrow(RangeError);
  });

  it('refuses to override a count that is already KNOWN', () => {
    const r = deriveReference({ lang: 'en', espeakIpa: 'kˈæmɹə' });
    expect(r.syllableCount).toBe(2);
    expect(() => confirmReference(r, [1], 3)).toThrow(RangeError);
    expect(() => confirmReference(r, [1], 2)).toThrow(RangeError);
    expect(confirmReference(r, [1]).syllableCount).toBe(2);
  });
});

describe('no derived reference may contain an out-of-range index', () => {
  it('drops a dangling primary mark rather than emitting index n+1', () => {
    expect(parseEspeak('bɛtɚˈ')).toEqual({ syllableCount: 2, primary: [] });
    expect(parseEspeak('bˈɛtɚˈ')).toEqual({ syllableCount: 2, primary: [1] });
  });

  it('drops an out-of-range CROSS-CHECK index instead of storing it', () => {
    const r = deriveReference({
      lang: 'en',
      espeakIpa: 'ɐdɹˈɛs',
      crossCheck: reading(2, [3]),
    });
    expect(r.accepted).toEqual([2]);
    expect(r.accepted).not.toContain(3);
  });

  it('treats a wholly out-of-range cross-check as no opinion, not disagreement', () => {
    const r = deriveReference({
      lang: 'en',
      espeakIpa: 'ɐdɹˈɛs',
      crossCheck: reading(2, [3]),
    });
    expect(r.flagged).toBe(false);
    expect(r.source).toBe('espeak');
  });

  it('holds across every fixture in this suite', () => {
    const fixtures: Array<[Lang, string]> = [
      ['en', 'wˈiːkɛnd'],
      ['en', 'ɐdɹˈɛs'],
      ['en', 'aʊtsˈaɪd'],
      ['en', 'kˈæmɹə'],
      ['en', 'dʒˈeɪpˈɛɡ'],
      ['en', 'lˈaɪən'],
      ['en', 'ɐkɹˈɛdɪt'],
      ['es', 'rˈapiðamˈente'],
      ['es', 'tɾaβˈaxo'],
      ['es', 'ˌinmeðjˈatamˈente'],
      ['de', 'ˈvaːɡn̩'],
      ['de', 'fɪlˈaɪçt'],
      ['de', 'dˈ??ç'],
    ];
    const crossChecks: Array<StressReading | undefined> = [
      undefined,
      reading(1, [1]),
      reading(2, [1]),
      reading(2, [2]),
      reading(2, []),
      reading(2, [3]),
      reading(3, [9]),
    ];
    for (const [lang, ipa] of fixtures) {
      for (const crossCheck of crossChecks) {
        const rr = deriveReference({ lang, espeakIpa: ipa, crossCheck });
        if (rr.syllableCount === null) {
          expect(rr.accepted).toEqual([]);
          continue;
        }
        for (const i of rr.accepted) {
          expect(i).toBeGreaterThanOrEqual(1);
          expect(i).toBeLessThanOrEqual(rr.syllableCount);
        }
      }
      const r = deriveReference({ lang, espeakIpa: ipa });
      if (r.syllableCount === null) {
        expect(r.accepted).toEqual([]);
        continue;
      }
      for (const i of r.accepted) {
        expect(i).toBeGreaterThanOrEqual(1);
        expect(i).toBeLessThanOrEqual(r.syllableCount);
      }
    }
  });
});

describe('R3 — Spanish cross-checks against its orthography, not a lexicon', () => {
  it('agrees with espeak on ordinary vocabulary and stores one index', () => {
    const r = deriveReference({
      lang: 'es',
      espeakIpa: 'tɾaβˈaxo',
      crossCheck: reading(3, [2]),
    });
    expect(r.accepted).toEqual([2]);
    expect(r.flagged).toBe(false);
  });

  it('flags a genuine Spanish disagreement so a teacher settles it', () => {
    const r = deriveReference({
      lang: 'es',
      espeakIpa: 'roβˈots',
      crossCheck: reading(2, [1]),
    });
    expect(r.flagged).toBe(true);
    expect(effectiveAccepted(r)).toEqual([]);
  });
});

describe('R4 — German has one source, and says so', () => {
  it('never flags, because there is nothing to disagree with', () => {
    const r = deriveReference({ lang: 'de', espeakIpa: 'ɡˈeːbən' });
    expect(r.accepted).toEqual([1]);
    expect(r.flagged).toBe(false);
    expect(r.source).toBe('espeak');
    expect(scoreStress(r, 1)).toBe(100);
  });

  it('scores German immediately — no confirmation gate on the common path', () => {
    const r = deriveReference({ lang: 'de', espeakIpa: 'fɪlˈaɪçt' });
    expect(r.accepted).toEqual([2]);
    expect(needsAuthoringPrompt(r)).toBe(false);
  });

  it('is NOT special-cased: a German cross-check, if one ever exists, is used', () => {
    const r = deriveReference({
      lang: 'de',
      espeakIpa: 'fɪlˈaɪçt',
      crossCheck: reading(2, [1]),
    });
    expect(r.accepted).toEqual([1, 2]);
    expect(r.flagged).toBe(true);
    expect(r.source).toBe('disagreement');
  });

  it('flags nothing today, because nothing is ever passed', () => {
    const r = deriveReference({ lang: 'de', espeakIpa: 'fɪlˈaɪçt' });
    expect(r.flagged).toBe(false);
    expect(needsAuthoringPrompt(r)).toBe(false);
  });

  it('a teacher can still override a German reference by hand', () => {
    const r = confirmReference(
      deriveReference({ lang: 'de', espeakIpa: 'ɡˈeːbən' }),
      [1]
    );
    expect(r.source).toBe('teacher');
    expect(r.confirmed).toBe(true);
  });
});

describe('R5 — two primary marks from ONE source, handled per language', () => {
  it('Spanish -mente adverbs accept both marks, silently', () => {
    const r = deriveReference({ lang: 'es', espeakIpa: 'rˈapiðamˈente' });
    expect(r.accepted).toEqual([1, 4]);
    expect(r.flagged).toBe(false);
    expect(r.source).toBe('multi-mark');
    expect(scoreStress(r, 1)).toBe(100);
    expect(scoreStress(r, 4)).toBe(100);
    expect(scoreStress(r, 2)).toBe(0);
  });

  it('English multi-mark words flag, because they are mishandled initialisms', () => {
    const r = deriveReference({ lang: 'en', espeakIpa: 'dʒˈeɪpˈɛɡ' });
    expect(r.flagged).toBe(true);
    expect(effectiveAccepted(r)).toEqual([]);
  });

  it('German multi-mark words flag too', () => {
    const r = deriveReference({ lang: 'de', espeakIpa: 'ˌɛmtsˈeːkˈɛɪ' });
    expect(r.flagged).toBe(true);
  });

  it('the es exception is exactly the multi-mark case, not a blanket es rule', () => {
    const single = deriveReference({
      lang: 'es',
      espeakIpa: 'roβˈots',
      crossCheck: reading(2, [1]),
    });
    expect(single.flagged).toBe(true);
  });
});

describe('edges that would otherwise fail silently', () => {
  it('a monosyllable stores [1] and asserts nothing', () => {
    const r = deriveReference({ lang: 'en', espeakIpa: 'kˈæt' });
    expect(r.syllableCount).toBe(1);
    expect(r.accepted).toEqual([1]);
    expect(r.flagged).toBe(false);
  });

  it('a word with no primary mark degrades rather than defaulting to syllable 1', () => {
    const r = deriveReference({ lang: 'en', espeakIpa: 'kətəm' });
    expect(r.accepted).toEqual([]);
    expect(scoreStress(r, 1)).toBeNull();
  });

  it('degrades even when a cross-check HAS a reading — deliberately', () => {
    const r = deriveReference({
      lang: 'en',
      espeakIpa: 'kətəm',
      crossCheck: reading(2, [2]),
    });
    expect(r.accepted).toEqual([]);
    expect(r.source).toBe('espeak');
    expect(scoreStress(r, 2)).toBeNull();
  });

  it('a null detection degrades even against a confirmed reference (S5)', () => {
    const ok = deriveReference({
      lang: 'en',
      espeakIpa: 'wˈiːkɛnd',
      crossCheck: reading(2, [1]),
    });
    expect(scoreStress(ok, null)).toBeNull();
  });

  it('accepted indices are deduped and ordered, so equality is stable', () => {
    const r = deriveReference({
      lang: 'en',
      espeakIpa: 'ɐdɹˈɛs',
      crossCheck: reading(2, [2, 1, 2]),
    });
    expect(r.accepted).toEqual([1, 2]);
  });

  it('every language reaches a decision without throwing', () => {
    const langs: Lang[] = ['es', 'de', 'en'];
    for (const lang of langs) {
      expect(() =>
        deriveReference({ lang, espeakIpa: 'tɾaβˈaxo' })
      ).not.toThrow();
    }
  });
});
