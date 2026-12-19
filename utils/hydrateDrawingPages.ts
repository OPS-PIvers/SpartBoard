import { collection, getDocs, type Firestore } from 'firebase/firestore';
import type { DrawableObject, DrawingPage } from '@/types';

interface HydrateOptions {
  db: Firestore;
  uid: string;
  dashboardId: string;
  widgetId: string;
  pages: readonly DrawingPage[];
  livePageId?: string | null;
  liveObjects?: readonly DrawableObject[];
}

export const hydrateDrawingPagesFromSubcollection = async ({
  db,
  uid,
  dashboardId,
  widgetId,
  pages,
  livePageId,
  liveObjects,
}: HydrateOptions): Promise<DrawingPage[]> =>
  Promise.all(
    pages.map(async (page) => {
      if (livePageId && page.id === livePageId && liveObjects) {
        return { ...page, objects: [...liveObjects] };
      }
      const snapshot = await getDocs(
        collection(
          db,
          'users',
          uid,
          'dashboards',
          dashboardId,
          'drawings',
          widgetId,
          'pages',
          page.id,
          'objects'
        )
      );
      const objects = snapshot.docs.map((d) => d.data() as DrawableObject);
      objects.sort((a, b) => a.z - b.z);
      return { ...page, objects };
    })
  );
