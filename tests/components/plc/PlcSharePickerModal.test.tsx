import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import {
  PlcSharePickerModal,
  type PlcSharePickerItem,
} from '@/components/plc/PlcSharePickerModal';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_k: string, o?: { defaultValue?: string }): string =>
      o?.defaultValue ?? _k,
  }),
}));

const ITEMS: PlcSharePickerItem[] = [
  {
    id: 'q1',
    title: 'Fractions Quiz',
    metaLine: '12 questions · Jan 14, 2026',
  },
  { id: 'q2', title: 'Geometry Basics', metaLine: '8 questions · Feb 2, 2026' },
];

interface RenderOpts {
  items?: PlcSharePickerItem[];
  onPick?: (itemId: string) => Promise<void>;
  onClose?: () => void;
}

const renderModal = (opts: RenderOpts = {}) => {
  const onPick = opts.onPick ?? vi.fn().mockResolvedValue(undefined);
  const onClose = opts.onClose ?? vi.fn();
  render(
    <PlcSharePickerModal
      title="Share a quiz with this PLC"
      subtitle="Grade 5 Math PLC"
      prompt="Pick one of your quizzes to share."
      emptyMessage="You have no quizzes to share yet."
      items={opts.items ?? ITEMS}
      onPick={onPick}
      onClose={onClose}
    />
  );
  return { onPick, onClose };
};

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

describe('PlcSharePickerModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders title, subtitle, prompt and one row per item with metaLine', () => {
    renderModal();

    expect(screen.getByText('Share a quiz with this PLC')).toBeInTheDocument();
    expect(screen.getByText('Grade 5 Math PLC')).toBeInTheDocument();
    expect(
      screen.getByText('Pick one of your quizzes to share.')
    ).toBeInTheDocument();

    expect(screen.getByText('Fractions Quiz')).toBeInTheDocument();
    expect(screen.getByText('12 questions · Jan 14, 2026')).toBeInTheDocument();
    expect(screen.getByText('Geometry Basics')).toBeInTheDocument();
    expect(screen.getByText('8 questions · Feb 2, 2026')).toBeInTheDocument();

    expect(screen.getAllByRole('button', { name: /Share/i })).toHaveLength(2);
  });

  it('filters rows by title and shows "No matches." when nothing matches', async () => {
    const user = userEvent.setup();
    renderModal();

    const search = screen.getByPlaceholderText('Search…');

    await user.type(search, 'geometry');
    expect(screen.getByText('Geometry Basics')).toBeInTheDocument();
    expect(screen.queryByText('Fractions Quiz')).not.toBeInTheDocument();

    await user.clear(search);
    await user.type(search, 'zzz no such quiz');
    expect(screen.queryByText('Geometry Basics')).not.toBeInTheDocument();
    expect(screen.queryByText('Fractions Quiz')).not.toBeInTheDocument();
    expect(screen.getByText('No matches.')).toBeInTheDocument();
  });

  it('renders the empty-state (no search box) when items is empty', () => {
    renderModal({ items: [] });

    expect(
      screen.getByText('You have no quizzes to share yet.')
    ).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Search…')).not.toBeInTheDocument();
  });

  it('clicking a row Share button invokes onPick with the item id', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn().mockResolvedValue(undefined);
    renderModal({ onPick });

    const fractionsRow = screen
      .getByText('Fractions Quiz')
      .closest('div.rounded-xl') as HTMLElement;
    await user.click(
      within(fractionsRow).getByRole('button', { name: /Share/i })
    );

    await waitFor(() => expect(onPick).toHaveBeenCalledTimes(1));
    expect(onPick).toHaveBeenCalledWith('q1');
  });

  it('renders the "Already shared" pill and disables Share for alreadyShared items', () => {
    renderModal({
      items: [
        { id: 'q1', title: 'Fractions Quiz', alreadyShared: true },
        { id: 'q2', title: 'Geometry Basics' },
      ],
    });

    expect(screen.getByText('Already shared')).toBeInTheDocument();

    const sharedRow = screen
      .getByText('Fractions Quiz')
      .closest('div.rounded-xl') as HTMLElement;
    expect(
      within(sharedRow).getByRole('button', { name: /Share/i })
    ).toBeDisabled();

    const openRow = screen
      .getByText('Geometry Basics')
      .closest('div.rounded-xl') as HTMLElement;
    expect(
      within(openRow).getByRole('button', { name: /Share/i })
    ).toBeEnabled();
  });

  it('disables the close button while onPick is pending (busy reentry guard)', async () => {
    const user = userEvent.setup();
    const gate = deferred();
    const onPick = vi.fn().mockReturnValue(gate.promise);
    renderModal({ onPick });

    const closeBtn = screen.getByRole('button', { name: 'Close' });
    expect(closeBtn).toBeEnabled();

    const fractionsRow = screen
      .getByText('Fractions Quiz')
      .closest('div.rounded-xl') as HTMLElement;
    await user.click(
      within(fractionsRow).getByRole('button', { name: /Share/i })
    );

    await waitFor(() => expect(closeBtn).toBeDisabled());

    gate.resolve();
    await waitFor(() => expect(closeBtn).toBeEnabled());
  });
});
