import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useCopyWebTourLink } from './useCopyWebTourLink';

const h = vi.hoisted(() => ({
  author: true,
  copyText: vi.fn(() => Promise.resolve(true)),
  save: vi.fn(() => Promise.resolve()),
}));

vi.mock('./useTourAuthor', () => ({
  useTourAuthor: () => ({ author: h.author }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'u1', email: 'u1@x.org' }, isAdmin: false }),
}));
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('@/utils/copyText', () => ({ copyText: h.copyText }));
vi.mock('@/utils/shortLinksApi', () => ({
  SHORT_LINKS_COLLECTION: 'short_links',
  resolveShortLink: () => Promise.resolve(null),
}));
vi.mock('firebase/firestore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  doc: vi.fn(),
  runTransaction: h.save,
}));

beforeEach(() => {
  vi.clearAllMocks();
  h.author = true;
});

it('copies a short link for a tour author who is not an admin', async () => {
  const { result } = renderHook(() => useCopyWebTourLink());
  expect(await result.current('set-1', 'My tour')).toBe(true);
  expect(h.save).toHaveBeenCalledTimes(1);
  expect(h.copyText).toHaveBeenCalledWith(
    `${window.location.origin}/r/tour-set-1`,
    expect.any(Function)
  );
});

it('copies the full tour address for anyone else', async () => {
  h.author = false;
  const { result } = renderHook(() => useCopyWebTourLink());
  expect(await result.current('set-1', 'My tour')).toBe(true);
  expect(h.save).not.toHaveBeenCalled();
  expect(h.copyText).toHaveBeenCalledWith(
    `${window.location.origin}/tour/set-1`,
    expect.any(Function)
  );
});
