// Regression test: the generic bulk-action tag overwrote each action's own anchor, so a tour step for Share with PLC landed on Merge.

import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

import { BulkActionBar } from '@/components/common/library/BulkActionBar';
import { tourTypeAttr } from '@/config/tourAnchors';

describe('BulkActionBar tour anchors', () => {
  it("keeps each action's own anchor", () => {
    render(
      <BulkActionBar
        count={1}
        onClear={vi.fn()}
        actions={[
          {
            id: 'merge',
            label: 'Merge',
            onClick: vi.fn(),
            disabled: true,
            anchor: tourTypeAttr('quiz-library.bulk-merge', 'quiz'),
          },
          {
            id: 'share-plc',
            label: 'Share with PLC',
            onClick: vi.fn(),
            anchor: tourTypeAttr('quiz-library.bulk-share-plc', 'quiz'),
          },
          { id: 'other', label: 'Other', onClick: vi.fn() },
        ]}
      />
    );

    const merge = screen.getByRole('button', { name: 'Merge' });
    const share = screen.getByRole('button', { name: 'Share with PLC' });
    const other = screen.getByRole('button', { name: 'Other' });
    expect(merge.getAttribute('data-tour')).toBe('quiz-library.bulk-merge');
    expect(share.getAttribute('data-tour')).toBe('quiz-library.bulk-share-plc');
    expect(share.getAttribute('data-tour-widget-type')).toBe('quiz');
    expect(other.getAttribute('data-tour')).toBe('library-shell.bulk-action');
  });
});
