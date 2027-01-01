import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SegmentedTabs } from './SegmentedTabs';

describe('SegmentedTabs counts', () => {
  it('holds a hidden space for a count that is still loading', () => {
    render(
      <SegmentedTabs
        ariaLabel="Tabs"
        value="library"
        onChange={vi.fn()}
        tabs={[
          { key: 'library', label: 'Library', count: null },
          { key: 'archive', label: 'Archive', count: 0 },
        ]}
      />
    );
    const [library, archive] = screen.getAllByRole('tab');
    expect(library.querySelector('.invisible')).not.toBeNull();
    expect(archive).toHaveTextContent(/^Archive$/);
  });
});
