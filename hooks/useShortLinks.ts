import { useCallback, useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  updateDoc,
  type FieldValue,
} from 'firebase/firestore';

import { db } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { ShortLink } from '@/types';
import { logError } from '@/utils/logError';
import { SHORT_LINKS_COLLECTION } from '@/utils/shortLinksApi';
import {
  generateRandomCode,
  validateDestination,
  validateSlug,
} from '@/utils/shortLinkValidation';

export { resolveShortLink, recordShortLinkClick } from '@/utils/shortLinksApi';

const COLLECTION = SHORT_LINKS_COLLECTION;
export const MAX_CODE_GENERATION_RETRIES = 5;
export const ADMIN_LIST_LIMIT = 100;

class CodeTakenError extends Error {
  constructor() {
    super('CODE_TAKEN');
    this.name = 'CodeTakenError';
  }
}

interface CreateShortLinkInput {
  destination: string;
  slug?: string;
  label?: string;
}

interface UpdateShortLinkInput {
  destination?: string;
  label?: string;
}

export type CreateResult =
  { ok: true; link: ShortLink } | { ok: false; reason: string };

export type UpdateResult =
  { ok: true; link: ShortLink } | { ok: false; reason: string };

interface UseShortLinksResult {
  links: ShortLink[];
  loading: boolean;
  error: string | null;
  createShortLink: (input: CreateShortLinkInput) => Promise<CreateResult>;
  updateShortLink: (
    code: string,
    patch: UpdateShortLinkInput
  ) => Promise<UpdateResult>;
  deleteShortLink: (code: string) => Promise<void>;
  refresh: () => Promise<void>;
}

export const createShortLinkAtomic = async (
  code: string,
  link: ShortLink
): Promise<{ ok: true } | { ok: false; reason: 'taken' }> => {
  try {
    await runTransaction(db, async (transaction) => {
      const ref = doc(db, COLLECTION, code);
      const existing = await transaction.get(ref);
      if (existing.exists()) {
        throw new CodeTakenError();
      }
      transaction.set(ref, link);
    });
    return { ok: true };
  } catch (err) {
    if (err instanceof CodeTakenError) {
      return { ok: false, reason: 'taken' };
    }
    throw err;
  }
};

export const useCreateShortLink = (): {
  createShortLink: (input: CreateShortLinkInput) => Promise<CreateResult>;
} => {
  const { user, isAdmin } = useAuth();

  const createShortLink = useCallback(
    async (input: CreateShortLinkInput): Promise<CreateResult> => {
      if (!user) {
        return { ok: false, reason: 'You must be signed in.' };
      }
      if (!isAdmin) {
        return { ok: false, reason: 'Only admins can create short links.' };
      }

      const destinationResult = validateDestination(input.destination);
      if (!destinationResult.ok) {
        return { ok: false, reason: destinationResult.reason };
      }

      const now = Date.now();
      const label = input.label?.trim();
      const buildLink = (code: string): ShortLink => ({
        code,
        destination: destinationResult.url,
        createdBy: user.uid,
        createdByEmail: user.email ?? '',
        createdAt: now,
        updatedAt: now,
        clicks: 0,
        lastClickedAt: null,
        ...(label ? { label } : {}),
      });

      try {
        if (input.slug && input.slug.trim()) {
          const slugResult = validateSlug(input.slug);
          if (!slugResult.ok) {
            return { ok: false, reason: slugResult.reason };
          }
          const result = await createShortLinkAtomic(
            slugResult.slug,
            buildLink(slugResult.slug)
          );
          if (!result.ok) {
            return {
              ok: false,
              reason: `"${slugResult.slug}" is already taken.`,
            };
          }
          return { ok: true, link: buildLink(slugResult.slug) };
        }

        for (
          let attempt = 0;
          attempt < MAX_CODE_GENERATION_RETRIES;
          attempt++
        ) {
          const candidate = generateRandomCode();
          const result = await createShortLinkAtomic(
            candidate,
            buildLink(candidate)
          );
          if (result.ok) {
            return { ok: true, link: buildLink(candidate) };
          }
        }
        return {
          ok: false,
          reason: 'Could not generate a unique code. Try again.',
        };
      } catch (err) {
        logError('useShortLinks.create', err);
        return {
          ok: false,
          reason:
            'Failed to save short link. Check your connection and try again.',
        };
      }
    },
    [user, isAdmin]
  );

  return { createShortLink };
};

