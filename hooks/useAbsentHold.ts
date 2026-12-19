import { useCallback, useEffect, useRef, useState } from 'react';
import type { PeriodAccessSessionFields } from '@/types';
import { untilNotAbsent } from '@/utils/absentHold';
import { isMarkedAbsent } from '@/utils/periodAccess';
import { getServerNow } from '@/utils/serverTime';

export function useAbsentHold(collection: string): {
  markedAbsent: { title: string } | null;
  waitWhileAbsent: (
    session: PeriodAccessSessionFields,
    sessionId: string,
    uid: string,
    title: string
  ) => Promise<boolean>;
} {
  const [markedAbsent, setMarkedAbsent] = useState<{ title: string } | null>(
    null
  );
  const stopRef = useRef<(() => void) | null>(null);
  useEffect(() => () => stopRef.current?.(), []);
  const waitWhileAbsent = useCallback(
    async (
      session: PeriodAccessSessionFields,
      sessionId: string,
      uid: string,
      title: string
    ) => {
      if (!isMarkedAbsent(session, uid, getServerNow())) return false;
      stopRef.current?.();
      const wait = untilNotAbsent(collection, sessionId, uid);
      stopRef.current = wait.stop;
      setMarkedAbsent({ title });
      try {
        await wait.done;
      } finally {
        stopRef.current = null;
        setMarkedAbsent(null);
      }
      return true;
    },
    [collection]
  );
  return { markedAbsent, waitWhileAbsent };
}
