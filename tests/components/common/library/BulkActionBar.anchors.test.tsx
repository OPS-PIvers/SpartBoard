import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

import { BulkActionBar } from '@/components/common/library/BulkActionBar';
import { tourAttr, tourTypeAttr } from '@/config/tourAnchors';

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

describe('BulkActionBar Move, Delete and Clear anchors', () => {
  it('answers both the list anchor and the shared one', () => {
    render(
      <BulkActionBar
        count={1}
        onClear={vi.fn()}
        onDelete={vi.fn()}
        onMove={vi.fn()}
        folders={[]}
        anchors={{
          move: tourAttr('writing.bulk-move'),
          delete: tourAttr('writing.bulk-delete'),
          clear: tourAttr('writing.bulk-clear'),
        }}
      />
    );
    for (const [name, own, shared] of [
      ['Move', 'writing.bulk-move', 'library-shell.bulk-move'],
      ['Delete', 'writing.bulk-delete', 'library-shell.bulk-delete'],
      ['Clear selection', 'writing.bulk-clear', 'library-shell.bulk-clear'],
    ]) {
      const button = screen.getByRole('button', { name });
      expect(button.getAttribute('data-tour')).toBe(own);
      expect(button.getAttribute('data-tour-alias')).toBe(`${shared}#shared`);
    }
  });

  it('keeps the shared anchor when the list gives none', () => {
    render(<BulkActionBar count={1} onClear={vi.fn()} onDelete={vi.fn()} />);
    expect(
      screen.getByRole('button', { name: 'Delete' }).getAttribute('data-tour')
    ).toBe('library-shell.bulk-delete');
  });
});
