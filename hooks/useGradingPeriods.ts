import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { logError } from '@/utils/logError';
import { GRADEBOOK_COLLECTIONS } from '@/functions/src/shared/gradebookCore';
import {
  parsePeriodSet,
  type GradingPeriodSet,
} from '@/utils/gradebook/gradingPeriods';

export function useGradingPeriodSets(enabled = true): {
  sets: GradingPeriodSet[];
  loading: boolean;
} {
  const { orgId, user } = useAuth();
  const live = enabled && !isAuthBypass && !!user && !!orgId;
  const [state, setState] = useState<{
    orgId: string | null;
    sets: GradingPeriodSet[];
  }>({ orgId: null, sets: [] });

  useEffect(() => {
    if (!live || !orgId) return;
    return onSnapshot(
      query(
        collection(db, GRADEBOOK_COLLECTIONS.periodSets),
        where('orgId', '==', orgId)
      ),
      (snap) =>
        setState({
          orgId,
          sets: snap.docs
            .map((d) => parsePeriodSet(d.id, d.data()))
            .sort((a, b) => a.name.localeCompare(b.name)),
        }),
      (err) => {
        logError('useGradingPeriodSets', err);
        setState({ orgId, sets: [] });
      }
    );
  }, [live, orgId]);

  const current = live && state.orgId === orgId;
  return { sets: current ? state.sets : [], loading: live && !current };
}
