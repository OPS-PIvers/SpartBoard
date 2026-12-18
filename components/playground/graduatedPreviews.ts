import { collection, getDocs } from 'firebase/firestore';
import { db } from '@/config/firebase';

let cached: Promise<ReadonlySet<string>> | null = null;

export const loadGraduatedPreviews = (): Promise<ReadonlySet<string>> => {
  cached ??= getDocs(collection(db, 'global_permissions'))
    .then(
      (snap) =>
        new Set(
          snap.docs.filter((d) => d.get('graduated') === true).map((d) => d.id)
        ) as ReadonlySet<string>
    )
    .catch(() => new Set<string>());
  return cached;
};
