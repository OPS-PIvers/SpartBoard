import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import {
  monthlySpeechToTextUsageDocId,
  speechToTextUsageShardIds,
} from '@/config/speechToText';
import type { SpeechToTextUsage } from '@/types';

const num = (v: unknown): number => (typeof v === 'number' ? v : 0);

// setTimeout overflows past ~24.8 days, so long waits re-arm.
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

const NONE: Required<SpeechToTextUsage> = {
  seconds: 0,
  clips: 0,
  tidyCalls: 0,
};

/** This month's paid Speech to text use across the district; null until read, or when a shard can't be read. */
export const useSpeechToTextMonthlyUsage =
  (): Required<SpeechToTextUsage> | null => {
    const [usage, setUsage] = useState<Required<SpeechToTextUsage> | null>(
      isAuthBypass ? NONE : null
    );

    const [docId, setDocId] = useState(() => monthlySpeechToTextUsageDocId());

    useEffect(() => {
      if (isAuthBypass) return;
      let timer: ReturnType<typeof setTimeout>;
      const arm = () => {
        const now = new Date();
        const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
        const delay = Math.min(next - now.getTime() + 1000, MAX_TIMEOUT_MS);
        timer = setTimeout(() => {
          setDocId(monthlySpeechToTextUsageDocId());
          arm();
        }, delay);
      };
      arm();
      return () => clearTimeout(timer);
    }, []);

    useEffect(() => {
      if (isAuthBypass) return;
      // The month is split across shard docs; the total is their sum.
      const ids = speechToTextUsageShardIds(docId);
      const parts = new Map<string, Required<SpeechToTextUsage>>();
      let failed = false;
      const publish = () => {
        if (failed || parts.size < ids.length) return;
        const total = { ...NONE };
        for (const part of parts.values()) {
          total.seconds += part.seconds;
          total.clips += part.clips;
          total.tidyCalls += part.tidyCalls;
        }
        setUsage(total);
      };
      const stops = ids.map((id) =>
        onSnapshot(
          doc(db, 'ai_usage', id),
          (snap) => {
            const d = snap.data() ?? {};
            parts.set(id, {
              seconds: num(d.seconds),
              clips: num(d.clips),
              tidyCalls: num(d.tidyCalls),
            });
            publish();
          },
          // A shard that can't be read hides the figure rather than showing a low total.
          () => {
            failed = true;
            setUsage(null);
          }
        )
      );
      return () => stops.forEach((stop) => stop());
    }, [docId]);

    return usage;
  };
