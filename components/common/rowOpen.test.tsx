import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { PlcAssignmentIndexEntry } from '@/types';
import { DataTable } from '@/components/plc/redesignMockup/charts/DataTable';
import { PlcAssignmentIndexRow } from '@/components/plc/tabs/PlcAssignmentIndexRow';

const entry = {
  id: 'a1',
  title: 'Unit quiz',
  ownerName: 'Pat',
  ownerEmail: 'pat@x.org',
  sheetUrl: '',
  createdAt: 0,
  status: 'active',
} as PlcAssignmentIndexEntry;

describe('PlcAssignmentIndexRow row open', () => {
  it('opens Monitor on a click or Enter and leaves Results its own action', async () => {
    const onMonitor = vi.fn();
    const onResults = vi.fn();
    render(
      <PlcAssignmentIndexRow
        entry={entry}
        onMonitor={onMonitor}
        onResults={onResults}
      />
    );
    const title = screen.getByRole('button', { name: 'Unit quiz' });
    expect(title.className).toContain('after:inset-0');
    await userEvent.click(title);
    await userEvent.keyboard('{Enter}');
    expect(onMonitor).toHaveBeenCalledTimes(2);
    await userEvent.click(screen.getByTestId('row-action-results'));
    expect(onResults).toHaveBeenCalledTimes(1);
    expect(onMonitor).toHaveBeenCalledTimes(2);
  });

  it('leaves a row with no main view unclickable', () => {
    render(<PlcAssignmentIndexRow entry={entry} />);
    expect(
      screen.queryByRole('button', { name: 'Unit quiz' })
    ).not.toBeInTheDocument();
  });
});

describe('DataTable row click', () => {
  it('opens the row from any cell and leaves its buttons alone', async () => {
    const onRowClick = vi.fn();
    const onOpen = vi.fn();
    render(
      <DataTable
        head={['Assessment', 'Closed']}
        rows={[
          [
            <button key="a" type="button" onClick={onOpen}>
              Unit quiz
            </button>,
            'Oct 1',
          ],
        ]}
        onRowClick={onRowClick}
      />
    );
    await userEvent.click(screen.getByText('Oct 1'));
    expect(onRowClick).toHaveBeenCalledWith(0);
    await userEvent.click(screen.getByRole('button', { name: 'Unit quiz' }));
    await userEvent.keyboard('{Enter}');
    expect(onOpen).toHaveBeenCalledTimes(2);
    expect(onRowClick).toHaveBeenCalledTimes(1);
  });
});
