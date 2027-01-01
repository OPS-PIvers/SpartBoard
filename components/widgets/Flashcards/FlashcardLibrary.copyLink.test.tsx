import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { FlashcardSet } from '@/types';
import type { UseFoldersResult } from '@/hooks/useFolders';
import type { LibraryCopyLink } from '@/utils/libraryCopyLink';
import { FlashcardLibrary } from './FlashcardLibrary';

const folders = {
  folders: [
    { id: 'f1', name: 'Unit 3', parentId: null, order: 0, createdAt: 0 },
  ],
  loading: false,
  error: null,
} as unknown as UseFoldersResult;

const set: FlashcardSet = {
  id: 'set-1',
  title: 'Cells',
  termLanguage: 'en-US',
  definitionLanguage: 'en-US',
  cards: [],
  createdAt: 1,
  updatedAt: 1,
};

const renderLibrary = (copyLink?: LibraryCopyLink<FlashcardSet>) =>
  render(
    <FlashcardLibrary
      sets={[set]}
      loading={false}
      error={null}
      folders={folders}
      assignments={[]}
      assignmentsLoading={false}
      tab="library"
      copyLink={copyLink}
      onTabChange={vi.fn()}
      onNew={vi.fn()}
      onImport={vi.fn()}
      onEdit={vi.fn()}
      onPresent={vi.fn()}
      onShare={vi.fn()}
      onShareWithPlc={vi.fn()}
      onAssign={vi.fn()}
      onDelete={vi.fn()}
      onAssignmentResults={vi.fn()}
      onAssignmentPublishScores={vi.fn()}
      onAssignmentUnpublishScores={vi.fn()}
      onAssignmentEnd={vi.fn()}
      onAssignmentReopen={vi.fn()}
      onAssignmentDelete={vi.fn()}
    />
  );

const openShare = () => {
  fireEvent.click(screen.getByRole('button', { name: /More actions/i }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Share' }));
};

describe('FlashcardLibrary copy link', () => {
  it('offers Share a copy beside the student link', () => {
    const copy = vi.fn().mockResolvedValue(undefined);
    renderLibrary({ copy, create: vi.fn() });
    openShare();
    expect(screen.getByRole('menuitem', { name: 'Get link' })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Share a copy' }));
    expect(copy).toHaveBeenCalledWith(set);
  });

  it('hides Share a copy when the feature is off', () => {
    renderLibrary();
    openShare();
    expect(screen.getByRole('menuitem', { name: 'Get link' })).toBeTruthy();
    expect(screen.queryByText('Share a copy')).toBeNull();
  });
});
