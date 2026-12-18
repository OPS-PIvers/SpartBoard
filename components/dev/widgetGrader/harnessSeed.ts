import { doc, setDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';

export const seedFirestoreDocs = (
  docs: Record<string, Record<string, unknown>> | undefined
): void => {
  for (const [path, data] of Object.entries(docs ?? {})) {
    void setDoc(doc(db, path), data).catch(() => undefined);
  }
};
