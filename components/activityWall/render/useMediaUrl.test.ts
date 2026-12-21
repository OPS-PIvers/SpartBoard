import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useMediaUrl } from './useMediaUrl';
import { makeSubmission } from './fixtures';

const { mockGetDownloadURL, mockCallable, mockHttpsCallable, mockAuth } =
  vi.hoisted(() => {
    const callable = vi.fn(() =>
      Promise.resolve({ data: { url: 'https://storage.test/moderator.png' } })
    );
    const authState: { currentUser: unknown } = { currentUser: null };
    return {
      mockGetDownloadURL: vi.fn((_path: string): Promise<string> =>
        Promise.resolve('https://storage.test/photo.png')
      ),
      mockCallable: callable,
      mockHttpsCallable: vi.fn(
        (_functions: unknown, _name: string) => callable
      ),
      mockAuth: authState,
    };
  });

vi.mock('@/config/firebase', () => ({
  storage: {},
  functions: {},
  auth: mockAuth,
}));

const signedIn = (
  claims: Record<string, unknown>,
  over: { isAnonymous?: boolean; providerId?: string } = {}
) => ({
  isAnonymous: over.isAnonymous ?? false,
  providerData: [{ providerId: over.providerId ?? 'google.com' }],
  getIdTokenResult: () => Promise.resolve({ claims }),
});
const TEACHER_CLAIMS = {
  email: 'teacher@orono.k12.mn.us',
  email_verified: true,
};
vi.mock('firebase/functions', () => ({ httpsCallable: mockHttpsCallable }));
vi.mock('firebase/storage', () => ({
  getDownloadURL: mockGetDownloadURL,
  ref: (_storage: unknown, path: string) => path,
}));

describe('useMediaUrl', () => {
  beforeEach(() => {
    mockGetDownloadURL.mockClear();
    mockCallable.mockClear();
    mockHttpsCallable.mockClear();
    mockAuth.currentUser = signedIn(TEACHER_CLAIMS);
  });

  const refused = () =>
    Object.assign(new Error('denied'), { code: 'storage/unauthorized' });

  it('asks the server when Storage refuses a co-moderator', async () => {
    const path = 'activity_wall_media/t_wall/sub-1/photo.png';
    mockGetDownloadURL.mockImplementationOnce(() => Promise.reject(refused()));
    const { result } = renderHook(() =>
      useMediaUrl(
        makeSubmission({ type: 'photo', content: path, storagePath: path })
      )
    );
    await waitFor(() =>
      expect(result.current.url).toBe('https://storage.test/moderator.png')
    );
    expect(mockHttpsCallable).toHaveBeenCalledWith(
      {},
      'activityWallMediaUrlV1'
    );
    expect(mockCallable).toHaveBeenCalledWith({
      sessionId: 't_wall',
      submissionId: 'sub-1',
    });
  });

  it.each([
    ['a student', signedIn({ ...TEACHER_CLAIMS, studentRole: true })],
    ['a guest', signedIn({}, { isAnonymous: true })],
    ['a PIN login', signedIn({ pinLogin: true }, { providerId: 'custom' })],
    ['an email sign-in', signedIn(TEACHER_CLAIMS, { providerId: 'password' })],
    ['nobody', null],
  ])('never asks the server for %s', async (_who, user) => {
    mockAuth.currentUser = user;
    const path = 'activity_wall_media/t_wall/sub-1/photo.png';
    mockGetDownloadURL.mockImplementationOnce(() => Promise.reject(refused()));
    const { result } = renderHook(() =>
      useMediaUrl(
        makeSubmission({ type: 'photo', content: path, storagePath: path })
      )
    );
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(mockHttpsCallable).not.toHaveBeenCalled();
    expect(mockCallable).not.toHaveBeenCalled();
  });

  it('does not ask the server for any other Storage error', async () => {
    const path = 'activity_wall_media/t_wall/sub-1/photo.png';
    mockGetDownloadURL.mockImplementationOnce(() =>
      Promise.reject(
        Object.assign(new Error('gone'), { code: 'storage/object-not-found' })
      )
    );
    const { result } = renderHook(() =>
      useMediaUrl(
        makeSubmission({ type: 'photo', content: path, storagePath: path })
      )
    );
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(mockCallable).not.toHaveBeenCalled();
  });

  it('shows the failure when the server refuses too', async () => {
    const path = 'activity_wall_media/t_wall/sub-1/photo.png';
    mockGetDownloadURL.mockImplementationOnce(() => Promise.reject(refused()));
    mockCallable.mockImplementationOnce(() =>
      Promise.reject(new Error('permission-denied'))
    );
    const { result } = renderHook(() =>
      useMediaUrl(
        makeSubmission({ type: 'photo', content: path, storagePath: path })
      )
    );
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current.url).toBeNull();
  });

  it('resolves the storagePath of an upload in transit', async () => {
    const path = 'activity_wall_media/t_wall/sub-1/photo.png';
    const { result } = renderHook(() =>
      useMediaUrl(
        makeSubmission({ type: 'photo', content: path, storagePath: path })
      )
    );
    await waitFor(() =>
      expect(result.current.url).toBe('https://storage.test/photo.png')
    );
    expect(mockGetDownloadURL).toHaveBeenCalledWith(path);
  });

  it('never resolves a Storage path carried only in content', async () => {
    const { result } = renderHook(() =>
      useMediaUrl(
        makeSubmission({
          type: 'photo',
          content: 'quiz_response_media/other/quiz/answer.webm',
          storagePath: undefined,
        })
      )
    );
    await Promise.resolve();
    expect(mockGetDownloadURL).not.toHaveBeenCalled();
    expect(result.current.url).toBeNull();
  });

  it('still shows an http(s) content URL', () => {
    const { result } = renderHook(() =>
      useMediaUrl(
        makeSubmission({
          type: 'photo',
          content: 'https://example.com/p.jpg',
          storagePath: undefined,
        })
      )
    );
    expect(result.current.url).toBe('https://example.com/p.jpg');
  });
});
