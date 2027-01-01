import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { VideoActivityMetadata } from '@/types';
import { VideoActivityManager } from './VideoActivityManager';

vi.mock('@/hooks/useFolders', () => ({
  useFolders: () => ({
    folders: [],
    loading: false,
    error: null,
    createFolder: vi.fn(),
    renameFolder: vi.fn(),
    moveFolder: vi.fn(),
    deleteFolder: vi.fn(),
    moveItem: vi.fn(),
  }),
}));
vi.mock('@/hooks/useClaudeReview', () => ({
  useClaudeReview: () => ({
    needsReview: () => false,
    badge: () => null,
    confirmUse: () => Promise.resolve(true),
    markReviewed: () => undefined,
    whenReviewed: (_item: unknown, go: () => void) => go(),
  }),
}));
vi.mock('@/hooks/useLastVideoAssignPacing', () => ({
  useLastVideoAssignPacing: () => ({
    lastUsed: null,
    save: vi.fn(),
    loaded: true,
  }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'teacher-1', displayName: 'Test Teacher' },
    canAccessQuizMediaResponse: () => false,
    canAccessFeature: () => true,
  }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn() }),
}));

const activity: VideoActivityMetadata = {
  id: 'va-1',
  title: 'Cell Division',
  youtubeUrl: 'https://youtube.com/watch?v=abc',
  driveFileId: 'drive-1',
  questionCount: 4,
  createdAt: 1000,
  updatedAt: 2000,
};
const copy = vi.fn();
const onShareWithPlc = vi.fn();

const openMenu = ({ link, plc }: { link: boolean; plc: boolean }) => {
  render(
    <VideoActivityManager
      activities={[activity]}
      loading={false}
      error={null}
      copyLink={link ? { copy, create: vi.fn() } : undefined}
      onShareWithPlc={plc ? onShareWithPlc : undefined}
      onNew={vi.fn()}
      onImport={vi.fn()}
      onEdit={vi.fn()}
      onDelete={vi.fn()}
      onAssign={vi.fn()}
      onResults={vi.fn()}
      rosters={[]}
      assignments={[]}
      assignmentsLoading={false}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: /More actions/i }));
};
const item = (name: string) => screen.queryByRole('menuitem', { name });

beforeEach(() => {
  copy.mockReset().mockResolvedValue(undefined);
  onShareWithPlc.mockReset();
});

describe('VideoActivityManager copy link', () => {
  it('keeps only Share with PLC when the feature is off', () => {
    openMenu({ link: false, plc: true });
    expect(item('Share')).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Share with PLC' }));
    expect(onShareWithPlc).toHaveBeenCalledWith(activity);
  });

  it('shows no share item when the feature is off and there is no PLC', () => {
    openMenu({ link: false, plc: false });
    expect(item('Share')).toBeNull();
    expect(item('Share with PLC')).toBeNull();
  });

  it('puts Get link beside Share with PLC', () => {
    openMenu({ link: true, plc: true });
    expect(item('Share with PLC')).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Share' }));
    expect(item('Share with PLC')).not.toBeNull();
    const getLink = screen.getByRole('menuitem', { name: 'Get link' });
    expect(getLink.getAttribute('data-tour')).toBe(
      'video-activity.card-share-link'
    );
    fireEvent.click(getLink);
    expect(copy).toHaveBeenCalledWith(activity);
  });

  it('copies straight from Share without a PLC', () => {
    openMenu({ link: true, plc: false });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Share' }));
    expect(copy).toHaveBeenCalledWith(activity);
    expect(item('Get link')).toBeNull();
  });
});
