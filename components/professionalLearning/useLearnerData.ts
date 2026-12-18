import { useContext, useEffect, useMemo, useState } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import { logError } from '@/utils/logError';
import type { BuildingType } from '@/types/organization';
import type { LearningModule } from '@/config/professionalLearningModules';
import type { LearningPath } from '@/config/professionalLearningPaths';
import {
  assignmentReaches,
  type LearnerFacts,
  type LearningAssignment,
  type LearningProgress,
} from '@/config/professionalLearningDelivery';
import type { LearningRecord } from '@/config/professionalLearningRecords';
import type { LicensureProfile } from '@/config/professionalLearningLicensure';
import { watchMyLicensure } from './data/licensure';
import {
  watchAssignmentsFor,
  watchMyMember,
  watchMyProgress,
  watchMyRecords,
  watchPublishedModules,
} from './data/learningDelivery';

export interface LearnerData {
  facts: LearnerFacts | null;
  /** Published modules by id. */
  modules: Map<string, LearningModule> | null;
  /** Published paths by id. */
  paths: Map<string, LearningPath> | null;
  /** The assignments that reach the signed-in person. */
  mine: LearningAssignment[] | null;
  progress: Map<string, LearningProgress> | null;
  /** The signed-in person's completion records. */
  records: LearningRecord[] | null;
  /** The private licensure profile (L19); null when none, undefined while loading. */
  licensure?: LicensureProfile | null;
  error: boolean;
}

interface Loaded<T> {
  key: string;
  value: T;
}

/** Published modules, the signed-in person's assignments and their progress. */
export function useLearnerData(): LearnerData {
  const auth = useContext(AuthContext);
  const email = auth?.user?.email?.toLowerCase() ?? '';
  const uid = auth?.user?.uid ?? '';
  const orgId = auth?.orgId ?? null;
  const orgBuildings = auth?.orgBuildings;
  const [error, setError] = useState(false);
  const [pool, setPool] = useState<{
    modules: Map<string, LearningModule>;
    paths: Map<string, LearningPath>;
  } | null>(null);
  const [assignments, setAssignments] = useState<LearningAssignment[] | null>(
    null
  );
  const [progress, setProgress] = useState<Loaded<
    Map<string, LearningProgress>
  > | null>(null);
  const [records, setRecords] = useState<Loaded<LearningRecord[]> | null>(null);
  const [licensure, setLicensure] =
    useState<Loaded<LicensureProfile | null> | null>(null);
  const [member, setMember] = useState<Loaded<{
    positionId: string;
    buildingIds: string[];
  }> | null>(null);

  useEffect(() => {
    const fail = (where: string) => (err: unknown) => {
      logError(`ProfessionalLearning ${where}`, err);
      setError(true);
    };
    const stopModules = watchPublishedModules(
      (list) =>
        setPool({
          modules: new Map(list.modules.map((m) => [m.id, m])),
          paths: new Map(list.paths.map((p) => [p.id, p])),
        }),
      fail('published modules')
    );
    return () => {
      stopModules();
    };
  }, []);

  useEffect(() => {
    if (!email) return;
    return watchAssignmentsFor(email, setAssignments, (err) => {
      logError('ProfessionalLearning assignments', err);
      setError(true);
    });
  }, [email]);

  useEffect(() => {
    if (!email) return;
    return watchMyProgress(
      email,
      (value) => setProgress({ key: email, value }),
      (err) => {
        logError('ProfessionalLearning progress', err);
        setError(true);
      }
    );
  }, [email]);

  useEffect(() => {
    if (!email) return;
    return watchMyRecords(
      email,
      (value) => setRecords({ key: email, value }),
      (err) => {
        logError('ProfessionalLearning records', err);
        setError(true);
      }
    );
  }, [email]);

  useEffect(() => {
    if (!uid) return;
    return watchMyLicensure(
      uid,
      (value) => setLicensure({ key: uid, value }),
      (err) => {
        // An unreadable profile reads as none; it never blocks the page.
        logError('ProfessionalLearning licensure', err);
        setLicensure({ key: uid, value: null });
      }
    );
  }, [uid]);

  const memberKey = orgId && email ? `${orgId}:${email}` : '';
  useEffect(() => {
    if (!orgId || !email) return;
    const key = `${orgId}:${email}`;
    return watchMyMember(
      orgId,
      email,
      (value) => setMember({ key, value }),
      (err) => {
        // No member record reads as no position and no building.
        logError('ProfessionalLearning member', err);
        setMember({ key, value: { positionId: '', buildingIds: [] } });
      }
    );
  }, [orgId, email]);

  const memberValue = member && member.key === memberKey ? member.value : null;
  const facts = useMemo<LearnerFacts | null>(() => {
    if (!email) return null;
    if (orgId && !memberValue) return null;
    const buildingIds = memberValue?.buildingIds ?? [];
    const levels = new Set<BuildingType>(
      (orgBuildings ?? [])
        .filter((b) => buildingIds.includes(b.id))
        .map((b) => b.type)
    );
    return {
      email,
      positionId: memberValue?.positionId ?? '',
      buildingIds,
      buildingLevels: [...levels],
    };
  }, [email, orgId, memberValue, orgBuildings]);

  const mine = useMemo(
    () =>
      facts && assignments
        ? assignments.filter((a) => assignmentReaches(a, facts))
        : null,
    [facts, assignments]
  );

  return {
    facts,
    modules: pool?.modules ?? null,
    paths: pool?.paths ?? null,
    mine,
    progress: progress && progress.key === email ? progress.value : null,
    records: records && records.key === email ? records.value : null,
    licensure: licensure && licensure.key === uid ? licensure.value : undefined,
    error,
  };
}
