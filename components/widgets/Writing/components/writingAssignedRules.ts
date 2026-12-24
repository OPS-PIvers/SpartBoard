import { useContext, useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { WritingAssignmentSession } from '@/types';
import { logError } from '@/utils/logError';
import {
  WritingAssignedFixture,
  type WritingGradingField,
} from './writingAssignedFixture';

export type SessionRules = Pick<
  WritingAssignmentSession,
  | 'grading'
  | 'allowPaste'
  | 'spellCheck'
  | 'recordingNotice'
  | 'studentCanViewRecord'
  | 'timeLimitMinutes'
  | 'tabWarningsEnabled'
  | 'focusLevel'
  | 'blockPrint'
>;

const sessionCache = new Map<string, Promise<SessionRules | null>>();

function readSession(id: string): Promise<SessionRules | null> {
  let pending = sessionCache.get(id);
  if (!pending) {
    pending = getDoc(doc(db, 'writing_assignment_sessions', id))
      .then((snap) => {
        const data = snap.data() as SessionRules | undefined;
        return data?.grading ? data : null;
      })
      .catch((err: unknown) => {
        logError('WritingAssignedTab.grading', err, { sessionId: id });
        return null;
      })
      .then((g) => {
        if (!g) sessionCache.delete(id);
        return g;
      });
    sessionCache.set(id, pending);
  }
  return pending;
}

export function useGrading(ids: readonly string[]) {
  const fixture = useContext(WritingAssignedFixture);
  const key = fixture ? '' : ids.join('|');
  const [byId, setById] = useState<Record<string, WritingGradingField | null>>(
    {}
  );
  useEffect(() => {
    if (!key) return undefined;
    let cancelled = false;
    for (const id of key.split('|'))
      void readSession(id).then((g) => {
        if (!cancelled)
          setById((prev) => ({
            ...prev,
            [id]: g ? { grading: g.grading } : null,
          }));
      });
    return () => {
      cancelled = true;
    };
  }, [key]);
  return fixture?.grading ?? byId;
}

export function useSessionRules(id: string | null): SessionRules | null {
  const fixture = useContext(WritingAssignedFixture);
  const key = fixture ? null : id;
  const [got, setGot] = useState<{ id: string; rules: SessionRules } | null>(
    null
  );
  useEffect(() => {
    if (!key) return undefined;
    let cancelled = false;
    void readSession(key).then((rules) => {
      if (!cancelled && rules) setGot({ id: key, rules });
    });
    return () => {
      cancelled = true;
    };
  }, [key]);
  return got && got.id === key ? got.rules : null;
}
