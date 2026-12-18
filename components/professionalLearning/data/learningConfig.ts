import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { logError } from '@/utils/logError';
import {
  PL_CONFIG_COLLECTION,
  PL_CONFIG_DOC,
  parseLearningConfig,
  type LearningConfig,
  type StaffPosition,
} from '@/config/professionalLearning';

const configRef = () => doc(db, PL_CONFIG_COLLECTION, PL_CONFIG_DOC);

export function watchLearningConfig(
  onChange: (config: LearningConfig) => void,
  onError: (err: unknown) => void
): () => void {
  return onSnapshot(
    configRef(),
    (snap) => onChange(parseLearningConfig(snap.data())),
    (err) => {
      logError('watchLearningConfig', err);
      onError(err);
    }
  );
}

export async function saveStaffPositions(
  positions: StaffPosition[]
): Promise<void> {
  await setDoc(configRef(), { positions }, { merge: true });
}

export async function saveLearningTags(tags: string[]): Promise<void> {
  await setDoc(configRef(), { tags }, { merge: true });
}
