import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FullPageDialog } from '@/components/common/FullPageDialog';

const Page = ({ open }: { open: boolean }) => (
  <>
    <button>Behind</button>
    {open && (
      <FullPageDialog aria-label="Library">
        <button>Back</button>
        <button>Assign</button>
      </FullPageDialog>
    )}
  </>
);

describe('FullPageDialog', () => {
  it('takes focus, keeps Tab inside, and gives focus back when it closes', () => {
    const { rerender } = render(<Page open={false} />);
    const behind = screen.getByText('Behind');
    behind.focus();
    rerender(<Page open />);
    const page = screen.getByRole('dialog', { name: 'Library' });
    expect(page).toHaveFocus();

    const assign = screen.getByText('Assign');
    assign.focus();
    fireEvent.keyDown(assign, { key: 'Tab' });
    expect(screen.getByText('Back')).toHaveFocus();
    fireEvent.keyDown(screen.getByText('Back'), { key: 'Tab', shiftKey: true });
    expect(assign).toHaveFocus();

    rerender(<Page open={false} />);
    expect(behind).toHaveFocus();
  });
});
