import { useMemo } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import {
  PLC_DELETE_FIELD,
  setPlcContentDoc,
  updatePlcContentDoc,
} from '@/utils/plcContentWrites';
import type { PlcRubricEntry, Rubric } from '@/types';
import { parseRubricCriteria, parseRubricScoring } from '@/utils/rubricParse';
import {
  isLivePlcLibraryEntry,
  usePlcLibraryEntries,
  type PlcLibrarySpec,
} from '@/hooks/usePlcLibraryEntries';

const PLCS_COLLECTION = 'plcs';
const RUBRICS_SUBCOLLECTION = 'rubrics';

export interface ShareRubricWithPlcInput {
  rubric: Rubric;
  sharedByName: string;
  sharedByEmail: string;
  update?: boolean;
}

export type ShareRubricOutcome =
  'created' | 'restored' | 'already-shared' | 'updated';

interface UsePlcRubricsResult {
  rubrics: PlcRubricEntry[];
  loading: boolean;
  error: Error | null;
  shareRubricWithPlc: (
    input: ShareRubricWithPlcInput
  ) => Promise<ShareRubricOutcome>;
  unshareRubricFromPlc: (rubricId: string) => Promise<void>;
  restoreRubricInPlc: (rubricId: string) => Promise<void>;
}

export function parsePlcRubricEntry(
  id: string,
  data: Record<string, unknown>
): PlcRubricEntry | null {
  const criteria = parseRubricCriteria(data.criteria);
  if (
    typeof data.title !== 'string' ||
    !criteria ||
    typeof data.sharedBy !== 'string' ||
    typeof data.sharedAt !== 'number' ||
    typeof data.createdAt !== 'number' ||
    typeof data.updatedAt !== 'number'
  ) {
    return null;
  }
  const entry: PlcRubricEntry = {
    id,
    title: data.title,
    criteria,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
    sharedBy: data.sharedBy,
    sharedByEmail:
      typeof data.sharedByEmail === 'string' ? data.sharedByEmail : '',
    sharedByName:
      typeof data.sharedByName === 'string' ? data.sharedByName : '',
    sharedAt: data.sharedAt,
  };
  if (typeof data.description === 'string')
    entry.description = data.description;
  Object.assign(entry, parseRubricScoring(data));
  if (typeof data.deletedAt === 'number') {
    entry.deletedAt = data.deletedAt;
  } else if (data.deletedAt === null) {
    entry.deletedAt = null;
  }
  return entry;
}

export function toPortableRubric(entry: PlcRubricEntry): Rubric {
  const rubric: Rubric = {
    id: entry.id,
    title: entry.title,
    criteria: entry.criteria,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  };
  if (entry.description !== undefined) rubric.description = entry.description;
  if (entry.totalPoints !== undefined) rubric.totalPoints = entry.totalPoints;
  if (entry.scale !== undefined) rubric.scale = entry.scale;
  return rubric;
}

const RUBRIC_LIBRARY: PlcLibrarySpec<
  PlcRubricEntry,
  ShareRubricWithPlcInput,
  ShareRubricOutcome
> = {
  kind: 'rubric',
  subcollection: RUBRICS_SUBCOLLECTION,
  parse: parsePlcRubricEntry,
  keep: isLivePlcLibraryEntry,
  orderByUpdatedAt: true,
  share: writePlcRubricEntry,
};

export const usePlcRubrics = (plcId: string | null): UsePlcRubricsResult => {
  const { entries, loading, error, share, unshare, restore } =
    usePlcLibraryEntries(plcId, RUBRIC_LIBRARY);
  return useMemo(
    () => ({
      rubrics: entries,
      loading,
      error,
      shareRubricWithPlc: share,
      unshareRubricFromPlc: unshare,
      restoreRubricInPlc: restore,
    }),
    [entries, loading, error, share, unshare, restore]
  );
};

export async function writePlcRubricEntry(
  plcId: string,
  uid: string,
  input: ShareRubricWithPlcInput
): Promise<ShareRubricOutcome> {
  const now = Date.now();
  const { rubric } = input;
  const ref = doc(db, PLCS_COLLECTION, plcId, RUBRICS_SUBCOLLECTION, rubric.id);
  const existing = await getDoc(ref);

  if (existing.exists()) {
    const live = (existing.data() as Record<string, unknown>).deletedAt == null;
    if (live && !input.update) return 'already-shared';
    await updatePlcContentDoc(plcId, RUBRICS_SUBCOLLECTION, rubric.id, {
      title: rubric.title,
      criteria: rubric.criteria,
      description: rubric.description ?? PLC_DELETE_FIELD,
      totalPoints: rubric.totalPoints ?? PLC_DELETE_FIELD,
      scale: rubric.scale ?? PLC_DELETE_FIELD,
      updatedAt: now,
      deletedAt: PLC_DELETE_FIELD,
    });
    return live ? 'updated' : 'restored';
  }

  const entry: PlcRubricEntry = {
    id: rubric.id,
    title: rubric.title,
    criteria: rubric.criteria,
    createdAt: rubric.createdAt,
    updatedAt: now,
    sharedBy: uid,
    sharedByEmail: input.sharedByEmail,
    sharedByName: input.sharedByName,
    sharedAt: now,
    ...(rubric.description !== undefined
      ? { description: rubric.description }
      : {}),
    ...(rubric.totalPoints !== undefined
      ? { totalPoints: rubric.totalPoints }
      : {}),
    ...(rubric.scale !== undefined ? { scale: rubric.scale } : {}),
  };
  await setPlcContentDoc(plcId, RUBRICS_SUBCOLLECTION, rubric.id, entry);
  return 'created';
}
