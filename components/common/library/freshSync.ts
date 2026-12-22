import { collection, getDocs } from 'firebase/firestore';
import { db } from '@/config/firebase';

export async function withFreshSync<T extends { id: string; sync?: unknown }>(
  uid: string,
  collectionName: string,
  items: readonly T[]
): Promise<T[]> {
  const snap = await getDocs(collection(db, 'users', uid, collectionName));
  const syncById = new Map(
    snap.docs.map((d) => [d.id, (d.data() as Partial<T>).sync])
  );
  return items.map((item) => {
    const sync = syncById.get(item.id);
    return sync ? { ...item, sync } : item;
  });
}
