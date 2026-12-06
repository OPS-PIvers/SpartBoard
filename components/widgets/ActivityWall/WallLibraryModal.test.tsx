import '@testing-library/jest-dom';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActivityWallLibraryEntry } from '@/types';

let postCount = 2;
const onClearPosts = vi.fn((_id: string) => Promise.resolve());
const mockGetCountFromServer = vi.fn(() =>
  Promise.resolve({ data: () => ({ count: postCount }) })
);

const mockGetDocsFromCache = vi.fn(() =>
  Promise.reject<{ size: number }>(new Error('Not in the cache.'))
);

vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(() => ({})),
  deleteDoc: vi.fn(() => Promise.resolve()),
  doc: vi.fn(() => ({})),
  getCountFromServer: () => mockGetCountFromServer(),
  getDocsFromCache: () => mockGetDocsFromCache(),
}));
import { WallLibraryModal } from './WallLibraryModal';
import { WallStillClosedError } from '@/utils/activityWallErrors';

const entry: ActivityWallLibraryEntry = {
  id: 'wall-1',
  title: 'Exit ticket',
  prompt: 'What did you learn?',
  mode: 'text',
  moderationEnabled: false,
  identificationMode: 'anonymous',
  createdAt: 1,
  updatedAt: 2,
  layout: 'wall',
};

const modal = (open: boolean) => (
  <WallLibraryModal
    open={open}
    onClose={vi.fn()}
    uid="teacher-1"
    entries={[entry]}
    activeEntryId={null}
    readOnly={false}
    onOpenOnBoard={vi.fn()}
    onCreate={vi.fn()}
    onEdit={vi.fn()}
    onDuplicate={vi.fn(() => Promise.resolve())}
    onDelete={vi.fn(() => Promise.resolve())}
    onClearPosts={onClearPosts}
    addToast={vi.fn()}
    confirm={() => Promise.resolve(true)}
  />
);

const libraryModal = (entries: ActivityWallLibraryEntry[]) => (
  <WallLibraryModal
    open
    onClose={vi.fn()}
    uid="teacher-1"
    entries={entries}
    activeEntryId={null}
    readOnly={false}
    onOpenOnBoard={vi.fn()}
    onCreate={vi.fn()}
    onEdit={vi.fn()}
    onDuplicate={vi.fn(() => Promise.resolve())}
    onDelete={vi.fn(() => Promise.resolve())}
    onClearPosts={onClearPosts}
    addToast={vi.fn()}
    confirm={() => Promise.resolve(true)}
  />
);

describe('WallLibraryModal post counts', () => {
  beforeEach(() => {
    postCount = 2;
    onClearPosts.mockClear();
    mockGetCountFromServer.mockClear();
  });

  it('refetches counts each time the modal reopens', async () => {
    const { rerender } = render(modal(true));
    expect(await screen.findByText(/2 posts/)).toBeInTheDocument();
    expect(mockGetCountFromServer).toHaveBeenCalledTimes(1);

    rerender(modal(false));
    postCount = 5;
    rerender(modal(true));

    await waitFor(() =>
      expect(screen.getByText(/5 posts/)).toBeInTheDocument()
    );
    expect(mockGetCountFromServer).toHaveBeenCalledTimes(2);
  });

  it('shows the posts already on this device while the server count never comes', async () => {
    mockGetCountFromServer.mockImplementationOnce(
      () => new Promise(() => undefined)
    );
    mockGetDocsFromCache.mockImplementationOnce(() =>
      Promise.resolve({ size: 7 })
    );
    render(modal(true));
    expect(await screen.findByText(/7 posts/)).toBeInTheDocument();
  });

  it('keeps the device count when the server count fails', async () => {
    mockGetCountFromServer.mockImplementationOnce(() =>
      Promise.reject(new Error('offline'))
    );
    mockGetDocsFromCache.mockImplementationOnce(() =>
      Promise.resolve({ size: 4 })
    );
    render(modal(true));
    expect(await screen.findByText(/4 posts/)).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.getByText(/4 posts/)).toBeInTheDocument();
  });

  it('lets the server count win over the device count', async () => {
    mockGetDocsFromCache.mockImplementationOnce(() =>
      Promise.resolve({ size: 1 })
    );
    render(modal(true));
    await waitFor(() =>
      expect(screen.getByText(/2 posts/)).toBeInTheDocument()
    );
  });
});

describe('WallLibraryModal empty state', () => {
  it('shows the ScaledEmptyState with a create action when the library has no walls', () => {
    render(libraryModal([]));

    expect(screen.getByText('No Walls Yet')).toBeInTheDocument();
    expect(
      screen.getByText('Create your first Activity Wall to get started.')
    ).toBeInTheDocument();
    // One "New wall" button from the empty state's own action, plus the
    // toolbar's persistent primary action — both must be present.
    expect(screen.getAllByRole('button', { name: 'New wall' })).toHaveLength(2);
  });

  it('shows a text-only "no match" fallback (no action button) when a search matches nothing', async () => {
    const user = userEvent.setup();
    render(libraryModal([entry]));

    await user.type(
      screen.getByPlaceholderText('Search walls…'),
      'nonexistent search term'
    );

    expect(screen.getByText('No walls match your search.')).toBeInTheDocument();
    expect(screen.queryByText('No Walls Yet')).not.toBeInTheDocument();
    // Only the toolbar's persistent primary action remains — the empty
    // state itself renders no action button for a filtered-no-match result.
    expect(screen.getAllByRole('button', { name: 'New wall' })).toHaveLength(1);
  });
});

describe('WallLibraryModal clear posts', () => {
  it('clears through onClearPosts and zeroes the count', async () => {
    postCount = 2;
    onClearPosts.mockClear();
    render(modal(true));
    expect(await screen.findByText(/2 posts/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    await userEvent.click(
      screen.getByRole('menuitem', { name: /Clear posts/ })
    );
    await waitFor(() => expect(onClearPosts).toHaveBeenCalledWith('wall-1'));
    await waitFor(() =>
      expect(screen.queryByText(/2 posts/)).not.toBeInTheDocument()
    );
  });

  it('still zeroes the count when the wall could not reopen', async () => {
    postCount = 2;
    onClearPosts.mockClear();
    onClearPosts.mockRejectedValueOnce(new WallStillClosedError('offline'));
    render(modal(true));
    expect(await screen.findByText(/2 posts/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    await userEvent.click(
      screen.getByRole('menuitem', { name: /Clear posts/ })
    );
    await waitFor(() => expect(onClearPosts).toHaveBeenCalledWith('wall-1'));
    await waitFor(() =>
      expect(screen.queryByText(/2 posts/)).not.toBeInTheDocument()
    );
  });
});
