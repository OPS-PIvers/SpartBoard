import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, screen } from '@testing-library/react';

afterEach(cleanup);

vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({
    currentDialog: {
      kind: 'confirm',
      message: 'Are you sure you want to delete this schedule?',
      options: { variant: 'danger', confirmLabel: 'Delete' },
      resolve: vi.fn(),
    },
    showAlert: vi.fn(),
    showConfirm: vi.fn(),
    showPrompt: vi.fn(),
  }),
}));

import { DialogContainer } from '@/components/common/DialogContainer';

describe('DialogContainer — settings-panel exclusion', () => {
  it('marks the overlay with data-settings-exclude so buttons inside it never read as a click-outside', () => {
    render(<DialogContainer />);

    const confirmButton = screen.getByRole('button', { name: 'Delete' });

    expect(confirmButton.closest('[data-settings-exclude]')).not.toBeNull();
  });
});
