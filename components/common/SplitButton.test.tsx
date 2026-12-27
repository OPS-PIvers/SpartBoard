import { fireEvent, render, screen } from '@testing-library/react';
import { Plus } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import { tourTypeAttr } from '@/config/tourAnchors';
import { Modal } from './Modal';
import { SplitButton } from './SplitButton';

describe('SplitButton', () => {
  it('closes only its menu on Escape, not the dialog around it', () => {
    const onClose = vi.fn();
    render(
      <Modal isOpen onClose={onClose} title="Editor">
        <SplitButton
          label="Add"
          icon={Plus}
          onClick={vi.fn()}
          anchor={tourTypeAttr('quiz-editor.add-question', 'quiz')}
          menuLabel="More ways to add"
          items={[
            {
              key: 'blank',
              label: 'Blank question',
              icon: Plus,
              onClick: vi.fn(),
              anchor: tourTypeAttr('quiz-editor.add-blank', 'quiz'),
            },
          ]}
        />
      </Modal>
    );
    const more = screen.getByRole('button', { name: 'More ways to add' });
    fireEvent.click(more);
    fireEvent.keyDown(more, { key: 'Escape' });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(more);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(more, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