export const useShortLinks = (): UseShortLinksResult => {
  const { isAdmin } = useAuth();
  const { createShortLink } = useCreateShortLink();
  const [links, setLinks] = useState<ShortLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAdmin) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clears admin-only Firestore data when admin access drops
      setLinks([]);
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    const q = query(
      collection(db, COLLECTION),
      orderBy('createdAt', 'desc'),
      limit(ADMIN_LIST_LIMIT)
    );
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const next: ShortLink[] = [];
        snapshot.forEach((docSnap) => {
          next.push(docSnap.data() as ShortLink);
        });
        setLinks(next);
        setLoading(false);
        setError(null);
      },
      (err) => {
        logError('useShortLinks.snapshot', err);
        setError('Failed to load short links.');
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [isAdmin]);

  const refresh = useCallback(async () => {
    if (!isAdmin) return;
    try {
      setLoading(true);
      const snapshot = await getDocs(
        query(
          collection(db, COLLECTION),
          orderBy('createdAt', 'desc'),
          limit(ADMIN_LIST_LIMIT)
        )
      );
      const next: ShortLink[] = [];
      snapshot.forEach((docSnap) => next.push(docSnap.data() as ShortLink));
      setLinks(next);
      setError(null);
    } catch (err) {
      logError('useShortLinks.refresh', err);
      setError('Failed to load short links.');
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  const updateShortLink = useCallback(
    async (
      code: string,
      patch: UpdateShortLinkInput
    ): Promise<UpdateResult> => {
      if (!isAdmin) {
        return { ok: false, reason: 'Only admins can edit short links.' };
      }
      try {
        const ref = doc(db, COLLECTION, code);
        const snap = await getDoc(ref);
        if (!snap.exists()) {
          return { ok: false, reason: 'Short link no longer exists.' };
        }
        const existing = snap.data() as ShortLink;

        const updates: { [K in keyof ShortLink]?: ShortLink[K] | FieldValue } =
          { updatedAt: Date.now() };

        if (patch.destination !== undefined) {
          const result = validateDestination(patch.destination);
          if (!result.ok) {
            return { ok: false, reason: result.reason };
          }
          updates.destination = result.url;
        }

        if (patch.label !== undefined) {
          const trimmed = patch.label.trim();
          updates.label = trimmed ? trimmed : deleteField();
        }

        await updateDoc(ref, updates);
        const resolved: ShortLink = {
          ...existing,
          updatedAt: updates.updatedAt as number,
          ...(updates.destination !== undefined
            ? { destination: updates.destination as string }
            : {}),
        };
        if (patch.label !== undefined) {
          const trimmed = patch.label.trim();
          if (trimmed) {
            resolved.label = trimmed;
          } else {
            delete resolved.label;
          }
        }
        return { ok: true, link: resolved };
      } catch (err) {
        logError('useShortLinks.update', err);
        return {
          ok: false,
          reason:
            'Failed to save changes. Check your connection and try again.',
        };
      }
    },
    [isAdmin]
  );

  const deleteShortLink = useCallback(
    async (code: string): Promise<void> => {
      if (!isAdmin) {
        throw new Error('Only admins can delete short links.');
      }
      await deleteDoc(doc(db, COLLECTION, code));
    },
    [isAdmin]
  );

  return {
    links,
    loading,
    error,
    createShortLink,
    updateShortLink,
    deleteShortLink,
    refresh,
  };
};
