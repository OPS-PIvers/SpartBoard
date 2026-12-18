import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  render,
  screen,
  cleanup,
  fireEvent,
  act,
} from '@testing-library/react';
import { AssignmentArchiveCard } from '@/components/common/library/AssignmentArchiveCard';
import type {
  AssignmentStatusBadge,
  LibraryMenuAction,
} from '@/components/common/library/types';

interface Assignment {
  id: string;
  quizTitle: string;
}

const ASSIGNMENT: Assignment = { id: 'a1', quizTitle: 'My Quiz' };

const LIVE_STATUS: AssignmentStatusBadge = {
  label: 'Live',
  tone: 'success',
  dot: true,
};

afterEach(cleanup);

describe('AssignmentArchiveCard overflow menu — Escape does not leak to window-level handlers', () => {
  it('closes the menu on Escape and stops propagation before it reaches window listeners', () => {
    const secondary: LibraryMenuAction[] = [
      { id: 'delete', label: 'Delete', onClick: vi.fn() },
    ];

    render(
      <AssignmentArchiveCard<Assignment>
        assignment={ASSIGNMENT}
        mode="active"
        status={LIVE_STATUS}
        title={ASSIGNMENT.quizTitle}
        secondaryActions={secondary}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();

    const windowKeydownSpy = vi.fn();
    window.addEventListener('keydown', windowKeydownSpy);

    try {
      act(() => {
        document.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Escape',
            bubbles: true,
            cancelable: true,
          })
        );
      });

      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
      expect(windowKeydownSpy).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', windowKeydownSpy);
    }
  });
});
