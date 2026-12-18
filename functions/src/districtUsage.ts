import * as admin from './firebaseAdmin';
import {
  LOOKUP_FAILED,
  resolveCallerOrgId,
  type DistrictCaller,
} from './districtScope';
import { safeErr } from './safeLog';

type Firestore = admin.firestore.Firestore;

/** Where a call with no known district is booked, so the daily totals still add up to the bill. */
export const UNATTRIBUTED_ORG = '_unattributed';

/** List prices in US dollars per million tokens (input, output), checked Dec 11 2026. Tokens are kept too, so a statement can reprice. */
export const AI_LIST_PRICES: Readonly<
  Record<string, { input: number; output: number }>
> = {
  'claude-opus-5-5': { input: 4, output: 20 },
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
  'claude-fable-5-1': { input: 10, output: 50 },
  'gemini-helium': { input: 1.5, output: 7.5 },
  // 3.8 and 3.7 Flash: introductory rate through Dec 31 2026; $1.50 / $7.50 from Jan 1 2027.
  'gemini-3.8-flash': { input: 0.75, output: 3.75 },
  'gemini-3.7-flash': { input: 0.75, output: 3.75 },
  'gemini-2.5-flash': { input: 0.3, output: 2.5 },
  'gemini-2.5-flash-lite': { input: 0.1, output: 0.4 },
};

/** Cloud Text-to-Speech list prices in US dollars per million characters, by voice family; the free monthly allowance is not taken off. */
const TTS_PRICES: readonly { match: RegExp; perMillion: number }[] = [
  { match: /Chirp3?-HD/i, perMillion: 30 },
  { match: /Studio/i, perMillion: 160 },
  { match: /Neural2|Wavenet/i, perMillion: 16 },
  { match: /Standard/i, perMillion: 4 },
];

/** Cost in millionths of a dollar, or null when the model has no list price here yet. */
export function aiCostMicros(
  model: string,
  inputTokens: number,
  outputTokens: number
): number | null {
  const price = AI_LIST_PRICES[model];
  if (!price) return null;
  return Math.round(inputTokens * price.input + outputTokens * price.output);
}

export function ttsCostMicros(voice: string, chars: number): number | null {
  const price = TTS_PRICES.find((p) => p.match.test(voice));
  return price ? Math.round(chars * price.perMillion) : null;
}

export type DistrictUsageEntry =
  | {
      kind: 'ai';
      integration: string;
      model: string;
      inputTokens: number;
      outputTokens: number;
      failed: boolean;
    }
  | { kind: 'tts'; voice: string; chars: number };

const fieldKey = (raw: string): string => raw.replace(/[^a-z0-9-]/gi, '_');

/** The merge payload for one entry: counters under the day's doc, plus a running total. */
export function usageIncrements(
  entry: DistrictUsageEntry,
  inc: (n: number) => unknown
): Record<string, unknown> {
  if (entry.kind === 'ai') {
    const cost = aiCostMicros(
      entry.model,
      entry.inputTokens,
      entry.outputTokens
    );
    return {
      ai: {
        [`${fieldKey(entry.integration)}__${fieldKey(entry.model)}`]: {
          integration: entry.integration,
          model: entry.model,
          calls: inc(1),
          errors: inc(entry.failed ? 1 : 0),
          inputTokens: inc(entry.inputTokens),
          outputTokens: inc(entry.outputTokens),
          costMicros: inc(cost ?? 0),
          unpricedCalls: inc(cost === null ? 1 : 0),
        },
      },
      totalCostMicros: inc(cost ?? 0),
    };
  }
  const cost = ttsCostMicros(entry.voice, entry.chars);
  return {
    tts: {
      [fieldKey(entry.voice)]: {
        voice: entry.voice,
        requests: inc(1),
        chars: inc(entry.chars),
        costMicros: inc(cost ?? 0),
        unpricedRequests: inc(cost === null ? 1 : 0),
      },
    },
    totalCostMicros: inc(cost ?? 0),
  };
}

/** Adds one call to `district_usage/{orgId}/days/{date}__{kind}`; functions write it, no client can read it, and it never throws. */
export async function recordDistrictUsage(
  db: Firestore,
  caller: DistrictCaller,
  entry: DistrictUsageEntry,
  nowMs: number = Date.now()
): Promise<void> {
  try {
    const resolved = await resolveCallerOrgId(db, caller).catch(() => null);
    const orgId =
      resolved && resolved !== LOOKUP_FAILED ? resolved : UNATTRIBUTED_ORG;
    const date = new Date(nowMs).toISOString().slice(0, 10);
    // One doc per day and kind, like ai_call_log, so a burst of calls doesn't queue on a single doc.
    const shard =
      entry.kind === 'ai' ? `ai__${fieldKey(entry.integration)}` : 'tts';
    await db
      .collection('district_usage')
      .doc(orgId)
      .collection('days')
      .doc(`${date}__${shard}`)
      .set(
        {
          orgId,
          date,
          ...usageIncrements(entry, (n) =>
            admin.firestore.FieldValue.increment(n)
          ),
        },
        { merge: true }
      );
  } catch (error) {
    console.warn('[districtUsage] ledger write failed', safeErr(error));
  }
}
