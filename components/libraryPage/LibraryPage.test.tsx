import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LibraryPage } from './LibraryPage';

const stub = vi.hoisted(() => (name: string) => {
  const Section = () => <p>{name} section</p>;
  return Section;
});
vi.mock('./RubricsSection', () => ({ RubricsSection: stub('Rubrics') }));
vi.mock('./CommentBankSection', () => ({ CommentBankSection: stub('Bank') }));
vi.mock('./AssignedSection', () => ({ AssignedSection: stub('Assigned') }));
vi.mock('./FlashcardsSection', () => ({ FlashcardsSection: stub('Cards') }));
vi.mock('./WritingSection', () => ({ WritingSection: stub('Writing') }));
vi.mock('./ProjectsSection', () => ({ ProjectsSection: stub('Projects') }));
vi.mock('./MiniAppsSection', () => ({ MiniAppsSection: stub('Apps') }));
vi.mock('./VideoActivitiesSection', () => ({
  VideoActivitiesSection: stub('Videos'),
}));
vi.mock('./GuidedLearningSection', () => ({
  GuidedLearningSection: stub('Guided'),
}));
vi.mock('./ActivityWallsSection', () => ({
  ActivityWallsSection: stub('Walls'),
}));

Element.prototype.scrollIntoView = vi.fn();

describe('LibraryPage', () => {
  beforeEach(() => {
    window.history.replaceState({ libraryFrom: 'sidebar' }, '', '/library');
  });

  it('opens on the same section after a reload', () => {
    const first = render(<LibraryPage onClose={vi.fn()} />);
    expect(screen.getByText('Rubrics section')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Flashcards' }));
    expect(screen.getByText('Cards section')).toBeInTheDocument();
    expect(window.history.state).toEqual({ libraryFrom: 'sidebar' });
    first.unmount();

    render(<LibraryPage onClose={vi.fn()} />);
    expect(screen.getByText('Cards section')).toBeInTheDocument();
  });
});
