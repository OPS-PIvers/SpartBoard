import { doc, writeBatch, type Firestore } from 'firebase/firestore';
import type {
  DrawableObject,
  DrawingBackground,
  DrawingConfig,
  DrawingPage,
} from '@/types';

export const FIRESTORE_BATCH_OP_LIMIT = 450;

interface MigrateOptions {
  db: Firestore;
  uid: string;
  dashboardId: string;
  widgetId: string;
  config: DrawingConfig;
}

interface MigrateResult {
  migratedConfig: DrawingConfig;
  ran: boolean;
}

export const migrateDrawingToSubcollection = async ({
  db,
  uid,
  dashboardId,
  widgetId,
  config,
}: MigrateOptions): Promise<MigrateResult> => {
  if (config.subcollectionMigrated) {
    return { migratedConfig: config, ran: false };
  }

  const pages: DrawingPage[] = Array.isArray(config.pages) ? config.pages : [];

  if (pages.every((p) => !p.objects || p.objects.length === 0)) {
    return { migratedConfig: config, ran: false };
  }

  type WriteOp =
    | {
        kind: 'page';
        pageId: string;
        payload: { background?: DrawingBackground };
      }
    | {
        kind: 'object';
        pageId: string;
        objectId: string;
        payload: DrawableObject;
      };
  const pageOps: WriteOp[] = [];
  const objectOps: WriteOp[] = [];

  for (const page of pages) {
    pageOps.push({
      kind: 'page',
      pageId: page.id,
      payload: { background: page.background ?? 'blank' },
    });
    for (const obj of page.objects ?? []) {
      objectOps.push({
        kind: 'object',
        pageId: page.id,
        objectId: obj.id,
        payload: obj,
      });
    }
  }
  const ops: WriteOp[] = [...objectOps, ...pageOps];

  for (let i = 0; i < ops.length; i += FIRESTORE_BATCH_OP_LIMIT) {
    const batch = writeBatch(db);
    const slice = ops.slice(i, i + FIRESTORE_BATCH_OP_LIMIT);
    for (const op of slice) {
      if (op.kind === 'page') {
        const ref = doc(
          db,
          'users',
          uid,
          'dashboards',
          dashboardId,
          'drawings',
          widgetId,
          'pages',
          op.pageId
        );
        batch.set(ref, op.payload, { merge: true });
      } else {
        const ref = doc(
          db,
          'users',
          uid,
          'dashboards',
          dashboardId,
          'drawings',
          widgetId,
          'pages',
          op.pageId,
          'objects',
          op.objectId
        );
        batch.set(ref, op.payload);
      }
    }
    await batch.commit();
  }

  const denormalizedPages: DrawingPage[] = pages.map((p) => ({
    id: p.id,
    objects: [],
    background: p.background ?? 'blank',
  }));

  return {
    migratedConfig: {
      ...config,
      pages: denormalizedPages,
      subcollectionMigrated: true,
    },
    ran: true,
  };
};

export const needsSubcollectionMigration = (
  config: DrawingConfig | undefined | null
): boolean => {
  if (!config || config.subcollectionMigrated) return false;
  const pages = Array.isArray(config.pages) ? config.pages : [];
  return pages.some((p) => Array.isArray(p?.objects) && p.objects.length > 0);
};
