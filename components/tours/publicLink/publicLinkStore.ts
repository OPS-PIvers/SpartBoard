import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { getBytes, getMetadata, ref } from 'firebase/storage';
import { db, storage } from '@/config/firebase';
import type { GuidedLearningSet } from '@/types';
import { listenInDistrict } from '@/components/tours/districtListen';
import { GL_TOURS_COLLECTION } from '@/components/tours/tourSnapshot';
import { OPERATOR_ORG_ID } from '@/functions/src/shared/organization';
import { logError } from '@/utils/logError';
import { districtOf } from '@/utils/sessionDistrict';
import type { AdminDocProvenance } from '@/utils/superAdmin';
import {
  PUBLIC_LINKS_DOC,
  PUBLIC_LINKS_SUBCOLLECTION,
  newPublicToken,
  type PublicLinkRecord,
  type PublicTourKind,
} from './publicLinkModel';

export interface PublicLinkDevSeed {
  admin?: boolean;
  records?: Record<string, PublicLinkRecord | null>;
  published?: Record<string, GuidedLearningSet | null>;
  pictures?: Record<string, Blob>;
}

declare global {
  interface Window {
    __publicLinkDevSeed?: PublicLinkDevSeed;
  }
}

export const publicLinkDevSeed = (): PublicLinkDevSeed | null =>
  import.meta.env.DEV && typeof window !== 'undefined'
    ? (window.__publicLinkDevSeed ?? null)
    : null;

const MAX_PICTURE_BYTES = 8 * 1024 * 1024;

export interface ConfirmedPicture {
  path: string;
  generation: string;
  bytes: ArrayBuffer;
}

export async function readConfirmedPicture(
  source: string
): Promise<ConfirmedPicture | null> {
  const seed = publicLinkDevSeed();
  if (seed) {
    const blob = seed.pictures?.[source];
    return blob
      ? { path: source, generation: '1', bytes: await blob.arrayBuffer() }
      : null;
  }
  let file: ReturnType<typeof ref>;
  try {
    file = ref(storage, source);
  } catch {
    return null;
  }
  if (file.bucket !== storage.app.options.storageBucket) return null;
  const before = await getMetadata(file);
  const bytes = await getBytes(file, MAX_PICTURE_BYTES);
  const after = await getMetadata(file);
  if (before.generation !== after.generation)
    throw new Error('The picture changed while it loaded');
  return { path: file.fullPath, generation: after.generation, bytes };
}

const linkRef = (setId: string) =>
  doc(db, PUBLIC_LINKS_DOC, PUBLIC_LINKS_SUBCOLLECTION, setId);

const seedListeners = new Map<
  string,
  Set<(r: PublicLinkRecord | null) => void>
>();

const seedAllListeners = new Set<() => void>();

const seedWrite = (
  seed: PublicLinkDevSeed,
  setId: string,
  r: PublicLinkRecord | null
) => {
  seed.records = { ...seed.records, [setId]: r };
  seedListeners.get(setId)?.forEach((fn) => fn(r));
  seedAllListeners.forEach((fn) => fn());
};

const parse = (v: unknown): PublicLinkRecord | null => {
  const r = v as Partial<PublicLinkRecord> | undefined;
  return r &&
    typeof r.token === 'string' &&
    typeof r.fingerprint === 'string' &&
    (r.kind === 'web' || r.kind === 'live')
    ? (r as PublicLinkRecord)
    : null;
};

export function watchPublicLink(
  setId: string,
  onChange: (record: PublicLinkRecord | null) => void,
  onError: () => void
): () => void {
  const seed = publicLinkDevSeed();
  if (seed) {
    const set = seedListeners.get(setId) ?? new Set();
    set.add(onChange);
    seedListeners.set(setId, set);
    onChange(seed.records?.[setId] ?? null);
    return () => set.delete(onChange);
  }
  return onSnapshot(
    linkRef(setId),
    (snap) => onChange(snap.exists() ? parse(snap.data()) : null),
    (err) => {
      logError('watchPublicLink', err, { setId });
      onError();
    }
  );
}

export function watchAllPublicLinks(
  adminDoc: AdminDocProvenance | null,
  onChange: (records: Record<string, PublicLinkRecord>) => void,
  onError: (err: unknown) => void
): () => void {
  const records = (entries: readonly (readonly [string, unknown])[]) =>
    Object.fromEntries(
      entries.flatMap(([id, data]) => {
        const record = parse(data);
        return record ? [[id, record] as const] : [];
      })
    );
  const seed = publicLinkDevSeed();
  if (seed) {
    const emit = () => onChange(records(Object.entries(seed.records ?? {})));
    seedAllListeners.add(emit);
    emit();
    return () => seedAllListeners.delete(emit);
  }
  let confirmed = false;
  const links = collection(db, PUBLIC_LINKS_DOC, PUBLIC_LINKS_SUBCOLLECTION);
  return listenInDistrict(adminDoc, (orgId) =>
    onSnapshot(
      orgId ? query(links, where('orgId', '==', orgId)) : links,
      { includeMetadataChanges: true },
      (snap) => {
        confirmed ||= !snap.metadata.fromCache;
        if (confirmed)
          onChange(records(snap.docs.map((d) => [d.id, d.data()] as const)));
      },
      onError
    )
  );
}

const linkDistrict = async (
  setId: string,
  previous: PublicLinkRecord | null
): Promise<string> => {
  const parent: unknown =
    previous ?? (await getDoc(doc(db, GL_TOURS_COLLECTION, setId))).data();
  return districtOf(parent).orgId ?? OPERATOR_ORG_ID;
};

export async function turnOnPublicLink(
  setId: string,
  confirmed: {
    fingerprint: string;
    kind: PublicTourKind;
    pictures: Record<string, string>;
    email: string;
    previous: PublicLinkRecord | null;
  }
): Promise<PublicLinkRecord> {
  const record: PublicLinkRecord = {
    token: confirmed.previous?.token ?? newPublicToken(),
    fingerprint: confirmed.fingerprint,
    kind: confirmed.kind,
    pictures: confirmed.pictures,
    confirmedBy: confirmed.email.toLowerCase(),
    confirmedAt: Date.now(),
  };
  const seed = publicLinkDevSeed();
  if (seed) seedWrite(seed, setId, record);
  else
    await setDoc(linkRef(setId), {
      ...record,
      orgId: await linkDistrict(setId, confirmed.previous),
    });
  return record;
}

export async function turnOffPublicLink(setId: string): Promise<void> {
  const off = { reason: 'admin' as const, at: Date.now() };
  const seed = publicLinkDevSeed();
  if (seed) {
    const current = seed.records?.[setId];
    if (current) seedWrite(seed, setId, { ...current, off });
  } else await updateDoc(linkRef(setId), { off });
}
